import { expect, test } from 'vitest'
import { callsBefore, callsOf, unchecked, wasReminded } from '../src/main/check'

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
  expect(wasReminded({ role: 'assistant', parts: [{ type: 'steering-message' }] })).toBe(true)
  expect(wasReminded({ role: 'assistant', parts: [{ type: 'text' }] })).toBe(false)
})
