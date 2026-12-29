import type { ProviderType } from './api'

// What a new user chooses from. The docs' Getting started page names the same: tests/docs.test.ts checks that.
export const services: { name: string; type: ProviderType; baseURL: string; keys?: string }[] = [
  { name: 'Anthropic', type: 'anthropic', baseURL: '', keys: 'https://platform.claude.com/keys/api-keys' },
  { name: 'OpenAI', type: 'compatible', baseURL: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { name: 'OpenRouter', type: 'compatible', baseURL: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/keys' },
  { name: 'Other', type: 'compatible', baseURL: '' }
]

// Shown until there is a first chat. A click fills in the message; the user sends it.
export const examples = [
  {
    label: 'Compare three apps',
    needs: 'web',
    text: 'Compare three free apps for taking notes on Windows. Put the main differences in a table and say which one you would pick.'
  },
  { label: 'Summarize a document', needs: 'file', text: 'Summarize this document in five points, and list what I need to act on.' },
  { label: 'Explain a folder', needs: 'folder', text: 'Look through this folder and explain what is in it. Change nothing.' }
] as const
