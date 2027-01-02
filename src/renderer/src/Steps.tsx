import { getToolName, isToolUIPart, type DynamicToolUIPart, type ReasoningUIPart, type ToolUIPart, type UIMessage } from 'ai'
import {
  BookOpenIcon,
  BookmarkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  HistoryIcon,
  LayersIcon,
  BrainIcon,
  ClipboardListIcon,
  FileDownIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  MessageSquareIcon,
  PencilIcon,
  PlugIcon,
  SearchIcon,
  AppWindowIcon,
  MousePointerClickIcon,
  KeyboardIcon,
  ListChecksIcon,
  MoveVerticalIcon,
  SquareTerminalIcon,
  WrenchIcon,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader, ChainOfThoughtStep } from '@/components/ai-elements/chain-of-thought'
import { MessageResponse } from '@/components/ai-elements/message'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Elapsed, HelperIcon, TodoIcon } from './AgentWork'

type Part = UIMessage['parts'][number]
type Tool = ToolUIPart | DynamicToolUIPart

const icons: Record<string, LucideIcon> = {
  read: FileTextIcon,
  list: FolderIcon,
  grep: SearchIcon,
  write: FilePlusIcon,
  edit: PencilIcon,
  edit_cells: PencilIcon,
  write_document: FileDownIcon,
  run_python: SquareTerminalIcon,
  run_command: SquareTerminalIcon,
  propose_plan: ClipboardListIcon,
  process_output: SquareTerminalIcon,
  stop_process: SquareTerminalIcon,
  skill: BookOpenIcon,
  save_skill: BookOpenIcon,
  remember: BookmarkIcon,
  search_chats: HistoryIcon,
  find_connector_action: SearchIcon,
  use_connector_action: PlugIcon,
  todo: TodoIcon,
  task: HelperIcon,
  web_fetch: GlobeIcon,
  web_search: SearchIcon,
  browser_open: AppWindowIcon,
  browser_snapshot: AppWindowIcon,
  browser_screenshot: AppWindowIcon,
  browser_click: MousePointerClickIcon,
  browser_type: KeyboardIcon,
  browser_press: KeyboardIcon,
  browser_scroll: MoveVerticalIcon
}

const iconFor = (name: string): LucideIcon => icons[name] ?? (name.includes('__') ? PlugIcon : WrenchIcon)

const steered = (part: Part): string => (part.type === 'steering-message' ? part.parts.map((item) => (item.type === 'text' ? item.text : '')).join('\n') : '')

// What the user sent while the reply was written; '' for any other part, also for Gareel's own reminders (see src/main/check.ts).
export const sentMeanwhile = (part: Part): string => (steered(part).startsWith('Automatic reminder from Gareel') ? '' : steered(part))

// The work before a reply's answer: thoughts, tool calls and notes between them.
// Gareel's reminder to check the result counts too: what the agent said before it is not the final answer.
export const isWork = (part: Part): boolean => isToolUIPart(part) || part.type === 'reasoning' || part.type === 'steering-message'

// One thought: a single line that opens on click. Opening by itself would push the answer around,
// and some models send a whole thought at once, just before they answer.
function Thought({ part }: { part: ReasoningUIPart }) {
  const writing = part.state === 'streaming'
  const started = useRef(0)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (writing) started.current ||= Date.now()
    else if (started.current) setSeconds(Math.ceil((Date.now() - started.current) / 1000))
  }, [writing])
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex max-w-full items-center gap-2 text-left text-sm text-muted-foreground transition-colors hover:text-foreground">
        <span>{seconds ? `Thought for ${seconds === 1 ? 'a second' : `${seconds} seconds`}` : 'Thought'}</span>
        <ChevronDownIcon className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      {part.text.trim() && (
        <CollapsibleContent className="mt-2 text-muted-foreground data-[state=open]:animate-in data-[state=open]:slide-in-from-top-2">
          <MessageResponse>{part.text}</MessageResponse>
        </CollapsibleContent>
      )}
    </Collapsible>
  )
}

const isThinking = (part: Part): part is ReasoningUIPart => part.type === 'reasoning' && part.state === 'streaming'

