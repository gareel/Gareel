import { expect, test } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import { compactIfFull, visible } from '../src/main/compaction'

const turn = (n: number, context = 10) => [
  { id: `u${n}`, role: 'user', parts: [{ type: 'text', text: `question ${n}` }] },
  { id: `a${n}`, role: 'assistant', parts: [{ type: 'text', text: `answer ${n}` }], metadata: { usage: { context } } }
]
const model = () =>
  new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: 'text', text: 'SUMMARY' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
      warnings: []
    } as any
  })
const run = (messages: any[], asked: boolean) => compactIfFull(model(), messages, '', 100, undefined, undefined, undefined, asked)

test('by itself only when nearly full, and then two turns stay', async () => {
  expect(await run([...turn(1), ...turn(2), ...turn(3)], false)).toBeUndefined()
  expect(await run([...turn(1), ...turn(2), ...turn(3, 90)], false)).toEqual({ summary: 'SUMMARY', from: 'u2' })
})

test('when asked, always, and the latest turn stays', async () => {
  const messages = [...turn(1), ...turn(2)]
  const compaction = await run(messages, true)
  expect(compaction).toEqual({ summary: 'SUMMARY', from: 'u2' })
  const now = visible(messages.map((message) => (message.id === 'a2' ? { ...message, metadata: { compaction } } : message)))
  expect(now.messages.map((message) => message.id)).toEqual(['u2', 'a2'])
  // Nothing older is left to summarise.
  expect(await run(now.messages, true)).toBeUndefined()
})
