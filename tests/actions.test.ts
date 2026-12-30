import { jsonSchema, tool, type ToolSet } from 'ai'
import { expect, test } from 'vitest'
import { findActions, shortList } from '../src/main/actions'

const action = (description: string) =>
  tool({
    description,
    inputSchema: jsonSchema<{ id?: number }>({ type: 'object', properties: { id: { type: 'number' } }, required: ['id'] }),
    execute: async (input) => ({ got: input })
  })
const some = (count: number): ToolSet => Object.fromEntries(Array.from({ length: count }, (_, i) => [`tasks__part${i}`, action(`Does part ${i}`)]))
const asks = (tools: ToolSet) => Object.fromEntries(Object.keys(tools).map((name) => [name, () => 'user-approval' as const]))
const run = (item: any, input: unknown) => item.execute(input, {})

test('a few actions are listed in full; more become a lookup and one tool to use them', () => {
  expect(shortList({}, {})).toMatchObject({ tools: {}, names: '' })
  const few = some(10)
  expect(shortList(few, asks(few))).toMatchObject({ tools: few, names: '' })
  const many = some(11)
  const short = shortList(many, asks(many))
  expect(Object.keys(short.tools)).toEqual(['find_connector_action', 'use_connector_action'])
  expect(short.names.split(', ')).toHaveLength(11)
})

test('an exact name finds that action only; words find the best matches', () => {
  const actions = { ...some(9), mail__sendMessage: action('Send an email'), mail__search: action('Find a message') }
  expect(findActions(actions, 'mail__search')).toEqual(['mail__search'])
  expect(findActions(actions, 'send message')).toEqual(['mail__sendMessage', 'mail__search'])
  expect(findActions(actions, 'part')).toHaveLength(5)
  expect(findActions(actions, 'weather')).toEqual([])
  expect(findActions(actions, 'constructor')).toEqual([])
})

test('using an action passes its input on, and asks as that action does', async () => {
  const actions = some(11)
  const approval = { ...asks(actions), tasks__part1: () => 'not-applicable' as const }
  const { tools, approval: ask } = shortList(actions, approval) as any
  expect(JSON.parse(await run(tools.find_connector_action, { query: 'tasks__part3' }))).toEqual([
    { action: 'tasks__part3', description: 'Does part 3', input: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] } }
  ])
  expect(await run(tools.use_connector_action, { action: 'tasks__part3', input: { id: 7 } })).toEqual({ got: { id: 7 } })
  expect(await ask.use_connector_action({ action: 'tasks__part3', input: { id: 7 } })).toBe('user-approval')
  expect(await ask.use_connector_action({ action: 'tasks__part1', input: { id: 7 } })).toBe('not-applicable')
  // One that cannot work fails without asking the user.
  expect(await ask.use_connector_action({ action: 'tasks__part3', input: {} })).toBe('not-applicable')
  await expect(run(tools.use_connector_action, { action: 'tasks__part3', input: {} })).rejects.toThrow('Missing from the input: id')
  for (const name of ['tasks__nope', 'constructor']) {
    expect(await ask.use_connector_action({ action: name, input: {} })).toBe('not-applicable')
    await expect(run(tools.use_connector_action, { action: name, input: {} })).rejects.toThrow('There is no action')
  }
})
