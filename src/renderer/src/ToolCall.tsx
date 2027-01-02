import { getToolName, type DynamicToolUIPart, type ToolUIPart } from 'ai'
import { Tip } from '@/components/tip'
import { structuredPatch } from 'diff'
import { ChevronRightIcon, InfoIcon, Undo2Icon, XIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Rule } from './AllowedCommands'
import { call } from './api'
import { DiffLines } from './ChangesTab'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MessageResponse } from '@/components/ai-elements/message'
import { Confirmation, ConfirmationAction, ConfirmationActions } from '@/components/ai-elements/confirmation'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { HelperStep, TodoStep } from './AgentWork'
import { errorOf } from './text'

type Part = ToolUIPart | DynamicToolUIPart
type Picture = { mediaType: string; data: string }
type Replacement = { oldText?: string; newText?: string }
// edits is a list; chats from before that have a single oldText and newText.
type Input = {
  path?: string
  pattern?: string
  content?: string
  markdown?: string
  replace?: boolean
  code?: string
  files?: string[]
  save?: string[]
  edits?: Replacement[]
  cells?: { sheet?: string; cell?: string; value?: string | number | boolean | null }[]
  pages?: string
  name?: string
  note?: string
  url?: string
  query?: string
  ref?: string
  text?: string
  submit?: boolean
  key?: string
  direction?: string
  command?: string
  background?: boolean
  port?: number
  id?: string
  plan?: string
  description?: string
  instructions?: string
} & Replacement

// An action of a connector, used through use_connector_action (see src/main/actions.ts), shows as that action.
function actionOf(part: ToolUIPart | DynamicToolUIPart): { name: string; sent: unknown } {
  const name = getToolName(part)
  const used = part.input as { action?: string; input?: unknown } | undefined
  return name === 'use_connector_action' && used?.action?.includes('__') ? { name: used.action, sent: used.input } : { name, sent: part.input }
}

const labels: Record<string, string> = {
  read: 'Read',
  list: 'List',
  grep: 'Search',
  write: 'Write',
  edit: 'Edit',
  edit_cells: 'Edit cells',
  write_document: 'Document',
  run_python: 'Python',
  run_command: 'Command',
  propose_plan: 'Plan',
  process_output: 'Read output',
  stop_process: 'Stop process',
  skill: 'Skill',
  save_skill: 'Save skill',
  remember: 'Memory',
  search_chats: 'Search chats',
  find_connector_action: 'Look up action',
  use_connector_action: 'Connector',
  web_fetch: 'Read page',
  web_search: 'Web search',
  browser_open: 'Open page',
  browser_snapshot: 'Read browser',
  browser_screenshot: 'Look at page',
  browser_click: 'Click',
  browser_type: 'Type',
  browser_press: 'Press',
  browser_scroll: 'Scroll'
}

const BROWSER_ACTIONS = ['browser_click', 'browser_type', 'browser_press']

// What a waiting browser action would do, and on which site, from the page the pane shows now.
function BrowserAction({ name, input }: { name: string; input: Input }) {
  const [target, setTarget] = useState<{ site: string; element: { role: string; name: string } | null } | null>(null)
  useEffect(() => {
    void call<{ site: string; element: { role: string; name: string } | null }>('/browser/describe', { ref: input.ref ?? '' })
      .then(setTarget)
      .catch(() => setTarget(null))
  }, [input.ref])
  const host = (() => {
    try {
      return new URL(target?.site ?? '').host
    } catch {
      return target?.site ?? ''
    }
  })()
  const element = target?.element ? `${target.element.role} "${target.element.name}"` : input.ref
  return (
    <div className="space-y-2 text-sm">
      <p>
        {name === 'browser_click' && <>Click {element}</>}
        {name === 'browser_type' && (
          <>
            Type into {element}
            {input.submit ? ', then press Enter' : ''}
          </>
        )}
        {name === 'browser_press' && <>Press {input.key}</>} on <span className="font-mono text-xs text-foreground">{host || 'the page'}</span>.
      </p>
      {name === 'browser_type' && <Block label="Text" text={input.text ?? ''} />}
      <p className="text-muted-foreground">Approving lets the assistant click and type on {host || 'this site'} for the rest of this chat.</p>
    </div>
  )
}

