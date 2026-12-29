import { expect, test } from 'vitest'
import { shortlist } from '../src/renderer/src/shortlist'

const named = (...names: string[]) => names.map((name) => ({ id: name, name }))

test('the newest of each Claude family, in the order Anthropic lists them', () => {
  const models = named('Claude Sonnet 5.6', 'Claude Opus 5.6', 'Claude Haiku 5.5', 'Claude Sonnet 5.5', 'Claude Opus 5', 'Claude 3.5 Haiku')
  expect(shortlist(models, { type: 'anthropic', model: 'x' })).toEqual(['Claude Sonnet 5.6', 'Claude Opus 5.6', 'Claude Haiku 5.5'])
})

test('other providers: a short list whole, of a long one only the model in use', () => {
  expect(shortlist(named('a', 'b'), { type: 'compatible', model: 'b' })).toEqual(['a', 'b'])
  expect(shortlist(named(...'abcdefghijk'), { type: 'compatible', model: 'b' })).toEqual(['b'])
})

test("the user's own choice wins, also an empty one", () => {
  expect(shortlist(named('Claude Opus 5.6', 'Claude Opus 5'), { type: 'anthropic', model: 'x', shortlist: ['Claude Opus 5'] })).toEqual(['Claude Opus 5'])
  expect(shortlist(named('a'), { type: 'compatible', model: 'b', shortlist: [] })).toEqual([])
})
