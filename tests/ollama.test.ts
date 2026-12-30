import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({}))
const { modelName, ollamaURL } = await import('../src/main/ollama')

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