const Block = ({ label, text, tone = 'bg-muted' }: { label?: string; text: string; tone?: string }) => (
  <div>
    {label && <h4 className="mb-1 text-xs text-muted-foreground">{label}</h4>}
    <pre className={`max-h-64 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md p-2 font-mono text-xs ${tone}`}>{text}</pre>
  </div>
)

// One tool call, as a step above the reply. It is a quiet line that expands on click;
// a call that waits on the user is a Confirmation card with Approve and Decline.
type Props = {
  part: Part
  chatId: string
  // The project folder, for "Always allow", and whether file changes there wait for approval.
  folder: string | null
  allowEdits: boolean
  // Whether commands run in Docker.
  docker: boolean
  onDecision: (approvalId: string, approved: boolean) => void
  undone: boolean
  canUndo: boolean
  onUndo: (toolCallId: string) => Promise<void>
  // Whether the reply is still being written: a helper left unfinished by Stop is not running.
  live?: boolean
}

export function ToolCall(props: Props) {
  // The task list and helpers have their own look.
  const name = getToolName(props.part)
  if (name === 'todo') return <TodoStep part={props.part} />
  if (name === 'task') return <HelperStep part={props.part} live={props.live ?? false} />
  return <ToolCallCard {...props} />
}

// Pages that wait together: approved or declined at once, or one left out.
export function PagesCard({ parts, onDecision }: { parts: Part[]; onDecision: (part: Part, approved: boolean) => void }) {
  const decide = (approved: boolean) => parts.forEach((part) => onDecision(part, approved))
  return (
    <Confirmation approval={parts[0].approval} state={parts[0].state} className="block space-y-3">
      <p className="text-sm">{parts.length} pages · needs your approval</p>
      <p className="text-sm">Open these pages? Their addresses didn't come from you or a search.</p>
      <ul className="text-sm">
        {parts.map((part) => {
          const { url } = part.input as Input
          return (
            <li key={part.toolCallId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 break-all font-mono text-xs">{url}</span>
              <Tip label="Decline only this page">
                <Button variant="ghost" size="icon-xs" aria-label={`Decline ${url}`} className="text-muted-foreground" onClick={() => onDecision(part, false)}>
                  <XIcon />
                </Button>
              </Tip>
            </li>
          )
        })}
      </ul>
      <ConfirmationActions className="flex-wrap justify-end">
        <ConfirmationAction variant="outline" onClick={() => decide(false)}>
          Decline all
        </ConfirmationAction>
        <Tip label="Also allows other short addresses on these sites in this chat">
          <ConfirmationAction onClick={() => decide(true)}>Approve all</ConfirmationAction>
        </Tip>
      </ConfirmationActions>
    </Confirmation>
  )
}

// What "Always allow" would cover for a waiting command, as the main process works it out.
function useRule(command: string | undefined): Rule | null {
  const [rule, setRule] = useState<Rule | null>(null)
  useEffect(() => {
    if (command === undefined) return
    void call<Rule>('/commands/rule', { command }).then(setRule, () => setRule(null))
  }, [command])
  return rule
}

// What a waiting write would change in a text file that is already there. Nothing for a new file, or when comparing takes too long.
function useOverwrite(folder: string | null, path: string | undefined, content = '') {
  const [before, setBefore] = useState<string | null>(null)
  useEffect(() => {
    if (!folder || path === undefined) return
    void call<{ kind: string; text?: string }>('/project/read', { folder, path }).then(
      (file) => setBefore(file.kind === 'text' ? (file.text ?? null) : null),
      () => setBefore(null)
    )
  }, [folder, path])
  if (before === null) return null
  const lines = (text: string) => text.replace(/\r\n/g, '\n')
  return structuredPatch('', '', lines(before), lines(content), '', '', { context: 3, timeout: 500 })?.hunks
}

type CellChange = { sheet: string; cell: string; before: string; after: string }
type CellChanges = { changes: CellChange[]; notes: string[] }

// What a waiting edit of an Excel file would change, with the values the cells have now, or why it cannot be made.
function useCells(chatId: string, input: Input | undefined): CellChanges | string | null {
  const [found, setFound] = useState<CellChanges | string | null>(null)
  const sent = input && JSON.stringify({ path: input.path, cells: input.cells })
  useEffect(() => {
    if (!sent) return
    void call<CellChanges>(`/chats/${chatId}/cells`, JSON.parse(sent)).then(setFound, (caught) => setFound(errorOf(caught)))
  }, [chatId, sent])
  return found
}

function Cells({ found, cells = [] }: { found: CellChanges | string | null; cells?: Input['cells'] }) {
  const problem = typeof found === 'string' ? found : ''
  // Before the old values are known, and when the edit cannot be made: what the agent asked for.
  const changes: Partial<CellChange>[] =
    found && typeof found === 'object' ? found.changes : cells.map(({ sheet, cell, value }) => ({ sheet, cell, after: value == null ? '' : String(value) }))
  const sheets = new Set(changes.map((change) => change.sheet))
  return (
    <div className="space-y-2">
      <div className="max-h-64 overflow-auto rounded-md border">
        <table className="w-full text-left font-mono text-xs">
          <thead className="sticky top-0 bg-muted font-sans text-muted-foreground">
            <tr>
              {['Cell', 'Old', 'New'].map((name) => (
                <th key={name} className="px-2 py-1 font-normal">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {changes.map(({ sheet, cell, before, after }, index) => (
              <tr key={index} className="border-t align-top [overflow-wrap:anywhere]">
                <td className="px-2 py-1 text-muted-foreground">
                  {sheets.size > 1 && `${sheet}!`}
                  {cell}
                </td>
                <td className={`px-2 py-1 whitespace-pre-wrap ${before ? 'bg-red-500/10' : ''}`}>{before}</td>
                <td className={`px-2 py-1 whitespace-pre-wrap ${after ? 'bg-green-500/10' : ''}`}>{after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheets.size === 1 && changes[0].sheet && <p className="text-xs text-muted-foreground">Sheet: {changes[0].sheet}</p>}
      {problem && <p className="text-sm text-destructive">This change cannot be made. {problem}</p>}
      {found &&
        typeof found === 'object' &&
        found.notes.map((note) => (
          <p key={note} className="text-sm">
            {note}
          </p>
        ))}
    </div>
  )
}

function ToolCallCard({ part, chatId, folder, allowEdits, docker, onDecision, undone, canUndo, onUndo }: Props) {
  const { name, sent } = actionOf(part)
  const input = (sent ?? {}) as Input
  const waiting = part.state === 'approval-requested'
  const connector = name.includes('__')
  const [open, setOpen] = useState(false)
  // Also while other steps still wait for an answer.
  const declined = part.state === 'output-denied' || part.approval?.approved === false
  const running = !declined && ['input-streaming', 'input-available', 'approval-responded'].includes(part.state)
  const [undoError, setUndoError] = useState('')
  const planning = name === 'propose_plan'
  const page = name === 'web_fetch' || name === 'browser_open'
  const rule = useRule(waiting && name === 'run_command' && folder ? input.command : undefined)
  const overwrite = useOverwrite(folder, waiting && name === 'write' ? input.path : undefined, input.content)
  const cells = useCells(chatId, waiting && name === 'edit_cells' ? input : undefined)
  async function alwaysAllow(approvalId: string) {
    setUndoError('')
    try {
      if (connector) await call('/connectors/allow', { name })
      else await call('/commands/allow', { folder, command: input.command })
      onDecision(approvalId, true)
    } catch (caught) {
      setUndoError(errorOf(caught))
    }
  }
  // Python and commands do not always change files.
  const reported = part.state === 'output-available' ? (part.output as { saved?: string[]; changed?: string[]; notKept?: string } | undefined) : undefined
  const saved = reported?.saved ?? reported?.changed ?? []
  const changed =
    (name === 'write' ||
      name === 'edit' ||
      name === 'edit_cells' ||
      name === 'write_document' ||
      ((name === 'run_python' || name === 'run_command') && saved.length > 0)) &&
    part.state === 'output-available'
  const replacements = input.edits ?? [input]
  // Changes report { message, added, removed }; chats from before that report plain text.
  const output =
    part.state === 'output-available'
      ? (part.output as { message?: string; added?: number; removed?: number; image?: Picture; images?: Picture[] } | string)
      : undefined
  // What the agent looked at: an image, or pages of a scanned PDF.
  const images = (name === 'read' || name === 'browser_screenshot') && typeof output === 'object' ? (output.images ?? (output.image ? [output.image] : [])) : []
  // Connector results are MCP content: show their text parts.
  const mcp = output as { content?: { type: string; text?: string }[] } | undefined
  const result = Array.isArray(mcp?.content)
    ? mcp.content.map((item) => (item.type === 'text' ? item.text : `[${item.type}]`)).join('\n')
    : typeof output === 'object'
      ? output.message
      : output
  // Documents are not text, so they have no line counts.
  const lines = changed && !undone && typeof output === 'object' && typeof output.added === 'number' ? output : undefined
  // A long file takes a while to write: the lines so far show that it goes on.
  const writing = running ? (input.content ?? input.markdown ?? input.instructions)?.split('\n').length : undefined
  const note = part.state === 'output-error' ? 'failed' : declined ? 'declined' : waiting ? 'needs your approval' : undone ? 'undone' : ''

  async function undo() {
    setUndoError('')
    await onUndo(part.toolCallId).catch((caught) => setUndoError(errorOf(caught)))
  }

  const label = labels[name] ?? name.replace('__', ': ')

  const summary =
    input.command ??
    input.path ??
    input.pattern ??
    input.name ??
    input.url ??
    input.query ??
    (BROWSER_ACTIONS.includes(name) && result ? String(result).split('\n')[0] : undefined) ??
    (name === 'browser_type' ? `"${input.text}"` : undefined) ??
    input.key ??
    input.direction ??
    (name === 'run_python' ? (input.save?.length ? `saves ${input.save.join(', ')}` : input.files?.join(', ')) : undefined)

  const commandReach =
    (docker
      ? 'Runs in Docker: it can read and change this project, but not the rest of your computer. It has internet access.'
      : "Runs on your computer as you, in this chat's folder, with internet access.") +
    ' Undo puts back files it changes in the project, except ones Git ignores, and nothing elsewhere.'
  const ruleReach =
    rule &&
    `Runs ${rule.wide ? `every command that starts with "${rule.command}"` : 'exactly this command'} in this project without asking${docker ? ', in Docker' : ''}`

  const card = (
    <Collapsible open={open || waiting} onOpenChange={setOpen}>
      <div className="group/row flex max-w-full items-center gap-2">
        <CollapsibleTrigger className="group flex min-w-0 items-center gap-1.5 text-left text-sm text-muted-foreground hover:text-foreground">
          {running ? (
            <Shimmer as="span" duration={1.5}>
              {label}
            </Shimmer>
          ) : (
            <span className={waiting ? 'text-foreground' : ''}>{label}</span>
          )}
          {/* A waiting command or address is shown in full below. */}
          {summary && !(waiting && (page || name === 'run_command')) && <span className="truncate font-mono text-xs">{summary}</span>}
          {input.pages && <span className="shrink-0 text-xs">pages {input.pages}</span>}
          {input.note && <span className="truncate text-xs">{input.note}</span>}
          {writing && <span className="shrink-0 text-xs whitespace-nowrap tabular-nums">{writing === 1 ? '1 line' : `${writing} lines`}</span>}
          {lines && (
            <span className="font-mono text-xs tabular-nums">
              <span className="text-green-500">+{lines.added}</span> <span className="text-red-500">-{lines.removed}</span>
            </span>
          )}
          {note && <span className={`shrink-0 whitespace-nowrap ${part.state === 'output-error' ? 'text-destructive' : 'text-foreground'}`}>· {note}</span>}
          {!waiting && (
            <ChevronRightIcon className="size-3.5 shrink-0 opacity-0 transition group-hover:opacity-100 group-data-[state=open]:rotate-90 group-data-[state=open]:opacity-100" />
          )}
        </CollapsibleTrigger>
        {waiting && name === 'run_command' && (
          <Tip label={commandReach}>
            <Button variant="ghost" size="icon-xs" aria-label="What this command can reach" className="text-muted-foreground">
              <InfoIcon />
            </Button>
          </Tip>
        )}
        {changed && canUndo && !undone && (
          <Tip label={saved.length > 1 ? `Put ${saved.length} files back as they were before this` : 'Put the file back as it was before this change'}>
            <Button variant="ghost" size="xs" onClick={undo} className="text-muted-foreground">
              <Undo2Icon />
              Undo
            </Button>
          </Tip>
        )}
      </div>
      {undoError && <p className="mt-1 text-xs text-destructive">{undoError}</p>}
      <CollapsibleContent className="mt-2 space-y-3">
        {connector && <Block label="Sends" text={JSON.stringify(sent ?? {}, null, 2)} />}
        {connector && waiting && (
          <p className="text-sm text-muted-foreground">
            <span className="text-foreground">Always allow</span> runs this action in every chat without asking, whatever it sends.
          </p>
        )}
        {name === 'write' &&
          (waiting && overwrite?.length ? (
            <div>
              <h4 className="mb-1 text-xs text-muted-foreground">Changes to the existing file</h4>
              <div className="max-h-64 overflow-auto rounded-md border">
                <DiffLines hunks={overwrite} max={Infinity} />
              </div>
            </div>
          ) : (
            <Block label="New content" text={input.content ?? ''} tone="bg-green-500/10" />
          ))}
        {name === 'run_command' && (
          <>
            <Block label={waiting ? undefined : 'Command'} text={input.command ?? ''} />
            {waiting && part.approval?.requestReason && <p className="text-sm">Why it asks: {part.approval.requestReason}</p>}
            {waiting && input.background && (
              <p className="text-sm">
                Keeps running in the background{input.port ? ` and serves localhost:${input.port}` : ''}. You can stop it above the message box.
              </p>
            )}
          </>
        )}
        {name === 'run_python' && (
          <>
            <Block label="Code" text={input.code ?? ''} />
            {waiting && (
              <p className="text-sm text-foreground">
                Python runs without network or access to your disk. Approving saves {input.save?.join(', ')} in the folder; Undo puts things back.
              </p>
            )}
          </>
        )}
        {planning && (
          <>
            <div className="max-h-[60vh] overflow-auto text-sm">
              <MessageResponse>{input.plan ?? ''}</MessageResponse>
            </div>
            {waiting && (
              <p className="text-sm text-muted-foreground">
                Nothing has changed yet. Once you start, file changes {allowEdits ? 'run without asking' : 'wait for your approval'}. To change the plan, type
                what should be different.
              </p>
            )}
          </>
        )}
        {name === 'save_skill' && (
          <>
            <Block label="When to use it" text={input.description ?? ''} />
            <Block label="Instructions" text={input.instructions ?? ''} tone="bg-green-500/10" />
            {waiting && (
              <p className="text-sm">
                {input.replace
                  ? 'This replaces the skill you have with this name.'
                  : 'The agent follows these instructions in later chats when a task matches.'}
              </p>
            )}
          </>
        )}
        {name === 'write_document' && (
          <div>
            <h4 className="mb-1 text-xs text-muted-foreground">Document</h4>
            <div className="max-h-96 overflow-auto rounded-md border bg-background p-3 text-sm">
              {/* Like every reply: no images, so nothing loads from an address the model chose. */}
              <MessageResponse>{input.markdown ?? ''}</MessageResponse>
            </div>
            {input.replace && <p className="mt-2 text-sm text-foreground">This replaces the existing file. Its formatting is lost; Undo puts it back.</p>}
          </div>
        )}
        {name === 'edit' &&
          replacements.map((replacement, index) => {
            const of = replacements.length > 1 ? ` (${index + 1} of ${replacements.length})` : ''
            return (
              <div key={index} className="space-y-3">
                <Block label={`Remove${of}`} text={replacement?.oldText ?? ''} tone="bg-red-500/10" />
                <Block label={`Add${of}`} text={replacement?.newText ?? ''} tone="bg-green-500/10" />
              </div>
            )
          })}
        {name === 'edit_cells' && (
          <Cells found={waiting ? cells : part.state === 'output-available' ? (part.output as CellChanges) : null} cells={input.cells} />
        )}
        {waiting && BROWSER_ACTIONS.includes(name) && <BrowserAction name={name} input={input} />}
        {waiting && page && (
          <p className="text-sm">
            Open <span className="break-all font-mono text-xs">{input.url}</span>? This address didn't come from you or a search.
          </p>
        )}
        {declined && (
          <p className="text-sm text-muted-foreground">
            {page
              ? 'The page was not opened.'
              : BROWSER_ACTIONS.includes(name)
                ? 'Nothing was done on the page.'
                : planning
                  ? 'You did not start this plan.'
                  : name === 'run_command'
                    ? 'The command did not run.'
                    : connector
                      ? 'The connector was not used.'
                      : 'Nothing was changed.'}
          </p>
        )}
        {images.map((image, index) => (
          <img
            key={index}
            src={`data:${image.mediaType};base64,${image.data}`}
            alt={input.path ?? 'The page in the browser pane'}
            className="max-h-96 max-w-full rounded-md border"
          />
        ))}
        {!images.length && name !== 'edit_cells' && part.state === 'output-available' && !planning && <Block label="Result" text={String(result ?? '')} />}
        {reported?.changed && reported.changed.length > 0 && <Block label="Changed files" text={reported.changed.join('\n')} />}
        {reported?.notKept && <p className="text-xs text-muted-foreground">{reported.notKept}</p>}
        {part.state === 'output-error' && <Block label="Error" text={part.errorText} tone="bg-destructive/10 text-destructive" />}
      </CollapsibleContent>
    </Collapsible>
  )

  if (!waiting) return card
  return (
    <Confirmation approval={part.approval} state={part.state} className="block space-y-3">
      {card}
      <ConfirmationActions className="flex-wrap justify-end">
        <ConfirmationAction variant="outline" onClick={() => onDecision(part.approval.id, false)}>
          {planning ? 'Keep planning' : 'Decline'}
        </ConfirmationAction>
        {(rule || connector) && (
          <Tip label={ruleReach}>
            <ConfirmationAction variant="outline" onClick={() => void alwaysAllow(part.approval.id)}>
              Always allow
              {rule?.wide && <span className="max-w-40 truncate font-mono text-xs">{rule.command}</span>}
            </ConfirmationAction>
          </Tip>
        )}
        <Tip label={page && 'Also allows other short addresses on this site in this chat'}>
          <ConfirmationAction onClick={() => onDecision(part.approval.id, true)}>{planning ? 'Start' : 'Approve'}</ConfirmationAction>
        </Tip>
      </ConfirmationActions>
    </Confirmation>
  )
}
