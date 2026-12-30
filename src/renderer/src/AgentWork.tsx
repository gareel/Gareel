import { getToolName, isToolUIPart, type DynamicToolUIPart, type ToolUIPart, type UIMessage } from 'ai'
import { BotIcon, CheckIcon, ChevronDownIcon, ListTodoIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { MessageResponse } from '@/components/ai-elements/message'
import {
  Queue,
  QueueItem,
  QueueItemContent,
  QueueItemIndicator,
  QueueList,
  QueueSection,
  QueueSectionContent,
  QueueSectionTrigger
} from '@/components/ai-elements/queue'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { Task, TaskContent, TaskItem, TaskTrigger } from '@/components/ai-elements/task'
import { cn } from '@/lib/utils'

// The agent's task list and its helpers, as the chat shows them.

type Part = ToolUIPart | DynamicToolUIPart
type Todo = { text: string; status: 'todo' | 'doing' | 'done' }
type Progress = { steps: { tool: string; detail: string }[]; text?: string; done: boolean; error?: string }

// The newest list the agent sent in this chat, while the reply it belongs to goes on or stopped halfway.
// Once that reply is finished the list has done its work, also when the agent did not tick off the last items.
function latestTodos(messages: UIMessage[]): Todo[] | null {
  for (const message of [...messages].reverse())
    for (const part of [...message.parts].reverse())
      if (isToolUIPart(part) && getToolName(part) === 'todo' && part.input) {
        const state = (message.metadata as { state?: string } | undefined)?.state
        const waits = message.parts.some((item) => isToolUIPart(item) && (item.state === 'approval-requested' || item.state === 'approval-responded'))
        if (state !== 'working' && state !== 'limit' && state !== 'full' && !waits) return null
        return (part.input as { items?: Todo[] }).items ?? null
      }
  return null
}

// How long the reply has been going on, from the third second on: a moving number shows that it is not stuck.
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.floor((now - since) / 1000)
  if (seconds < 3) return null
  return (
    <span className="shrink-0 text-xs whitespace-nowrap tabular-nums">
      {seconds >= 60 && `${Math.floor(seconds / 60)}m `}
      {seconds % 60}s
    </span>
  )
}

// Above the message box while the list has open items, so the user sees where the work is.
export function TodoList({ messages }: { messages: UIMessage[] }) {
  const todos = latestTodos(messages)
  if (!todos?.length || todos.every((todo) => todo.status === 'done')) return null
  const done = todos.filter((todo) => todo.status === 'done').length
  return (
    <Queue className="mb-2 rounded-lg px-1.5 py-1.5 shadow-none">
      <QueueSection>
        <QueueSectionTrigger className="bg-transparent px-1.5 py-1">
          <span className="flex items-center gap-2">
            <ChevronDownIcon className="size-4 transition-transform group-data-[state=closed]:-rotate-90" />
            <ListTodoIcon className="size-4" />
            Tasks · {done} of {todos.length} done
          </span>
        </QueueSectionTrigger>
        <QueueSectionContent>
          <QueueList className="mt-1">
            {todos.map((todo, index) => (
              <QueueItem key={index} className="flex-row items-center gap-2 px-1.5">
                <span className="flex size-3.5 shrink-0 items-center justify-center">
                  {todo.status === 'done' ? (
                    <CheckIcon aria-label="Done" className="size-3.5 text-primary/70" />
                  ) : (
                    <QueueItemIndicator className={cn('mt-0', todo.status === 'doing' && 'border-primary bg-primary')} />
                  )}
                </span>
                <QueueItemContent completed={todo.status === 'done'} className={cn(todo.status === 'doing' && 'text-foreground')}>
                  {todo.text}
                </QueueItemContent>
              </QueueItem>
            ))}
          </QueueList>
        </QueueSectionContent>
      </QueueSection>
    </Queue>
  )
}

// A todo call among the steps: one quiet line, the list itself is above the message box.
export function TodoStep({ part }: { part: Part }) {
  const todos = ((part.input as { items?: Todo[] } | undefined)?.items ?? []) as Todo[]
  const done = todos.filter((todo) => todo.status === 'done').length
  return <span className="text-sm text-muted-foreground">Updated the task list{todos.length ? ` · ${done} of ${todos.length} done` : ''}</span>
}

const stepLabels: Record<string, string> = {
  read: 'Read',
  list: 'List',
  grep: 'Search',
  web_search: 'Web search',
  web_fetch: 'Read page',
  search_chats: 'Search chats'
}

// A helper's work: open while it runs, folded to one line when it is done, with its answer inside.
export function HelperStep({ part, live }: { part: Part; live: boolean }) {
  const input = (part.input ?? {}) as { description?: string; prompt?: string }
  const progress = (part.state === 'output-available' ? part.output : undefined) as Progress | undefined
  const unfinished = !progress?.done && part.state !== 'output-error' && part.state !== 'output-denied'
  const running = unfinished && live
  const [open, setOpen] = useState(running)
  useEffect(() => setOpen(running), [running])
  const steps = progress?.steps ?? []
  const failed = part.state === 'output-error' ? part.errorText : (progress?.error ?? (unfinished && !live ? 'Stopped.' : undefined))
  const title = input.description || 'Helper'
  return (
    <Task open={open} onOpenChange={setOpen}>
      <TaskTrigger title={title}>
        <button type="button" className="flex w-fit items-center gap-1.5 text-left text-sm text-muted-foreground hover:text-foreground">
          {running ? (
            <Shimmer as="span" duration={1.5}>
              {`Helper: ${title}`}
            </Shimmer>
          ) : (
            <span>Helper: {title}</span>
          )}
          <span className="text-xs">
            · {steps.length} step{steps.length === 1 ? '' : 's'}
          </span>
          {failed && <span className="text-xs text-destructive">· {failed === 'Stopped.' ? 'stopped' : 'failed'}</span>}
          <ChevronDownIcon className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </TaskTrigger>
      <TaskContent>
        {input.prompt && <TaskItem className="line-clamp-3 whitespace-pre-wrap">{input.prompt}</TaskItem>}
        {steps.map((step, index) => (
          <TaskItem key={index} className="flex min-w-0 gap-1.5">
            <span className="shrink-0">{stepLabels[step.tool] ?? step.tool}</span>
            <span className="truncate font-mono text-xs leading-5">{step.detail}</span>
          </TaskItem>
        ))}
        {failed && failed !== 'Stopped.' && <TaskItem className="text-destructive">{failed}</TaskItem>}
        {progress?.text && (
          <TaskItem className="max-h-72 overflow-auto rounded-md border bg-background p-2 text-foreground">
            <MessageResponse>{progress.text}</MessageResponse>
          </TaskItem>
        )}
      </TaskContent>
    </Task>
  )
}

export { BotIcon as HelperIcon, ListTodoIcon as TodoIcon }
