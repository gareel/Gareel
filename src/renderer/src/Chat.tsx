import { iconOf } from './ModelsScreen'
import { shortlist, split, type Model } from './shortlist'
import { examples } from './start'
import { askModels, knownModels, useModels } from './useModels'
import { Tip } from '@/components/tip'
import { useChat } from '@ai-sdk/react'
import {
  DefaultChatTransport,
  type DynamicToolUIPart,
  type FileUIPart,
  getToolName,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type LanguageModelUsage,
  type ToolUIPart,
  type UIMessage
} from 'ai'
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  CpuIcon,
  FileTextIcon,
  GitBranchIcon,
  LightbulbIcon,
  PaperclipIcon,
  PencilIcon,
  RotateCcwIcon,
  Undo2Icon,
  FolderIcon,
  FolderOpenIcon,
  GlobeIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShieldEllipsisIcon,
  ShieldOffIcon,
  SquareTerminalIcon,
  XIcon,
  ClipboardListIcon
} from 'lucide-react'
import { TodoList } from './AgentWork'
import { AllowedCommands } from './AllowedCommands'
import { Fragment, type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react'
import { MarkupDialog } from './Markup'
import { Conversation, ConversationContent, ConversationScrollButton } from '@/components/ai-elements/conversation'
import {
  Context,
  ContextContent,
  ContextContentBody,
  ContextContentHeader,
  ContextInputUsage,
  ContextOutputUsage,
  ContextTrigger
} from '@/components/ai-elements/context'
import { Message, MessageAction, MessageActions, MessageContent, MessageResponse } from '@/components/ai-elements/message'
import {
  PromptInput,
  PromptInputProvider,
  PromptInputSubmit,
  usePromptInputAttachments,
  usePromptInputController,
  useProviderAttachments
} from '@/components/ai-elements/prompt-input'
import { ChatGPTLogo, ManageUsage } from './ChatGPT'
import { apiHeaders, apiUrl, call, errorText, type ChatSummary, isComplete, isReachable, type Level, type Provider } from './api'
import { ParticleField } from './ParticleField'
import { MadeFile, madeIn } from './MadeFiles'
import { PagesCard, ToolCall } from './ToolCall'
import { Processes } from './Processes'
import { isAnswer, isWork, LiveLine, sentMeanwhile, Steps } from './Steps'
import { useStickToBottomContext } from 'use-stick-to-bottom'
import { MessageBox } from './MessageBox'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { type Command, commandIn } from './suggest'
import { useWaiting } from './waiting'
import { InputGroupAddon } from '@/components/ui/input-group'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorOf, folderName } from './text'

type Props = {
  id: string
  initialFolder: string | null
  initialApproval: Approval
  // Turned on with /plan: the agent only looks until the user starts its plan.
  // When the folder is this chat's own copy of a project.
  initialCopy: Copy | null
  initialPlan: boolean
  initialUndone: string[]
  // Earlier changes with no kept copy, so no Undo.
  noCopy: string[]
  initialMessages: UIMessage[]
  // A reply is being written: the chat picks it up from its start.
  running: boolean
  // Why the last reply failed, when that happened before this chat was opened.
  initialError: string | undefined
  providers: Provider[]
  provider: Provider | undefined
  onOpenSettings: () => void
  onModelChange: (providerId: string, model: string) => void
  onThinkingChange: (level: Level | null) => void
  // Whether to show example tasks: there are no chats yet.
  examples: boolean
  // Turns this new chat into Code, for an example that needs a folder.
  onWork: () => void
  onSaved: (chats: ChatSummary[]) => void
  onOpenChat: (id: string) => void
  // A new chat in the same place.
  onClear: () => Promise<void>
  // /feedback, with what the user typed after it.
  onFeedback: (note: string) => void
  // Chat or Work, from the sidebar's switch. Work needs a folder before it can start.
  mode: 'chat' | 'work'
  // Project folders for the project menu of a new Code chat, most recent first.
  projects: string[]
  // The folder this chat works in, as it changes before the chat starts: the project panel shows it.
  // project: what the folder is a copy of, or the folder itself.
  onFolderChange: (folder: string | null, project: string | null) => void
  // Filled in by the chat: adds a file to its input box, as the attach button does.
  attachRef: MutableRefObject<((file: File) => void) | null>
  // Filled in by the chat: undoes some of its changes, for the Changes tab. Kept copies are named by a cleaned-up tool call id.
  undoRef: MutableRefObject<((toolCallIds: string[]) => Promise<void>) | null>
  // Whether commands run in Docker.
  docker: boolean
  // Shows the Browser tab of the control pane.
  onShowBrowser: () => void
}

// Lets the chat put text in the input box, for a rewind.
function InputBridge({ setText }: { setText: React.MutableRefObject<(change: (typed: string) => string) => void> }) {
  const { value, setInput } = usePromptInputController().textInput
  setText.current = (change) => setInput(change(value))
  return null
}

// A message just sent is shown, and the chat follows its reply again, wherever the user had scrolled to.
function FollowSent({ sent }: { sent: string | undefined }) {
  const { scrollToBottom } = useStickToBottomContext()
  const shown = useRef(sent)
  useEffect(() => {
    if (sent && sent !== shown.current) void scrollToBottom()
    shown.current = sent
  }, [sent])
  return null
}

// Keeps the chat at its end when the space for it changes, such as when the row of a running command comes or goes above the box.
// The library only watches the messages: it leaves the end out of view, or takes the shift for the user scrolling up and stops following.
function KeepEnd() {
  const { scrollRef, state } = useStickToBottomContext()
  useEffect(() => {
    const area = scrollRef.current
    if (!area) return
    let height = area.clientHeight
    const observer = new ResizeObserver(() => {
      const change = area.clientHeight - height
      height = area.clientHeight
      if (!change || !state.isAtBottom) return
      state.scrollTop = state.calculatedTargetScrollTop
      // Tells the library that this scroll comes from a resize, until its scroll event has passed.
      state.resizeDifference = change
      requestAnimationFrame(() => setTimeout(() => state.resizeDifference === change && (state.resizeDifference = 0), 1))
    })
    observer.observe(area)
    return () => observer.disconnect()
  }, [])
  return null
}

