import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({}))
const { modelName, ollamaURL, thinkingFirst } = await import('../src/main/ollama')

test('where Ollama listens, from its own OLLAMA_HOST setting', () => {
  const at = {
    '': 'http://127.0.0.1:11434',
    '0.0.0.0': 'http://127.0.0.1:11434',
    ':12000': 'http://127.0.0.1:12000',
    'pc.lan:80': 'http://pc.lan',
    'https://ai.lan': 'https://ai.lan'
  }
  for (const [host, url] of Object.entries(at)) expect(ollamaURL(host), host).toBe(url)
})

test('a model name, also from a command or an address', () => {
  for (const given of [' qwen3:4b ', 'ollama run qwen3:4b', 'ollama pull qwen3:4b', 'https://ollama.com/library/qwen3:4b'])
    expect(modelName(given), given).toBe('qwen3:4b')
  expect(modelName('qwen3')).toBe('qwen3:latest')
  expect(modelName('hf.co/someone/Model-GGUF')).toBe('hf.co/someone/Model-GGUF:latest')
  for (const given of ['', 'two words', '../x', 'a;b']) expect(() => modelName(given), given).toThrow('Enter the name')
})

test('the thinking comes before the answer, and ends where the answer begins', async () => {
  const through = async (...parts: [string, string?][]) => {
    const given = parts.map(([type, delta]) => ({ type, id: type.split('-')[0], delta }))
    const list: any[] = []
    for await (const part of ReadableStream.from(given).pipeThrough(thinkingFirst()) as any) list.push(part.type + (part.delta ? `:${part.delta}` : ''))
    return list
  }
  const thought: [string, string?][] = [['text-start'], ['text-delta', ''], ['reasoning-start'], ['reasoning-delta', 'hm'], ['text-delta', '']]
  expect(await through(...thought, ['text-delta', '7'], ['text-delta', '.'], ['text-end'], ['reasoning-end'], ['finish'])).toEqual([
    'reasoning-start',
    'reasoning-delta:hm',
    'reasoning-end',
    'text-start',
    'text-delta:7',
    'text-delta:.',
    'text-end',
    'finish'
  ])
  // A step with only a tool call has no text.
  expect(await through(...thought, ['tool-call'], ['text-end'], ['reasoning-end'])).toEqual([
    'reasoning-start',
    'reasoning-delta:hm',
    'tool-call',
    'reasoning-end'
  ])
  expect(await through(['text-start'], ['text-delta', 'Hi'], ['text-end'])).toEqual(['text-start', 'text-delta:Hi', 'text-end'])
})
