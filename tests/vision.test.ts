import { APICallError } from 'ai'
import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ nativeImage: {} }))
const { imagesAfterResults, withSight } = await import('../src/main/vision')
const { fit } = await import('../src/main/room')

const file: any = { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'AAAA' } }
const user = (...content: any[]): any => ({ role: 'user', content })
const call = (...ids: string[]): any => ({
  role: 'assistant',
  content: ids.map((id) => ({ type: 'tool-call', toolCallId: id, toolName: 'read', input: { path: `${id}.png` } }))
})
const part = (id: string, output: object): any => ({ type: 'tool-result', toolCallId: id, toolName: 'read', output })
const image = (id: string): any => part(id, { type: 'content', value: [{ type: 'text', text: `Image ${id}.png` }, file] })
const text = (id: string, value = 'words'): any => part(id, { type: 'text', value })
const opened = [
  user({ type: 'text', text: 'look' }),
  call('a', 'b', 'c'),
  { role: 'tool', content: [image('a'), text('b')] },
  { role: 'tool', content: [image('c')] }
]
const images = (prompt: any): number => JSON.stringify(prompt).split('"type":"file"').length - 1

test('images follow all results of a step, in a user message that names them', () => {
  const moved: any = imagesAfterResults([...opened, call('d'), { role: 'tool', content: [text('d')] }])
  expect(moved.map((message: any) => message.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'user', 'assistant', 'tool'])
  expect(images(moved.filter((message: any) => message.role === 'tool'))).toBe(0)
  expect(moved[4].content).toEqual([
    { type: 'text', text: 'Image a.png, from the tool result above:' },
    file,
    { type: 'text', text: 'Image c.png, from the tool result above:' },
    file
  ])
})

const provider = (refusal?: string, status = 400) => {
  const seen: number[] = []
  const model: any = {
    specificationVersion: 'v4',
    provider: 'test',
    modelId: 'test',
    supportedUrls: {},
    doGenerate: async ({ prompt }: any) => {
      seen.push(images(prompt))
      if (refusal && images(prompt)) throw new APICallError({ message: refusal, url: '', requestBodyValues: {}, statusCode: status })
      return 'ok'
    }
  }
  return { model, seen }
}

test.each([
  ['No endpoints found that support image input', 404],
  ['unknown variant `image_url`, expected `text`', 422],
  ['messages[3].content must be a string', 400],
  ['At most 0 image(s) may be provided in one request.', 400]
])('a model that refuses images goes on without them, and is not tried again: %s', async (message, status) => {
  const { model, seen } = provider(message, status)
  const sight: { sees?: boolean } = {}
  const eyes: any = withSight(model, sight, false)
  expect(await eyes.doGenerate({ prompt: opened })).toBe('ok')
  expect(await eyes.doGenerate({ prompt: opened })).toBe('ok')
  expect(seen).toEqual([2, 0, 0])
  expect(sight.sees).toBe(false)
})

test('other errors are shown, and say nothing about the model', async () => {
  for (const [message, status] of [
    ['invalid api key for vision', 401],
    ['image dimensions exceed the limit', 400]
  ] as const) {
    const { model, seen } = provider(message, status)
    const sight = {}
    await expect((withSight(model, sight, false) as any).doGenerate({ prompt: opened })).rejects.toThrow(message)
    expect(seen).toHaveLength(1)
    expect(sight).toEqual({})
  }
})

test('a model known to be blind never gets an image, also not an attached one', async () => {
  const { model, seen } = provider()
  await (withSight(model, { sees: false }, true) as any).doGenerate({ prompt: [user(file), ...opened] })
  expect(seen).toEqual([0])
})

test('old images make room before old text', () => {
  const steps: any[] = [call('t'), { role: 'tool', content: [text('t', 'x'.repeat(8500))] }, call('a'), { role: 'tool', content: [image('a')] }]
  for (const id of ['e', 'f']) steps.push(call(id), { role: 'tool', content: [text(id, 'x'.repeat(3000))] })
  const short: any = fit([user({ type: 'text', text: 'look' }), ...steps], 0, 10_000, new Map())
  expect(images(short)).toBe(0)
  expect(JSON.stringify(short)).toContain('Open it again')
  expect(short[2].content[0].output.value).toHaveLength(8500)
})
