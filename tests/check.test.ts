import { expect, test } from 'vitest'
import { callsBefore, callsOf, reminder, sentMeanwhile, tasksReminder, taskWatch, unchecked, wasReminded } from '../src/main/check'

const write = (path: string) => ({ name: 'write', input: { path } })
const use = (name: string, input: object = {}) => ({ name, input })

test('a change nobody looked at is unchecked', () => {
  expect(unchecked([write('a.ts'), { name: 'run_python', input: {}, saved: ['out/total.xlsx'] }])).toEqual(['a.ts', 'out/total.xlsx'])
  expect(unchecked([use('read', { path: 'a.ts' }), write('a.ts')])).toEqual(['a.ts']) // Looked at before, not after.
  expect(unchecked([write('a.ts'), use('read', { path: 'b.ts' })])).toEqual(['a.ts'])
})

test('a look at the result counts as a check', () => {
  expect(unchecked([write('src/A.ts'), use('read', { path: './src\\a.ts' })])).toEqual([])
  for (const name of ['run_command', 'run_python', 'grep', 'browser_open']) expect(unchecked([write('a.ts'), write('b.ts'), use(name)]), name).toEqual([])
})

test('questions and plain notes need no check', () => {
  expect(unchecked([use('read', { path: 'a.ts' }), use('todo')])).toEqual([])
  expect(unchecked([write('notes.md'), write('list.TXT')])).toEqual([])
})

test('only changes that happened count, and declined checks count as tried', () => {
  const step = (toolCalls: object[], toolResults: object[]) => callsOf({ toolCalls, toolResults } as any)
  expect(unchecked(step([{ toolCallId: '1', toolName: 'edit', input: { path: 'a.ts' } }], []))).toEqual([])
  expect(unchecked(step([{ toolCallId: '1', toolName: 'edit', input: { path: 'a.ts' } }], [{ toolCallId: '1', output: {} }]))).toEqual(['a.ts'])

  const part = (type: string, state: string, more: object = {}) => ({ type, state, input: { path: 'a.ts' }, ...more })
  const reply = (...parts: object[]) => ({ role: 'assistant', parts })
  const approved = part('tool-write', 'approval-responded', { approval: { approved: true } })
  expect(unchecked(callsBefore(reply(approved)))).toEqual(['a.ts'])
  expect(unchecked(callsBefore(reply(part('tool-write', 'approval-responded', { approval: { approved: false } }))))).toEqual([])
  expect(unchecked(callsBefore(reply(part('tool-write', 'output-available'), part('tool-run_command', 'output-denied'))))).toEqual([])
  expect(callsBefore({ role: 'user', parts: [approved] })).toEqual([])
})

test('a reply that had its reminder is known', () => {
  const sent = (text: string) => ({ type: 'steering-message', parts: [{ type: 'text', text }] })
  expect(wasReminded({ role: 'assistant', parts: [sent(reminder(['a.ts']))] })).toBe(true)
  // What the user sends while a reply is written is no reminder.
  expect(wasReminded({ role: 'assistant', parts: [sent('Also do b')] })).toBe(false)
  expect([sent(reminder(['a.ts'])), sent('Also do b')].map(sentMeanwhile)).toEqual(['', 'Also do b'])
  expect(wasReminded({ role: 'assistant', parts: [{ type: 'text' }] })).toBe(false)
})

test('a forgotten task list is noticed after five steps, and again after five more', () => {
  const list = (...states: string[]) => [{ name: 'todo', input: { items: states.map((status) => ({ text: 'x', status })) } }]
  const write = [{ name: 'write', input: { path: 'a.ts' } }]
  const run = (watch: ReturnType<typeof taskWatch>, steps: number) => Array.from({ length: steps }, () => watch(write))
  const watch = taskWatch()
  expect(run(watch, 6)).not.toContain(true)
  watch(list('doing', 'todo'))
  expect(run(watch, 10)).toEqual([false, false, false, false, true, false, false, false, false, true])
  run(watch, 4)
  watch(list('done', 'doing'))
  expect(run(watch, 4)).not.toContain(true)
  watch(list('done', 'done'))
  expect(run(watch, 9)).not.toContain(true)
  // Going on after an approval, with the list from before it.
  const before = { role: 'assistant', parts: [{ type: 'tool-todo', input: list('doing')[0].input }, ...Array(3).fill({ type: 'tool-write', input: {} })] }
  expect(run(taskWatch(before), 2)).toEqual([false, true])
  // It is hidden from the user, and is not the reminder to check the work.
  const part = { type: 'steering-message', parts: [{ type: 'text', text: tasksReminder }] }
  expect(sentMeanwhile(part)).toBe('')
  expect(wasReminded({ role: 'assistant', parts: [part] })).toBe(false)
})
