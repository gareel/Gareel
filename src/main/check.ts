import type { StepResult } from 'ai'

// Did the agent check its work? When it wants to finish a reply in which it changed files and looked at none of
// the results, it gets one reminder. Only one, so it cannot go round in circles.

type Call = { name: string; input: any; saved?: string[] }

const WRITES = ['write', 'edit', 'edit_cells', 'write_document']
const CHECKS = ['run_command', 'process_output', 'run_python', 'grep']
// Nothing to check: the file holds exactly what was written.
const PLAIN = /\.(md|txt)$/i
const pathOf = (path: unknown): string =>
  String(path ?? '')
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .toLowerCase()

// The changed files nothing has looked at since. A command, a script or a look in the browser counts for all of them.
export function unchecked(calls: Call[]): string[] {
  const open = new Map<string, string>()
  for (const { name, input, saved } of calls) {
    const changed = WRITES.includes(name) ? [input?.path] : (saved ?? [])
    if (changed.length) for (const path of changed.filter((path) => !PLAIN.test(path))) open.set(pathOf(path), path)
    else if (name === 'read') open.delete(pathOf(input?.path))
    else if (CHECKS.includes(name) || name.startsWith('browser_')) open.clear()
  }
  return [...open.values()]
}

// What the reply did before it stopped for an approval. An approved call runs as the reply goes on.
export function callsBefore(message: any): Call[] {
  if (message?.role !== 'assistant') return []
  return (message.parts ?? []).flatMap((part: any) => {
    const name = part.type.startsWith('tool-') ? part.type.slice(5) : ''
    const ran = part.state === 'output-available' || (part.state === 'approval-responded' && part.approval?.approved)
    // A command the user declined, or that failed, was still an attempt to check.
    if (!name || (!ran && !CHECKS.includes(name))) return []
    return [{ name, input: part.input, saved: name === 'run_python' ? (part.output?.saved ?? (ran ? part.input?.save : undefined)) : undefined }]
  })
}

export const callsOf = (step: Pick<StepResult<any>, 'toolCalls' | 'toolResults'>): Call[] =>
  step.toolCalls.flatMap((call: any) => {
    const result: any = step.toolResults.find((item: any) => item.toolCallId === call.toolCallId)
    if (!result && !CHECKS.includes(call.toolName)) return []
    return [{ name: call.toolName, input: call.input, saved: result?.output?.saved }]
  })

const REMINDER = 'Automatic reminder from Gareel'
const TASKS_REMINDER = `${REMINDER} about the task list`
const steered = (part: any): string => (part.type === 'steering-message' ? (part.parts ?? []).map((item: any) => item.text ?? '').join('\n') : '')
// What the user sent while a reply was written; '' for any other part, also for the reminder.
export const sentMeanwhile = (part: any): string => (steered(part).startsWith(REMINDER) ? '' : steered(part))
export const wasReminded = (message: any): boolean =>
  message?.role === 'assistant' && message.parts?.some((part: any) => steered(part).startsWith(REMINDER) && !steered(part).startsWith(TASKS_REMINDER))

export const reminder = (files: string[]): string =>
  `${REMINDER}, not from the user: you changed ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''}, but have not checked the result. ` +
  'Do the smallest check that can prove it works, such as the tests that cover it, or reading the file back. Fix what is wrong. ' +
  'Then give your complete final answer again, because the user sees only the last one. If you cannot check it, say so in that answer. Do not mention this reminder.'

// Models write a task list and then forget it, so the user sees 0 done while the work goes on. After this many steps
// without an update, while items are open, the agent is told to bring it up to date.
const STEPS_WITHOUT_UPDATE = 5

// Gets the tool calls of each step, and says whether it is time for that. message: the reply so far, when it goes on after an approval.
export function taskWatch(message?: any): (calls: { name: string; input: any }[]) => boolean {
  let open = false
  let since = 0
  const step = (calls: { name: string; input: any }[]): boolean => {
    const list = calls.findLast((call) => call.name === 'todo')
    if (list) {
      open = (list.input?.items ?? []).some((item: any) => item.status !== 'done')
      since = 0
    } else if (calls.length) since++
    if (!open || since < STEPS_WITHOUT_UPDATE) return false
    since = 0
    return true
  }
  if (message?.role === 'assistant')
    for (const part of message.parts ?? []) if (part.type.startsWith('tool-')) step([{ name: part.type.slice(5), input: part.input }])
  return step
}

export const tasksReminder =
  `${TASKS_REMINDER}, not from the user: it has open items and you have not updated it for a while. ` +
  'Together with your next step, send the whole list again with the todo tool, with what is finished marked done. Then go on with the work. Do not mention this reminder.'