// Tasks to start with, for a new user. They only fill in the box, so the user sees what is sent.
function Examples({ mode, onFolder }: { mode: 'chat' | 'work'; onFolder: () => void }) {
  const { setInput } = usePromptInputController().textInput
  const attachments = usePromptInputAttachments()
  const row = useRef<HTMLDivElement>(null)
  return (
    <div ref={row} className="mb-3 flex flex-wrap justify-center gap-2">
      {examples
        .filter((example) => mode === 'chat' || example.needs === 'folder')
        .map(({ label, needs, text }) => {
          const Icon = { web: GlobeIcon, file: FileTextIcon, folder: FolderIcon }[needs]
          return (
            <Button
              key={label}
              variant="outline"
              size="sm"
              onClick={() => {
                setInput(text)
                row.current?.parentElement?.querySelector('textarea')?.focus()
                if (needs === 'file') attachments.openFileDialog()
                if (needs === 'folder') onFolder()
              }}
            >
              <Icon />
              {label}
            </Button>
          )
        })}
    </div>
  )
}

// Beside Stop while a reply is written, once there is something to send. Enter does the same.
function SendMeanwhile() {
  if (!usePromptInputController().textInput.value.trim()) return null
  return <PromptInputSubmit variant="ghost" aria-label="Send" />
}

// Attachments: images go to the model as images, documents as their text (on the server).
const ATTACH = 'image/png,image/jpeg,image/gif,image/webp,.pdf,.docx,.xlsx,.xlsm,.xls,.ods,.csv,.txt,.md'
const MAX_ATTACHMENT = 20_000_000

function AttachButton() {
  const attachments = usePromptInputAttachments()
  return (
    <Tip label="Attach files">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label="Attach files"

        onClick={attachments.openFileDialog}
      >
        <PaperclipIcon />
      </Button>
    </Tip>
  )
}