// The last whole sentence of a thought being written, so the user sees that it moves.
const lastSentence = (text: string): string | undefined =>
  text
    .split(/(?<=[.!?:])\s+|\n+/)
    .slice(0, -1)
    .map((line) => line.replace(/[*#`]/g, '').trim())
    .findLast(Boolean)

// Text after the last step is a short note before the next step, or the answer. It counts as the answer
// once it is longer than a note or has a second paragraph or a list.
export const isAnswer = (text: string): boolean => text.length > 240 || text.trim().includes('\n')

// What a row of finished steps did, in one line: "Wrote 8 files, ran 2 commands".
const times = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`
const KINDS: { tools: RegExp; say: (n: number) => string }[] = [
  { tools: /^(write|write_document)$/, say: (n) => `wrote ${times(n, 'file', 'files')}` },
  { tools: /^(edit|edit_cells)$/, say: (n) => `edited ${times(n, 'file', 'files')}` },
  { tools: /^read$/, say: (n) => `read ${times(n, 'file', 'files')}` },
  { tools: /^(list|grep|search_chats)$/, say: (n) => `searched ${times(n, 'time', 'times')}` },
  { tools: /^(run_command|run_python)$/, say: (n) => `ran ${times(n, 'command', 'commands')}` },
  { tools: /^web_/, say: (n) => `looked on the web ${times(n, 'time', 'times')}` },
  { tools: /^browser_/, say: (n) => `used the browser ${times(n, 'time', 'times')}` },
  { tools: /^task$/, say: (n) => `used ${times(n, 'helper', 'helpers')}` },
  { tools: /^(?!todo$)/, say: (n) => `used ${times(n, 'other tool', 'other tools')}` }
]
function summaryOf(tools: { name: string; path?: string }[]): string {
  const found = new Map<number, Set<string>>()
  tools.forEach(({ name, path }, index) => {
    const kind = KINDS.findIndex((item) => item.tools.test(name))
    // The same file twice is one file.
    if (kind >= 0) found.set(kind, (found.get(kind) ?? new Set()).add(kind < 3 && path ? path : String(index)))
  })
  const text = [...found].map(([kind, items]) => KINDS[kind].say(items.size)).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const isWaitingPage = (part: Part): part is Tool =>
  isToolUIPart(part) && part.state === 'approval-requested' && ['web_fetch', 'browser_open'].includes(getToolName(part))

const pathOf = (part: Tool): string | undefined => (part.input as { path?: string } | undefined)?.path

// Finished steps that follow each other become one row. What is going on now, notes and the plan keep their own.
type Row = { key: string; parts: Part[]; folded: boolean }
function rowsOf(all: Part[], active: boolean): Row[] {
  // Pages that wait for the user together are asked about on one card, in the place of the first.
  const pages = all.filter(isWaitingPage)
  const parts = all.filter((part) => !isWaitingPage(part) || part === pages[0])
  const rows: Row[] = []
  let run: { part: Part; key: string }[] = []
  const flush = () => {
    const tools = run.filter(({ part }) => isToolUIPart(part) && getToolName(part) !== 'todo').length
    if (tools > 1) rows.push({ key: `row-${run[0].key}`, parts: run.map(({ part }) => part), folded: true })
    else rows.push(...run.map(({ part, key }) => ({ key, parts: [part], folded: false })))
    run = []
  }
  parts.forEach((part, index) => {
    const key = isToolUIPart(part) ? part.toolCallId : String(index)
    if (
      isToolUIPart(part) ? part.state.startsWith('output-') && getToolName(part) !== 'propose_plan' : part.type === 'reasoning' && part.state !== 'streaming'
    ) {
      // A model can send a thought without its text.
      if (part.type !== 'reasoning' || part.text.trim() || active) run.push({ part, key })
    } else if (isToolUIPart(part) || part.type === 'reasoning' || (part.type === 'text' && part.text.trim()) || asksToCheck(part)) {
      flush()
      rows.push({ key, parts: part === pages[0] ? pages : [part], folded: false })
    }
  })
  flush()
  return rows
}
// The reminder about the task list is not worth a line of its own.
const asksToCheck = (part: Part): boolean => part.type === 'steering-message' && !sentMeanwhile(part) && !steered(part).includes('about the task list')

function Folded({ parts, children }: { parts: Part[]; children: ReactNode }) {
  const tools = parts.filter(isToolUIPart)
  const failed = tools.filter((part) => part.state === 'output-error').length
  const declined = tools.filter((part) => part.state === 'output-denied').length
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex max-w-full items-center gap-1.5 text-left text-sm text-muted-foreground hover:text-foreground">
        <span className="truncate">{summaryOf(tools.map((part) => ({ name: getToolName(part), path: pathOf(part) })))}</span>
        {failed > 0 && <span className="shrink-0">· {failed} failed</span>}
        {declined > 0 && <span className="shrink-0">· {declined} declined</span>}
        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-3 pt-3">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function Step({ part, tool }: { part: Part; tool: Props['tool'] }) {
  if (isToolUIPart(part))
    return <ChainOfThoughtStep icon={iconFor(getToolName(part))} status={part.state.startsWith('output-') ? 'complete' : 'active'} label={tool(part)} />
  // A thought being written is the header's line. It is here already, unseen, so it knows how long it took.
  if (part.type === 'reasoning') return <ChainOfThoughtStep icon={BrainIcon} label={<Thought part={part} />} hidden={isThinking(part)} />
  if (part.type === 'text')
    return <ChainOfThoughtStep icon={MessageSquareIcon} label={<MessageResponse className="text-muted-foreground">{part.text}</MessageResponse>} />
  return <ChainOfThoughtStep icon={ListChecksIcon} label={<span className="text-muted-foreground">Gareel asked it to check the result</span>} />
}

// The last line of a reply being written: what goes on now, and for how long. Below everything done so far, so it stays in view.
export function LiveLine({ message }: { message?: UIMessage }) {
  const thought = message?.parts.findLast(isThinking)
  const sentence = thought && lastSentence(thought.text)
  const since = (message?.metadata as { started?: number } | undefined)?.started
  return (
    <div className="-mt-1 flex h-8 items-center gap-2 text-sm text-muted-foreground">
      <BrainIcon className="size-4 shrink-0" />
      <Shimmer as="span" className="shrink-0">
        {thought ? 'Thinking…' : 'Working…'}
      </Shimmer>
      {since && <Elapsed since={since} />}
      {sentence && <span className="truncate text-xs">{sentence}</span>}
    </div>
  )
}

type Props = { parts: Part[]; active: boolean; answering: boolean; tool: (part: Tool) => ReactNode; pages: (parts: Tool[]) => ReactNode }

// Open while the agent works or waits for an approval; folded into one line once it answers or is done.
export function Steps({ parts, active, answering, tool, pages }: Props) {
  // Just approved: the reply goes on in a moment, so the steps stay as they are.
  const asking = parts.some((part) => isToolUIPart(part) && (part.state === 'approval-requested' || part.state === 'approval-responded'))
  const unfolded = asking || (active && !answering)
  const [open, setOpen] = useState(unfolded)
  useEffect(() => setOpen(unfolded), [unfolded])
  const tools = parts.filter(isToolUIPart).length

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="max-w-none space-y-0">
      {!unfolded && (
        <ChainOfThoughtHeader className="w-fit max-w-full [&>span]:min-w-0 [&>svg]:shrink-0">
          {tools ? `Used ${tools} tool${tools === 1 ? '' : 's'}` : 'Thought it through'}
        </ChainOfThoughtHeader>
      )}
      <ChainOfThoughtContent className={unfolded ? 'pt-0' : 'pt-3'}>
        {rowsOf(parts, active).map((row) =>
          row.folded ? (
            <ChainOfThoughtStep
              key={row.key}
              icon={LayersIcon}
              label={
                <Folded parts={row.parts}>
                  {row.parts.map((part, index) => (
                    <Step key={index} part={part} tool={tool} />
                  ))}
                </Folded>
              }
            />
          ) : row.parts.length > 1 ? (
            <ChainOfThoughtStep key={row.key} icon={GlobeIcon} status="active" label={pages(row.parts.filter(isWaitingPage))} />
          ) : (
            <Step key={row.key} part={row.parts[0]} tool={tool} />
          )
        )}
      </ChainOfThoughtContent>
    </ChainOfThought>
  )
}
