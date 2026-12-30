import { APICallError } from 'ai'
import { expect, test, vi } from 'vitest'
import { compactIfFull } from '../src/main/compaction'

vi.mock('electron', () => ({}))
const { fit, withRoom } = await import('../src/main/room')

const call = (id: string, input: object = { path: `${id}.txt` }): any => ({
  role: 'assistant',
  content: [{ type: 'tool-call', toolCallId: id, toolName: 'read', input }]
})
const result = (id: string, chars: number, value = id.repeat(chars)): any => ({
  role: 'tool',
  content: [{ type: 'tool-result', toolCallId: id, toolName: 'read', output: { type: 'text', value } }]
})
const user: any = { role: 'user', content: [{ type: 'text', text: 'do it' }] }
const steps = (count: number, chars: number): any[] => [
  user,
  ...'abcdefghijklmnopqrstuvwxyz'
    .slice(0, count)
    .split('')
    .flatMap((id) => [call(id), result(id, chars)])
]
const size = (prompt: any): number => JSON.stringify(prompt).length
const lengths = (prompt: any): number[] => prompt.filter((m: any) => m.role === 'tool').map((m: any) => m.content[0].output.value.length)

test('nothing changes while it fits', () => {
  const prompt = steps(5, 1000)
  expect(fit(prompt, 0, 10_000, new Map())).toEqual(prompt)
})

test('the oldest results are shortened first, and the newest stay whole', () => {
  const prompt = steps(10, 3000) // Room for 30,000 characters; full at 22,500.
  const kept = new Map<string, number>()
  const short = fit(prompt, 0, 10_000, kept)
  expect(size(short)).toBeLessThan(18_000)
  expect(lengths(short)[0]).toBeLessThan(500)
  expect(lengths(short).at(-1)).toBe(3000)
  expect(short.map((message) => message.role)).toEqual(prompt.map((message) => message.role))
  expect(JSON.stringify(prompt)).not.toContain('left out') // The chat itself is untouched.

  // The next request starts the same way, so the provider can reuse what it read.
  const next = fit([...prompt, call('z'), result('z', 1000)], 0, 10_000, kept)
  expect(next.slice(0, short.length)).toEqual(short)
})

test('long texts in old calls are shortened too, and one huge result keeps its first part', () => {
  const writes = [user, call('a', { path: 'a.txt', content: 'x'.repeat(20_000) }), result('a', 10), call('b'), result('b', 10)]
  const short: any = fit(writes as any, 0, 5000, new Map())
  expect(short[1].content[0].input.path).toBe('a.txt')
  expect(short[1].content[0].input.content.length).toBeLessThan(500)

  const huge: any = fit([user, call('a'), result('a', 100_000)] as any, 0, 5000, new Map())
  expect(size(huge)).toBeLessThan(5000)
  expect(lengths(huge)[0]).toBeGreaterThan(3000)
})

// A provider that allows this many characters, and answers with the size it got.
const provider = (allowed: number, message = 'maximum context length is exceeded') => {
  const sizes: number[] = []
  const model: any = {
    specificationVersion: 'v4',
    provider: 'test',
    modelId: 'test',
    supportedUrls: {},
    doGenerate: async ({ prompt }: any) => {
      sizes.push(size(prompt))
      if (size(prompt) > allowed) throw new APICallError({ message, url: '', requestBodyValues: {}, statusCode: 400 })
      return 'ok'
    }
  }
  return { model, sizes }
}

test('a request that is still too long is shortened and sent again, and the limit is remembered', async () => {
  const { model, sizes } = provider(20_000)
  const limit = { tokens: 128_000 }
  const room: any = withRoom(model, limit, new Map())
  expect(await room.doGenerate({ prompt: steps(20, 3000) })).toBe('ok')
  expect(sizes.length).toBeGreaterThan(1)
  const before = sizes.length
  expect(await room.doGenerate({ prompt: steps(21, 3000) })).toBe('ok')
  expect(sizes.length).toBe(before + 1)
})

test('it says so when nothing is left to shorten, and leaves other errors alone', async () => {
  const long: any = [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(50_000) }] }]
  const room = (made: any): any => withRoom(made.model, { tokens: 128_000 }, new Map())
  await expect(room(provider(10_000)).doGenerate({ prompt: long })).rejects.toThrow('no longer fits')
  const other = provider(10, 'invalid api key')
  await expect(room(other).doGenerate({ prompt: steps(2, 100) })).rejects.toThrow('invalid api key')
  expect(other.sizes).toHaveLength(1)
})

test('a very long chat is shortened quickly', () => {
  const prompt = [user, ...Array.from({ length: 2000 }, (_, i) => [call(`c${i}`), result(`c${i}`, 0, 'x'.repeat(3000))]).flat()]
  const start = Date.now()
  expect(size(fit(prompt, 0, 1_000_000, new Map()))).toBeLessThan(2_300_000)
  expect(Date.now() - start).toBeLessThan(1000)
})

test('a chat is summarised at the learned limit, also when the provider never told its window', async () => {
  const model: any = {
    ...provider(0).model,
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'SUMMARY' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: { inputTokens: {}, outputTokens: {} },
      warnings: []
    })
  }
  const message = (id: string, role: string, context?: number): object => ({
    id,
    role,
    parts: [{ type: 'text', text: 'x' }],
    metadata: context ? { usage: { context } } : {}
  })
  const chat = [message('1', 'user'), message('2', 'assistant'), message('3', 'user'), message('4', 'assistant', 9000), message('5', 'user')]
  expect(await compactIfFull(model, chat, '', 10_000)).toEqual({ summary: 'SUMMARY', from: '3' })
  expect(await compactIfFull(model, chat, '', 100_000)).toBeUndefined()
})

test('digits count for more, since many models read each as a token', () => {
  const numbers = steps(4, 0)
  for (const message of numbers.filter((item) => item.role === 'tool')) message.content[0].output.value = '1234567890'.repeat(400)
  expect(lengths(fit(steps(4, 4000), 0, 10_000, new Map()))[0]).toBe(4000)
  expect(lengths(fit(numbers, 0, 10_000, new Map()))[0]).toBeLessThan(600)
})