// A file in a sent message, or waiting in the input when onRemove is given.
function FileChip({ part, onRemove, onMarkup }: { part: FileUIPart; onRemove?: () => void; onMarkup?: () => void }) {
  const image = part.mediaType.startsWith('image/')
  return (
    <span className="inline-flex h-7 max-w-56 items-center gap-1.5 rounded-md border bg-background/60 pr-1 pl-1.5 text-xs">
      {image ? <img src={part.url} alt="" className="size-5 rounded-sm object-cover" /> : <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />}
      <Tip label={part.filename} delay={500}>
        <span className="truncate">{part.filename ?? 'file'}</span>
      </Tip>
      {onMarkup && image && (
        <Tip label="Mark up">
          <button
            type="button"
            onClick={onMarkup}
            aria-label={`Mark up ${part.filename ?? 'image'}`}

            className="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <PencilIcon className="size-3" />
          </button>
        </Tip>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${part.filename ?? 'file'}`}
          className="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <XIcon className="size-3" />
        </button>
      )}
    </span>
  )
}

// Lets the project panel, outside the chat, add a file to the input box.
function AttachBridge({ attachRef }: { attachRef: MutableRefObject<((file: File) => void) | null> }) {
  const { add } = useProviderAttachments()
  useEffect(() => {
    attachRef.current = (file) => add([file])
    return () => {
      attachRef.current = null
    }
  }, [add, attachRef])
  return null
}

// Files waiting to be sent, above the input box.
function PendingFiles() {
  const attachments = useProviderAttachments()
  const [marking, setMarking] = useState<string | null>(null)
  const marked = attachments.files.find((file) => file.id === marking)
  if (!attachments.files.length) return null
  return (
    <div className="mb-1.5 flex flex-wrap gap-1.5">
      {attachments.files.map((file) => (
        <FileChip key={file.id} part={file} onRemove={() => attachments.remove(file.id)} onMarkup={() => setMarking(file.id)} />
      ))}
      {marked && (
        <MarkupDialog
          url={marked.url}
          name={marked.filename ?? 'image'}
          onClose={() => setMarking(null)}
          onDone={(file) => {
            // The marked-up copy takes the original's place.
            attachments.remove(marked.id)
            attachments.add([file])
            setMarking(null)
          }}
        />
      )}
    </div>
  )
}

const textOf = (message: UIMessage): string => message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')

// File changes in these messages that can still be undone, latest last. In Chat the agent only makes files of its own.
const changesIn = (folder: string | null, messages: UIMessage[], undone: string[], noCopy: string[]): string[] =>
  (folder ? messages : [])
    .flatMap((message) => message.parts)
    .filter(
      (part: any) =>
        part.state === 'output-available' &&
        (['tool-write', 'tool-edit', 'tool-edit_cells', 'tool-write_document'].includes(part.type) ||
          (part.type === 'tool-run_python' && part.output?.saved?.length) ||
          (part.type === 'tool-run_command' && part.output?.changed?.length))
    )
    .map((part: any) => part.toolCallId as string)
    .filter((toolCallId) => !undone.includes(toolCallId) && !noCopy.includes(toolCallId))

type Copy = { project: string; branch: string }

// What runs without asking: nothing, file changes, or also the commands that a check finds safe.
export type Approval = 'ask' | 'allow' | 'alone'
const APPROVALS: Approval[] = ['ask', 'allow', 'alone']
const settingsOf = (approval: Approval) => ({ allowEdits: approval !== 'ask', alone: approval === 'alone' })
// The choice made for a folder before, kept as a number.
const remembered = (folder: string): Approval | undefined => APPROVALS[Number(localStorage.getItem(`allowEdits:${folder}`) ?? -1)]

type ModelMenuProps = {
  providers: Provider[]
  provider: Provider | undefined
  onChange: (providerId: string, model: string) => void
  onOpenSettings: () => void
}

// One provider's models: the ones switched on in Models, and always the one in use.
function ModelList({ provider, active, onPick }: { provider: Provider; active: boolean; onPick: (model: string) => void }) {
  const { models: reported, note } = useModels(provider.id)
  const { model } = provider
  const models = reported.filter((item) => !item.noTools)
  const on = shortlist(models, provider)
  const shown = models.filter((item) => on.includes(item.id) || (active && item.id === model))
  // A model typed by hand, which the provider does not report, has no switch. Ollama reports all it has.
  if (model && !models.some((item) => item.id === model) && (active || provider.type !== 'ollama')) shown.unshift({ id: model, name: model })
  const text = note || (shown.length ? '' : 'No models switched on.')
  const { first, more } = split(shown, active ? model : undefined)
  const choices = (list: Model[]) => (
    <DropdownMenuRadioGroup value={active ? model : ''} onValueChange={onPick}>
      {list.map((item) => (
        <DropdownMenuRadioItem key={item.id} value={item.id}>
          <span className="truncate">{item.name}</span>
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
  return (
    <>
      {text && <p className="px-2 py-1 text-xs text-muted-foreground">{text}</p>}
      {choices(first)}
      {more.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>More models</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 w-56 max-sm:w-44">{choices(more)}</DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {provider.type === 'chatgpt' && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
              <ChatGPTLogo />
              Manage usage
            </a>
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}

// The models to chat with. With several providers set up, each has its own submenu, with API keys, subscriptions and local models apart.
function ModelMenu({ providers, provider, onChange, onOpenSettings }: ModelMenuProps) {
  const usable = providers.filter((item) => item.id === provider?.id || isReachable(item))
  // The button shows the model's name, which only the provider's list has.
  const [, setNamed] = useState(false)
  useEffect(() => {
    if (provider && !knownModels.has(provider.id))
      askModels(provider.id).then(
        () => setNamed(true),
        () => undefined
      )
  }, [provider?.id])
  const ProviderIcon = provider?.model ? iconOf(provider) : CpuIcon
  const name = knownModels.get(provider?.id ?? '')?.find((item) => item.id === provider?.model)?.name ?? provider?.model

  const groups = [
    { name: 'Subscriptions', items: usable.filter((item) => item.type === 'chatgpt') },
    { name: 'API keys', items: usable.filter((item) => item.type !== 'chatgpt' && item.type !== 'ollama') },
    { name: 'Local models', items: usable.filter((item) => item.type === 'ollama') }
  ].filter((group) => group.items.length)
  const submenu = (item: Provider) => {
    const Icon = iconOf(item)
    return (
      <DropdownMenuSub key={item.id}>
        <DropdownMenuSubTrigger>
          <Icon />
          <span className="truncate">{item.name}</span>
          {item.id === provider?.id && <CheckIcon aria-label="In use" />}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-80 w-56 max-sm:w-44">
          <ModelList provider={item} active={item.id === provider?.id} onPick={(model) => onChange(item.id, model)} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }

  return (
    <DropdownMenu>
      <Tip label="Choose a model">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm">
            <ProviderIcon />
            <span className="max-w-48 truncate">{name || 'Set up a model'}</span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="start" className="max-h-80 w-56 max-sm:w-44">
        {usable.length === 1 && (
          <>
            <DropdownMenuLabel>{usable[0].name}</DropdownMenuLabel>
            <ModelList provider={usable[0]} active onPick={(model) => onChange(usable[0].id, model)} />
          </>
        )}
        {usable.length > 1 &&
          groups.map(({ name, items }) => (
            <div key={name} role="group" aria-label={name}>
              {groups.length > 1 && <DropdownMenuLabel>{name}</DropdownMenuLabel>}
              {items.map(submenu)}
            </div>
          ))}
        {usable.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={onOpenSettings}>
          <SettingsIcon />
          Models...
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const levelNames: Record<Level, string> = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }

// How much the model in use thinks. Only there when the model has a choice.
function ThinkingMenu({ provider, busy, onChange }: { provider: Provider | undefined; busy: boolean; onChange: (level: Level | null) => void }) {
  const [levels, setLevels] = useState<Level[]>([])
  // Also after a reply: a model can have refused the level.
  useEffect(() => {
    if (!provider?.model) return setLevels([])
    let live = true
    call<Level[]>('/thinking', { id: provider.id }).then(
      (found) => live && setLevels(found),
      () => live && setLevels([])
    )
    return () => void (live = false)
  }, [provider?.id, provider?.model, provider?.baseURL, busy])
  if (!provider || !levels.length) return null

  // Ollama only has on and off, and it is off until the user turns it on.
  const local = provider.type === 'ollama'
  const nameOf = (level: Level) => (local && level !== 'none' ? 'On' : levelNames[level])
  const chosen = provider.thinking?.[provider.model]
  const now = chosen && levels.includes(chosen) ? chosen : local ? 'none' : undefined
  return (
    <DropdownMenu>
      <Tip label="How much the model thinks. More takes longer and uses more tokens.">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" aria-label={`Thinking: ${now ? nameOf(now) : 'Default'}`}>
            <LightbulbIcon />
            <span className="hidden sm:inline">{now ? nameOf(now) : 'Default'}</span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Thinking</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={now ?? ''} onValueChange={(level) => onChange((level || null) as Level | null)}>
          {!local && <DropdownMenuRadioItem value="">Default</DropdownMenuRadioItem>}
          {levels.map((level) => (
            <DropdownMenuRadioItem key={level} value={level}>
              {nameOf(level)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type Usage = { input: number; output: number; cached?: number; cost?: number | null; context?: number; window?: number }

const tokens = (count: number): string => (count < 1000 ? String(count) : `${(count / 1000).toFixed(1)}k`)

// Small amounts stay visible as such, instead of as $0.00.
const dollars = (cost: number): string => (cost < 0.01 ? '< $0.01' : `≈ $${cost.toFixed(2)}`)

const UsageNote = ({ usage }: { usage: Usage }) => (
  <Tip label="Tokens sent to the model, including the whole conversation each step, and tokens it wrote. Cached tokens were sent before and cost about a tenth.">
    <p className="ml-1 text-xs text-muted-foreground">
      {tokens(usage.input)} in{usage.cached ? ` (${tokens(usage.cached)} cached)` : ''} · {tokens(usage.output)} out
    </p>
  </Tip>
)

// Copies the reply's text as markdown, without tool calls.
function CopyReply({ message }: { message: UIMessage }) {
  const [copied, setCopied] = useState(false)
  const text = message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n\n')
  if (!text.trim()) return null
  return (
    <MessageAction
      tooltip={copied ? 'Copied' : 'Copy'}
      className="text-muted-foreground"
      onClick={async () => {
        await call('/copy', { text })
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </MessageAction>
  )
}

export function Chat({
  id,
  initialFolder,
  initialCopy,
  initialApproval,
  initialPlan,
  initialUndone,
  noCopy,
  initialMessages,
  running,
  initialError,
  providers,
  provider,
  onOpenSettings,
  onModelChange,
  onThinkingChange,
  examples: showExamples,
  onWork,
  onSaved,
  onOpenChat,
  onClear,
  onFeedback,
  mode,
  projects,
  onFolderChange,
  attachRef,
  undoRef,
  docker,
  onShowBrowser
}: Props) {
  const [folder, setFolder] = useState(initialFolder)
  const [copy, setCopy] = useState(initialCopy)
  // What the user knows the folder as, and what choices are kept for.
  const project = copy?.project ?? folder
  // A chat opened in a folder (the + on a project) starts with the choice made for that folder before.
  const [approval, setApproval] = useState<Approval>(initialMessages.length ? initialApproval : (folder && remembered(folder)) || 'ask')
  const allowEdits = approval !== 'ask'
  const [asking, setAsking] = useState<string | null>(null)
  const folderRef = useRef(folder)
  folderRef.current = folder
  const needsFolder = mode === 'work' && !folder
  useEffect(() => onFolderChange(folder, project), [folder, project, onFolderChange])
  const approvalRef = useRef(approval)
  approvalRef.current = approval
  const [plan, setPlan] = useState(initialPlan)
  const planRef = useRef(plan)
  planRef.current = plan
  const [showAllowed, setShowAllowed] = useState(false)
  const [undone, setUndone] = useState(initialUndone)
  const undoneRef = useRef(undone)
  undoneRef.current = undone

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `${apiUrl}/chat`,
        headers: apiHeaders,
        // A reply that goes on after an approval adds to its message. A replay would clear that message first;
        // this keeps it. A new reply has its own message, so it starts empty either way.
        resumeStreamIsReplay: false,
        body: () => ({ folder: folderRef.current, ...settingsOf(approvalRef.current), plan: planRef.current, undone: undoneRef.current })
      }),
    []
  )
  const chat = useChat({
    id,
    messages: initialMessages,
    resume: running,
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses
  })
  const { messages, setMessages, sendMessage, regenerate, status, clearError, addToolApprovalResponse } = chat
  const replying = status === 'submitted' || status === 'streaming'
  // Opened while a reply is being written: busy from the first frame, until the window has joined it.
  const [joining, setJoining] = useState(running)
  useEffect(() => {
    if (replying) return setJoining(false)
    const timer = setTimeout(() => setJoining(false), 3000)
    return () => clearTimeout(timer)
  }, [replying])
  const busy = replying || joining
  // Shown until the next reply starts.
  const [earlierError, setEarlierError] = useState(initialError)
  useEffect(() => {
    if (busy) setEarlierError(undefined)
  }, [busy])
  const error = chat.error ?? (earlierError && !busy ? new Error(earlierError) : undefined)
  // The reply belongs to the main process: leaving this chat only stops following it. Stop ends it there too.
  const stopped = useRef(false)
  useEffect(() => {
    if (busy) stopped.current = false
  }, [busy])
  function stop() {
    stopped.current = true
    void call(`/chat/${id}/stop`, {})
    void chat.stop()
  }
  const started = messages.length > 0
  // Whether this new chat will work in its own copy of the project, made when its first message is sent.
  const [canCopy, setCanCopy] = useState(false)
  const [ownCopy, setOwnCopy] = useState(false)
  const [copying, setCopying] = useState(false)
  useEffect(() => {
    if (started || !folder || copy) return
    setCanCopy(false)
    setOwnCopy(false)
    let current = true
    call<{ can: boolean }>('/worktrees/can', { folder }).then(
      ({ can }) => current && setCanCopy(can),
      () => {}
    )
    return () => void (current = false)
  }, [folder, started, copy])
  async function makeCopy(text: string) {
    if (!folder) return
    setCopying(true)
    try {
      const made = await call<{ folder: string; branch: string }>('/worktrees', { folder, text })
      folderRef.current = made.folder
      setCopy({ project: folder, branch: made.branch })
      setFolder(made.folder)
    } finally {
      setCopying(false)
    }
  }
  const exitField = useRef<(() => void) | null>(null)

  // The main process saves what is sent and each reply. The window saves what the user changes besides that:
  // the approval choice, an undone change, an answered approval, a rewind. Only when something changed,
  // so opening a chat does not move it to the top of the list.
  const savedSettings = useRef(JSON.stringify({ folder, ...settingsOf(approval), plan, undone }))
  const savedMessages = useRef(messages)
  const wasBusy = useRef(busy)
  useEffect(() => {
    // Also at the moment a reply ends: after Stop, the main process can have more of it than the window does.
    if (busy || wasBusy.current) savedMessages.current = messages
    wasBusy.current = busy
    const settings = { folder, ...settingsOf(approval), plan, undone }
    const text = JSON.stringify(settings)
    const changed = messages !== savedMessages.current
    if (!changed && (text === savedSettings.current || !started)) return
    savedSettings.current = text
    savedMessages.current = messages
    call<ChatSummary[]>(`/chats/${id}`, changed ? { ...settings, messages } : settings).then(onSaved)
  }, [busy, started, folder, approval, plan, undone, messages, id, onSaved])

  // Latest first. All of them are undone, or none.
  async function undoChanges(toolCallIds: string[]) {
    await call(`/chats/${id}/undo`, { toolCallIds })
    setUndone((list) => [...list, ...toolCallIds])
  }
  useEffect(() => {
    undoRef.current = (copyIds) => {
      const known = messages.flatMap((message) => message.parts).flatMap((part) => ('toolCallId' in part ? [part.toolCallId] : []))
      return undoChanges(copyIds.map((copyId) => known.find((item) => item.replace(/[^\w-]/g, '_') === copyId) ?? copyId))
    }
  })

  // A new message instead of an answer to an approval: what waited can no longer be approved.
  // The main process does the same to the saved chat (closeOpenCalls).
  function closeWaiting() {
    const waits = (part: UIMessage['parts'][number]) => 'toolCallId' in part && part.state === 'approval-requested'
    if (!messages.some((message) => message.parts.some(waits))) return
    const errorText = 'Not carried out: the user went on without approving it.'
    setMessages((list) =>
      list.map((message) =>
        message.parts.some(waits)
          ? {
              ...message,
              parts: message.parts.map((part) =>
                waits(part) ? ({ ...part, approval: undefined, state: 'output-error', errorText } as unknown as typeof part) : part
              )
            }
          : message
      )
    )
  }

  // Rewind: drop a message of the user's and everything after it, and put its text back in the input.
  // The file changes made after it can be undone at the same time, latest first.
  const setText = useRef<(change: (typed: string) => string) => void>(() => {})
  const {
    waiting,
    add: addWaiting,
    take: takeWaiting
  } = useWaiting({
    id,
    messages,
    busy,
    broken: () => stopped.current || status === 'error',
    send: (text) => void sendMessage({ text }),
    // Before what is typed there now.
    putBack: (text) => setText.current((typed) => [text, typed].filter(Boolean).join('\n\n'))
  })
  const [rewindTo, setRewindTo] = useState<number | null>(null)
  // The reply whose changes the user is about to undo.
  const [undoing, setUndoing] = useState<UIMessage | null>(null)
  const [attachError, setAttachError] = useState('')
  const [rewindError, setRewindError] = useState('')
  const laterChanges = rewindTo === null ? [] : changesIn(folder, messages.slice(rewindTo), undone, noCopy)

  async function rewind(undoFiles: boolean) {
    if (rewindTo === null) return
    setRewindError('')
    if (undoFiles) {
      try {
        await undoChanges([...laterChanges].reverse())
      } catch (caught) {
        return setRewindError(errorOf(caught))
      }
    }
    const text = textOf(messages[rewindTo])
    setMessages(messages.slice(0, rewindTo))
    setRewindTo(null)
    setTimeout(() => setText.current(() => text))
  }

  // Branch: a new chat with this chat up to and including a reply, to try another direction.
  async function branch(index: number) {
    const branchId = crypto.randomUUID()
    const title = `${textOf(messages[0]).slice(0, 70)} (branch)`
    onSaved(
      await call<ChatSummary[]>(`/chats/${branchId}`, {
        title,
        folder,
        ...settingsOf(approval),
        plan,
        undone,
        branchOf: id,
        messages: messages.slice(0, index + 1)
      })
    )
    onOpenChat(branchId)
  }

  const [compacting, setCompacting] = useState(false)
  async function runCommand(command: Command, text = '') {
    setAttachError('')
    if (command === 'feedback') return onFeedback(text)
    if (command === 'plan') {
      if (!folder) return setAttachError('Planning first works in Code, in a project.')
      return turnPlan(!plan)
    }
    if (busy) return setAttachError(`Wait until the reply is done, then ${command === 'clear' ? 'clear the chat' : 'summarise'}.`)
    if (command === 'clear') return onClear().catch((caught) => setAttachError(errorOf(caught)))
    if (!started) return setAttachError('There is nothing to summarise yet.')
    setCompacting(true)
    await call<UIMessage[]>(`/chats/${id}/compact`, {})
      .then(setMessages, (caught) => setAttachError(errorOf(caught)))
      .finally(() => setCompacting(false))
  }

  // A reply that did not come to its end, and the button that goes on from there.
  const unfinished = unfinishedNote(messages.at(-1))
  function goOn() {
    clearError()
    // No reply at all: ask for one again. Otherwise the model goes on from what it did.
    if (messages.at(-1)?.role === 'user') void regenerate()
    else void sendMessage({ text: 'Continue' })
  }

  // Where the model's view of the chat starts after a compaction.
  const summarisedBefore = messages
    .map((message) => (message.metadata as { compaction?: { from: string } } | undefined)?.compaction)
    .filter(Boolean)
    .at(-1)?.from

  // Tokens sent to and received from the model, as the provider reports them.
  const replies = messages.flatMap((message) => (message.metadata as { usage?: Usage } | undefined)?.usage ?? [])
  const usage = replies.reduce((sum, used) => ({ input: sum.input + used.input, output: sum.output + used.output }), { input: 0, output: 0 })
  // Only when every reply has a known price: part of the cost would look like all of it.
  const cost = replies.length && replies.every((used) => typeof used.cost === 'number') ? replies.reduce((sum, used) => sum + used.cost!, 0) : undefined
  // How full the model's context window is: the latest request, when the provider reports the window size.
  const latestUsage = replies.at(-1)

  // One folder picker at a time: a second click while it is open does nothing.
  const picking = useRef(false)
  async function pickFolder() {
    if (picking.current) return
    picking.current = true
    const picked = await call<{ folder: string | null }>('/pick-folder', {})
      .then((result) => result.folder)
      .finally(() => (picking.current = false))
    if (picked) chooseFolder(picked)
  }

  // A folder used before keeps the approval choice made for it; a new one asks.
  function chooseFolder(next: string) {
    localStorage.setItem('lastFolder', next)
    folderRef.current = next
    setFolder(next)
    setCopy(null)
    const before = remembered(next)
    approvalRef.current = before ?? 'ask'
    setApproval(before ?? 'ask')
    if (!before) setAsking(next)
  }

  // Above the question of a new Code chat: which project it works in. Recent projects, or another folder.
  // Nothing below it moves, so the question and the animation stay in place when switching between Chat and Code.
  const projectPicker = mode === 'work' && (
    <DropdownMenu>
      <Tip label={folder} delay={500}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="mb-4 h-11 w-72 max-w-full shrink-0 justify-start gap-3 px-4">
            <FolderIcon className="size-5" />
            <span className="min-w-0 flex-1 truncate text-left">{project ? folderName(project) : 'Choose a project'}</span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent className="w-72 max-w-[calc(100vw-2rem)]">
        {projects.length > 0 && (
          <>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Recent projects</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={project ?? ''} onValueChange={chooseFolder}>
              {projects.slice(0, 8).map((project) => (
                <Tip key={project} label={project} side="right" delay={500}>
                  <DropdownMenuRadioItem value={project}>
                    <FolderIcon />
                    <span className="truncate">{folderName(project)}</span>
                  </DropdownMenuRadioItem>
                </Tip>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => void pickFolder()}>
          <FolderOpenIcon />
          Open folder…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  function decide(next: Approval) {
    if (project) localStorage.setItem(`allowEdits:${project}`, String(APPROVALS.indexOf(next)))
    approvalRef.current = next
    setApproval(next)
    setAsking(null)
  }

  function turnPlan(on: boolean) {
    planRef.current = on
    setPlan(on)
  }

  // Starting a plan ends plan mode. What was chosen before it, ask first or allow changes, applies again.
  function answerCall(part: ToolUIPart | DynamicToolUIPart, approvalId: string, approved: boolean) {
    const planned = getToolName(part) === 'propose_plan'
    if (planned && approved) turnPlan(false)
    void addToolApprovalResponse({
      id: approvalId,
      approved,
      ...(planned && !approved ? { reason: 'The user wants a different plan. Ask what should change.' } : {})
    })
  }

  const input = (
    <PromptInputProvider>
      <InputBridge setText={setText} />
      <AttachBridge attachRef={attachRef} />
      <TodoList messages={messages} />
      <Processes onShowBrowser={onShowBrowser} />
      {showExamples && !started && isComplete(provider) && (
        <Examples
          mode={mode}
          onFolder={() => {
            onWork()
            if (!folder) void pickFolder()
          }}
        />
      )}
      <PendingFiles />
      <div className="relative">
        {/* On the top edge of the box, so nothing moves when planning starts. */}
        {plan && (
          <Tip label="Nothing changes until you start the plan. Click to stop planning.">
            <button
              type="button"
              aria-label="Stop planning"
              onClick={() => turnPlan(false)}
              className="absolute -top-2.5 left-2.5 z-10 flex items-center gap-1 rounded-md border bg-background px-1.5 text-xs leading-4.5 text-primary hover:text-foreground [&_svg]:size-3"
            >
              <ClipboardListIcon />
              Plan mode
              <XIcon />
            </button>
          </Tip>
        )}
        <PromptInput
          className={started ? undefined : 'rounded-lg bg-background'}
          accept={ATTACH}
          multiple
          globalDrop
          maxFileSize={MAX_ATTACHMENT}
          onError={(problem) =>
            setAttachError(
              problem.code === 'max_file_size'
                ? 'Files can be up to 20 MB.'
                : problem.code === 'accept'
                  ? 'Attach images, PDF, Word, spreadsheet or text files.'
                  : problem.message
            )
          }
          // Throwing keeps the typed text in the box.
          onSubmit={async ({ text, files }) => {
            if (!text.trim() && !files.length) throw new Error('Nothing to send')
            if (busy && files.length) {
              setAttachError('Files can be sent when the reply is done.')
              throw new Error('Not now')
            }
            const command = commandIn(text)
            if (command && (!command.text || command.name === 'feedback')) return void runCommand(command.name, command.text)
            if (compacting || copying) throw new Error('Not now')
            // Without a model there is no reply: connect one first. The text waits in the box.
            if (!isComplete(provider)) {
              onOpenSettings()
              throw new Error('No model')
            }
            setAttachError('')
            if (command) {
              // Only /plan takes a task with it.
              if (busy) {
                setAttachError('Wait until the reply is done, then plan.')
                throw new Error('Not now')
              }
              if (!folder) {
                setAttachError('Planning first works in Code, in a project.')
                throw new Error('Not here')
              }
              turnPlan(true)
              text = command.text
            }
            if (busy) return addWaiting(text)
            if (ownCopy && !started && !copy)
              await makeCopy(text).catch((caught) => {
                setAttachError(errorOf(caught))
                throw caught
              })
            clearError()
            exitField.current?.()
            closeWaiting()
            sendMessage({ text: [...takeWaiting(), text].filter(Boolean).join('\n\n'), files })
          }}
        >
          {/* One line that grows with the text, up to a limit; send stays at the bottom right. */}
          <MessageBox
            folder={folder}
            commands={[...(started ? (['compact', 'clear'] as const) : []), ...(folder ? (['plan'] as const) : []), 'feedback']}
            onCommand={(command) => void runCommand(command)}
            disabled={needsFolder}
            placeholder={needsFolder ? 'Choose a project above to start' : folder ? 'Describe your task (@ file, / command)' : 'Ask anything...'}
            rows={1}
            className="min-h-0 py-2 pl-3"
            autoFocus
          />
          <InputGroupAddon align="inline-end" className="self-end gap-0.5 py-1 pr-[0.3rem] has-[>button]:mr-0">
            <AttachButton />
            {replying && <SendMeanwhile />}
            <PromptInputSubmit status={status} onStop={stop} disabled={needsFolder} />
          </InputGroupAddon>
        </PromptInput>
      </div>
      {copying && (
        <Shimmer className="mt-1 text-xs" duration={1.5}>
          Making a copy of the project…
        </Shimmer>
      )}
      {attachError && <p className="mt-1 text-xs text-destructive">{attachError}</p>}
    </PromptInputProvider>
  )

  // Folder, approval and model sit in a row under the input box.
  const controls = (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {/* A started Code chat shows its folder; before it starts, the project menu above the question chooses it. */}
      {folder && started && (
        <Tip label={copy ? `Its own copy of ${folderName(copy.project)}, on ${copy.branch}\n${folder}` : folder} delay={500}>
          <span className="flex items-center gap-1.5 px-2 text-sm text-muted-foreground [&_svg]:size-4">
            {copy ? <GitBranchIcon /> : <FolderIcon />}
            {folderName(project!)}
          </span>
        </Tip>
      )}
      {folder && (
        <DropdownMenu>
          <Tip label="What needs your approval">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                {approval === 'ask' ? <ShieldCheckIcon /> : approval === 'allow' ? <ShieldOffIcon /> : <ShieldEllipsisIcon />}
                <span className="hidden sm:inline">{approval === 'ask' ? 'Asks first' : approval === 'allow' ? 'Changes allowed' : 'Works on its own'}</span>
                <ChevronDownIcon className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuRadioGroup value={approval} onValueChange={(next) => decide(next as Approval)}>
              <DropdownMenuRadioItem value="ask" className="items-start">
                <ShieldCheckIcon className="mt-0.5" />
                <div>
                  <div>Ask first</div>
                  <div className="text-xs text-muted-foreground">Every change waits for your approval</div>
                </div>
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="allow" className="items-start">
                <ShieldOffIcon className="mt-0.5" />
                <div>
                  <div>Allow changes</div>
                  <div className="text-xs text-muted-foreground">Changes in {folderName(project!)} run without asking</div>
                </div>
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="alone" className="items-start">
                <ShieldEllipsisIcon className="mt-0.5" />
                <div>
                  <div>Work on its own</div>
                  <div className="text-xs text-muted-foreground">Also runs commands; risky ones ask you</div>
                </div>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setShowAllowed(true)}>
              <SquareTerminalIcon />
              Allowed commands…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canCopy && !started && (
        <Tip label="Gives this chat its own copy of the project, on its own branch, so chats do not get in each other's way. The copy starts from the last commit.">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Own copy"
            aria-pressed={ownCopy}
            className="text-muted-foreground aria-pressed:bg-accent aria-pressed:text-primary"
            onClick={() => setOwnCopy(!ownCopy)}
          >
            <GitBranchIcon />
            <span className="hidden sm:inline">Own copy</span>
          </Button>
        </Tip>
      )}
      {folder && <AllowedCommands folder={project!} docker={docker} open={showAllowed} onOpenChange={setShowAllowed} />}
      <ModelMenu providers={providers} provider={provider} onChange={onModelChange} onOpenSettings={onOpenSettings} />
      <ThinkingMenu provider={provider} busy={busy} onChange={onThinkingChange} />
      <span className="ml-auto" />
      {usage.input + usage.output > 0 && (cost !== undefined || !latestUsage?.window) && (
        <Tip label={`This chat: ${usage.input.toLocaleString()} tokens sent, ${usage.output.toLocaleString()} received`}>
          <span className="px-2 text-xs whitespace-nowrap text-muted-foreground">
            {cost === undefined ? `${tokens(usage.input + usage.output)} tokens` : dollars(cost)}
          </span>
        </Tip>
      )}
      {latestUsage?.window && latestUsage.context ? (
        <Context
          usedTokens={latestUsage.context}
          maxTokens={latestUsage.window}
          usage={{ inputTokens: usage.input, outputTokens: usage.output } as LanguageModelUsage}
        >
          <ContextTrigger size="sm" />
          <ContextContent align="end">
            <ContextContentHeader />
            <ContextContentBody className="space-y-1">
              <p className="pb-1 text-xs text-muted-foreground">This chat, all steps</p>
              <ContextInputUsage />
              <ContextOutputUsage />
            </ContextContentBody>
          </ContextContent>
        </Context>
      ) : null}
    </div>
  )

  // Asked once when a folder is chosen. Closing the dialog keeps the safe choice.
  const permission = (
    <Dialog open={asking !== null} onOpenChange={(open) => !open && decide('ask')}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Allow changes in {asking && folderName(asking)}?</DialogTitle>
          <DialogDescription>
            The assistant can create and edit files in <span className="break-all text-foreground">{asking}</span> and its subfolders, and nowhere else. Allow
            it to do so without asking, or approve each change yourself. You can switch this in the chat at any time.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => decide('ask')}>
            Ask before each change
          </Button>
          <Button onClick={() => decide('allow')}>Allow changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  if (!started)
    return (
      <div className="relative isolate flex min-h-0 flex-1 flex-col">
        <ParticleField exit={exitField} />
        {/* Greeting and input at the bottom, where the input stays once the chat starts; the animation fills the space above. */}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-end px-4">
          <div className="h-[min(46vh,320px)] [@media(max-height:480px)]:hidden" />
          {projectPicker}
          <h1 className="mb-6 text-center text-2xl font-medium tracking-tight">{mode === 'work' ? 'What do you need done?' : 'What do you want to know?'}</h1>
        </div>
        <div className="mx-auto w-full max-w-3xl px-4 pb-3">
          {input}
          {controls}
          {error && <ErrorNote error={error} />}
          {permission}
        </div>
      </div>
    )

  return (
    <>
      {/* Follows at once: sliding along would lag behind the text, with the live line bobbing at the edge. */}
      <Conversation className="min-h-0 flex-1" initial="instant" resize="instant">
        <ConversationContent className="mx-auto w-full max-w-3xl gap-4">
          {messages.map((message, messageIndex) => (
            <Fragment key={message.id}>
              {message.id === summarisedBefore && messageIndex > 0 && (
                <Tip label="The model now reads a summary of the messages above, to make room in its context window.">
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" />
                    Earlier messages summarised for the model
                    <span className="h-px flex-1 bg-border" />
                  </div>
                </Tip>
              )}
              {turns(message).map((turn, turnIndex, all) => (
                <Message key={turnIndex} from={turn.from}>
                  {(() => {
                    // A reply's work (thoughts, tool calls, notes between them) sits above
                    // the answer: what comes after the last tool call or thought.
                    const lastWork = turn.from === 'assistant' ? turn.parts.findLastIndex(isWork) : -1
                    const work = turn.parts.slice(0, lastWork + 1)
                    const answer = turn.parts.slice(lastWork + 1).filter((part) => part.type !== 'text' || part.text.trim())
                    const live = busy && message.id === messages.at(-1)?.id && turnIndex === all.length - 1
                    return (
                      <>
                        {lastWork >= 0 && (
                          <Steps
                            parts={work}
                            active={live}
                            answering={isAnswer(answer.map((part) => (part.type === 'text' ? part.text : '')).join(''))}
                            pages={(parts) => (
                              <PagesCard parts={parts} onDecision={(part, approved) => part.approval && answerCall(part, part.approval.id, approved)} />
                            )}
                            tool={(part) => (
                              <ToolCall
                                part={part}
                                live={live}
                                chatId={id}
                                folder={folder}
                                allowEdits={allowEdits}
                                docker={docker}
                                onDecision={(approvalId, approved) => answerCall(part, approvalId, approved)}
                                undone={undone.includes(part.toolCallId)}
                                canUndo={!!folder && !noCopy.includes(part.toolCallId)}
                                onUndo={(toolCallId) => undoChanges([toolCallId])}
                              />
                            )}
                          />
                        )}
                        {answer.some((part) => part.type === 'text' || part.type === 'file') && (
                          <MessageContent>
                            {answer.map((part, index) => {
                              // What the user typed is shown as typed; only replies are markdown.
                              if (part.type === 'text' && turn.from === 'user')
                                return (
                                  <p key={index} className="whitespace-pre-wrap break-words">
                                    {part.text}
                                  </p>
                                )
                              if (part.type === 'text') return <MessageResponse key={index}>{part.text}</MessageResponse>
                              if (part.type === 'file' && part.mediaType.startsWith('image/'))
                                return <img key={index} src={part.url} alt={part.filename ?? ''} className="max-h-48 max-w-full rounded-md" />
                              if (part.type === 'file') return <FileChip key={index} part={part} />
                              return null
                            })}
                          </MessageContent>
                        )}
                        {!folder && turn.from === 'assistant' && !live && madeIn(work).map((path) => <MadeFile key={path} chatId={id} path={path} />)}
                      </>
                    )
                  })()}
                  {/* The live line stands where the buttons come, so the chat does not shift when the reply is done. */}
                  {message.role === 'assistant' &&
                    turnIndex === all.length - 1 &&
                    (busy && message.id === messages.at(-1)?.id ? (
                      <LiveLine message={message} />
                    ) : (
                      <MessageActions className="-mt-1 -ml-1.5">
                        <CopyReply message={message} />
                        <MessageAction
                          tooltip="Branch into a new chat from here"
                          className="text-muted-foreground"
                          disabled={busy}
                          onClick={() => branch(messageIndex)}
                        >
                          <GitBranchIcon />
                        </MessageAction>
                        {changesIn(folder, [message], undone, noCopy).length > 0 && (
                          <MessageAction
                            tooltip="Undo the changes of this reply"
                            className="text-muted-foreground"
                            disabled={busy}
                            onClick={() => setUndoing(message)}
                          >
                            <Undo2Icon />
                          </MessageAction>
                        )}
                        {(message.metadata as { usage?: Usage } | undefined)?.usage && <UsageNote usage={(message.metadata as { usage: Usage }).usage} />}
                      </MessageActions>
                    ))}
                  {message.role === 'user' && (
                    <MessageActions
                      className={cn('-mt-1 justify-end opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100', busy && 'invisible')}
                    >
                      <MessageAction tooltip="Rewind to here" className="text-muted-foreground" onClick={() => setRewindTo(messageIndex)}>
                        <RotateCcwIcon />
                      </MessageAction>
                    </MessageActions>
                  )}
                </Message>
              ))}
            </Fragment>
          ))}
          {busy && messages.at(-1)?.role === 'user' && <LiveLine />}
          {/* Sent while the reply is written: they move into it when the agent reads them. */}
          {waiting.map((item) => (
            <Message key={item.id} from="user">
              <MessageContent className="opacity-60">
                <p className="whitespace-pre-wrap break-words">{item.text}</p>
              </MessageContent>
              <p className="text-right text-xs text-muted-foreground">{busy ? 'Read before the next step' : 'Read after your approval'}</p>
            </Message>
          ))}
          {error && <ErrorNote error={error} />}
          {compacting && (
            <Shimmer className="text-sm" duration={1.5}>
              Summarising the chat…
            </Shimmer>
          )}
          {!busy && unfinished && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {unfinished.text}
              <Button variant="outline" size="sm" onClick={goOn}>
                {unfinished.button}
              </Button>
            </div>
          )}
        </ConversationContent>
        <KeepEnd />
        <FollowSent sent={messages.findLast((message) => message.role === 'user')?.id} />
        <ConversationScrollButton />
      </Conversation>
      <div className="mx-auto w-full max-w-3xl px-4 pb-3">
        {input}
        {controls}
      </div>
      {permission}
      <UndoReply
        message={undoing}
        changes={undoing ? changesIn(folder, [undoing], undone, noCopy) : []}
        onUndo={undoChanges}
        onClose={() => setUndoing(null)}
      />
      <Dialog open={rewindTo !== null} onOpenChange={(open) => !open && (setRewindTo(null), setRewindError(''))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rewind to this message?</DialogTitle>
            <DialogDescription>
              This message and everything after it are removed, and its text goes back in the input box.
              {laterChanges.length > 0 && ` ${laterChanges.length} file ${laterChanges.length === 1 ? 'change was' : 'changes were'} made after it.`}
            </DialogDescription>
          </DialogHeader>
          {rewindError && <p className="text-sm text-destructive">{rewindError}</p>}
          <DialogFooter>
            {laterChanges.length > 0 && (
              <Button variant="outline" onClick={() => rewind(false)}>
                Keep file changes
              </Button>
            )}
            <Button onClick={() => rewind(laterChanges.length > 0)}>{laterChanges.length > 0 ? 'Rewind and undo changes' : 'Rewind'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// Undoes everything one reply changed. It lists the files first, since there is no way to redo it.
type UndoReplyProps = { message: UIMessage | null; changes: string[]; onUndo: (toolCallIds: string[]) => Promise<void>; onClose: () => void }
function UndoReply({ message, changes, onUndo, onClose }: UndoReplyProps) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setError(''), [message])
  const calls = (message?.parts ?? []) as {
    toolCallId?: string
    input?: { path?: string }
    output?: { saved?: string[]; changed?: string[]; notKept?: string }
  }[]
  const files = [
    ...new Set(
      calls.filter((part) => changes.includes(part.toolCallId ?? '')).flatMap((part) => part.output?.changed ?? part.output?.saved ?? part.input?.path ?? [])
    )
  ]
  const notKept = calls.filter((part) => part.output?.notKept).length
  async function undo() {
    setBusy(true)
    setError('')
    await onUndo([...changes].reverse())
      .then(onClose, (caught) => setError(errorOf(caught)))
      .finally(() => setBusy(false))
  }
  return (
    <Dialog open={message !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Undo the changes of this reply?</DialogTitle>
          <DialogDescription>
            {files.length === 1 ? 'This file goes back to how it was' : `These ${files.length} files go back to how they were`} before it.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-48 overflow-auto font-mono text-xs break-all">
          {files.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
        {notKept > 0 && (
          <p className="text-sm">
            {notKept === 1 ? 'One command' : `${notKept} commands`} in this reply {notKept === 1 ? 'is' : 'are'} not fully covered. Open the step to see why.
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void undo()}>
            Undo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// A reply as it went: what the user sent while it was written stands between the parts before and after it.
type Turn = { from: 'user' | 'assistant'; parts: UIMessage['parts'] }
function turns(message: UIMessage): Turn[] {
  if (message.role === 'user') return [{ from: 'user', parts: message.parts }]
  const list: Turn[] = [{ from: 'assistant', parts: [] }]
  for (const part of message.parts) {
    const text = sentMeanwhile(part)
    if (text) list.push({ from: 'user', parts: [{ type: 'text', text }] }, { from: 'assistant', parts: [] })
    else list.at(-1)!.parts.push(part)
  }
  return list.filter((turn, index) => index === list.length - 1 || turn.parts.some((part) => part.type !== 'step-start'))
}

// Why the last message has no finished reply, if so. Replies from before this was recorded have no state and count as finished.
function unfinishedNote(last: UIMessage | undefined): { text: string; button: string } | null {
  if (!last) return null
  if (last.role === 'user') return { text: 'This message has no reply yet.', button: 'Try again' }
  if (last.parts.some((part) => 'state' in part && part.state === 'approval-requested')) return null
  const state = (last.metadata as { state?: 'working' | 'done' | 'limit' | 'full' } | undefined)?.state
  if (state === 'limit') return { text: 'Paused: this reply reached the limit of steps for one reply.', button: 'Continue' }
  if (state === 'full') return { text: 'The model ran out of room before this reply was finished.', button: 'Continue' }
  if (state === 'working') return { text: 'This reply stopped before it was finished.', button: 'Continue' }
  return null
}

const ErrorNote = ({ error }: { error: Error }) => (
  <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
    {errorText(error)}
    {errorText(error).startsWith('Usage limit reached.') && <ManageUsage size="sm" className="text-foreground" />}
    {/^(Free limit reached|Not enough credit)\./.test(errorText(error)) && (
      <Button size="sm" variant="outline" className="text-foreground" asChild>
        <a href="https://openrouter.ai/settings/credits" target="_blank" rel="noreferrer">
          Add credit
        </a>
      </Button>
    )}
  </div>
)
