import { expect, test } from 'vitest'
import { ollamaURL } from '../src/main/ollama'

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
