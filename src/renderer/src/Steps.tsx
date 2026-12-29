import { getToolName, isToolUIPart, type DynamicToolUIPart, type ReasoningUIPart, type ToolUIPart, type UIMessage } from 'ai'
import {
  BookOpenIcon,
  BookmarkIcon,
  HistoryIcon,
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
import { useEffect, useState, type ReactNode } from 'react'
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader, ChainOfThoughtStep } from '@/components/ai-elements/chain-of-thought'
import { MessageResponse } from '@/components/ai-elements/message'
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { HelperIcon, TodoIcon } from './AgentWork'

type Part = UIMessage['parts'][number]
type Tool = ToolUIPart | DynamicToolUIPart

const icons: Record<string, LucideIcon> = {
  read: FileTextIcon,
  list: FolderIcon,
  grep: SearchIcon,
  write: FilePlusIcon,
  edit: PencilIcon,
  write_document: FileDownIcon,
  run_python: SquareTerminalIcon,
  run_command: SquareTerminalIcon,
  propose_plan: ClipboardListIcon,
  process_output: SquareTerminalIcon,
  stop_process: SquareTerminalIcon,
  skill: BookOpenIcon,
  remember: BookmarkIcon,
  search_chats: HistoryIcon,
  todo: TodoIcon,
  task: HelperIcon,
  web_fetch: GlobeIcon,
  web_search: SearchIcon,
  browser_open: AppWindowIcon,
  browser_snapshot: AppWindowIcon,
  browser_click: MousePointerClickIcon,
  browser_type: KeyboardIcon,
  browser_press: KeyboardIcon,
  browser_scroll: MoveVerticalIcon
}

const iconFor = (name: string): LucideIcon => icons[name] ?? (name.includes('__') ? PlugIcon : WrenchIcon)

// What the user sent while the reply was written; '' for any other part, also for Gareel's own reminder (see src/main/check.ts).
export function sentMeanwhile(part: Part): string {
  if (part.type !== 'steering-message') return ''
  const text = part.parts.map((item) => (item.type === 'text' ? item.text : '')).join('\n')
  return text.startsWith('Automatic reminder from Gareel') ? '' : text
}

// The work before a reply's answer: thoughts, tool calls and notes between them.
// Gareel's reminder to check the result counts too: what the agent said before it is not the final answer.
export const isWork = (part: Part): boolean => isToolUIPart(part) || part.type === 'reasoning' || part.type === 'steering-message'

// One thought: a single line that opens on click. Opening by itself would push the answer around,
// and some models send a whole thought at once, just before they answer.
function Thought({ part }: { part: ReasoningUIPart }) {
  return (
    <Reasoning isStreaming={part.state === 'streaming'} defaultOpen={false} className="mb-0">
      {/* The step already shows the brain icon. */}
      <ReasoningTrigger className="w-fit [&>svg:first-child]:hidden" />
      {part.text.trim() && <ReasoningContent className="mt-2">{part.text}</ReasoningContent>}
    </Reasoning>
  )
}

// Text after the last step is a short note before the next step, or the answer. It counts as the answer
// once it is longer than a note or has a second paragraph or a list.
export const isAnswer = (text: string): boolean => text.length > 240 || text.trim().includes('\n')

type Props = { parts: Part[]; active: boolean; answering: boolean; tool: (part: Tool) => ReactNode }

// Open while the agent works or waits for an approval; folded into one line once it answers or is done.
export function Steps({ parts, active, answering, tool }: Props) {
  const waiting = parts.some((part) => isToolUIPart(part) && part.state === 'approval-requested')
  // Just approved: the reply goes on in a moment, so the steps stay as they are.
  const approved = parts.some((part) => isToolUIPart(part) && part.state === 'approval-responded')
  const unfolded = waiting || approved || (active && !answering)
  const [open, setOpen] = useState(unfolded)
  useEffect(() => setOpen(unfolded), [unfolded])
  const tools = parts.filter(isToolUIPart).length
  const title = waiting ? (
    'Waiting for your approval'
  ) : active || approved ? (
    <Shimmer as="span" duration={1.5}>
      Working…
    </Shimmer>
  ) : tools ? (
    `Used ${tools} tool${tools === 1 ? '' : 's'}`
  ) : (
    'Thought it through'
  )

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="max-w-none space-y-0">
      <ChainOfThoughtHeader className="w-fit">{title}</ChainOfThoughtHeader>
      <ChainOfThoughtContent className="pt-3">
        {parts.map((part, index) => {
          if (isToolUIPart(part)) {
            const busy = part.state !== 'output-available' && part.state !== 'output-error' && part.state !== 'output-denied'
            return <ChainOfThoughtStep key={part.toolCallId} icon={iconFor(getToolName(part))} status={busy ? 'active' : 'complete'} label={tool(part)} />
          }
          if (part.type === 'reasoning')
            // While the reply runs an empty thought keeps its line, so nothing below it moves up.
            return part.text.trim() || active ? <ChainOfThoughtStep key={index} icon={BrainIcon} label={<Thought part={part} />} /> : null
          if (part.type === 'steering-message')
            return (
              <ChainOfThoughtStep
                key={index}
                icon={ListChecksIcon}
                label={<span className="text-muted-foreground">Gareel asked it to check the result</span>}
              />
            )
          if (part.type === 'text' && part.text.trim())
            return (
              <ChainOfThoughtStep
                key={index}
                icon={MessageSquareIcon}
                label={<MessageResponse className="text-muted-foreground">{part.text}</MessageResponse>}
              />
            )
          return null
        })}
      </ChainOfThoughtContent>
    </ChainOfThought>
  )
}
