import { expect, test } from 'vitest'
import { simulateReadableStream, streamText, generateText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { costOf, priceOf, withCost } from '../src/main/cost'

const usage = (total: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
  inputTokens: { total, noCache: total - cacheRead - cacheWrite, cacheRead, cacheWrite },
  outputTokens: { total: output, text: output, reasoning: 0 }
})
const price = { input: 4, output: 20, read: 0.2, write: 5, above: [{ size: 100_000, input: 8, output: 40, read: 0.4, write: 10 }] }

test('cached input has its own price', () => {
  expect(costOf(price, usage(51_000, 5_000, 20_000, 30_000))).toBeCloseTo(0.004 + 0.004 + 0.15 + 0.1)
})

test('a long request costs more as a whole', () => {
  expect(costOf(price, usage(100_000, 1_000))).toBeCloseTo(0.42)
  expect(costOf(price, usage(100_001, 1_000))).toBeCloseTo(0.84)
})

test('only models in the list have a price', () => {
  expect(priceOf('anthropic', 'claude-opus-5-5')).toMatchObject({ input: 4, output: 20, read: 0.2, write: 5 })
  expect(priceOf('openai', 'gpt-4.1')?.output).toBeGreaterThan(0)
  expect(priceOf('openai', 'claude-opus-5-5')).toBeUndefined()
  expect(priceOf('openai', 'some-new-model')).toBeUndefined()
})

test('adds up every request, streamed or not', async () => {
  const finishReason = { unified: 'stop' as const, raw: 'stop' }
  const model = new MockLanguageModelV4({
    doGenerate: { content: [{ type: 'text', text: 'a' }], finishReason, usage: usage(1_000, 100), warnings: [] },
    doStream: async () => ({ stream: simulateReadableStream({ chunks: [{ type: 'finish' as const, finishReason, usage: usage(1_000, 100) }] }) })
  })
  const cost = { dollars: 0 }
  const counted = withCost(model, price, cost)
  await generateText({ model: counted, prompt: 'x' })
  expect(cost.dollars).toBeCloseTo(0.006)
  await streamText({ model: counted, prompt: 'x' }).consumeStream()
  expect(cost.dollars).toBeCloseTo(0.012)
})
