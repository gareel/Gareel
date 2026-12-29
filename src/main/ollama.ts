import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { defaultSettingsMiddleware, wrapLanguageModel } from 'ai'
import { createOllama } from 'ollama-ai-provider-v2'

// Models that run on the user's own computer, in Ollama. No key: Ollama answers any program on this computer.

// How much a model reads at once, unless it can take less. Ollama's own default is 4,096 tokens on most computers,
// which Gareel's instructions and tools fill by themselves. More takes more memory.
const WINDOW = 32_768

// Where Ollama listens. OLLAMA_HOST is its own setting for another place, such as "127.0.0.1:12000" or ":12000".
export function ollamaURL(host = process.env.OLLAMA_HOST ?? ''): string {
  const given = host.trim().replace(/^:/, '127.0.0.1:')
  if (!given) return 'http://127.0.0.1:11434'
  const url = new URL(/^https?:\/\//.test(given) ? given : `http://${given}`)
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1' // Listening everywhere includes here.
  if (!/^https?:|:\d+$/.test(given)) url.port = '11434'
  return url.origin
}

async function ask(path: string, body?: unknown): Promise<any> {
  const response = await fetch(ollamaURL() + path, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000)
  }).catch(() => {
    throw new Error(isInstalled() ? 'Ollama is not running. Start it and try again.' : 'Ollama is not installed.')
  })
  if (!response.ok) throw new Error(`Ollama answered ${response.status}.`)
  return response.json()
}

const isInstalled = (): boolean =>
  [join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama'), ...(process.env.PATH ?? '').split(delimiter)].some(
    (folder) => folder && (existsSync(join(folder, 'ollama.exe')) || existsSync(join(folder, 'ollama')))
  )

export type OllamaModel = { id: string; tools: boolean; sees: boolean; window: number }

export async function ollamaModel(id: string): Promise<OllamaModel> {
  const { capabilities = [], model_info: info = {} } = await ask('/api/show', { model: id })
  const most = Number(info[`${info['general.architecture']}.context_length`]) || WINDOW
  return { id, tools: capabilities.includes('tools'), sees: capabilities.includes('vision'), window: Math.min(WINDOW, most) }
}

// The models downloaded in Ollama. One it cannot describe is left out.
export async function ollamaModels(): Promise<OllamaModel[]> {
  const { models } = await ask('/api/tags')
  const found = await Promise.all((models as { name: string }[]).map(({ name }) => ollamaModel(name).catch(() => null)))
  return found.filter((model) => model !== null).sort((x, y) => x.id.localeCompare(y.id))
}

// The window goes with every request: Ollama loads a model again when it changes. Its OpenAI-compatible address cannot set it.
export const ollamaChat = (id: string, window: number) =>
  wrapLanguageModel({
    model: createOllama({ baseURL: `${ollamaURL()}/api` })(id),
    middleware: defaultSettingsMiddleware({ settings: { providerOptions: { ollama: { options: { num_ctx: window } } } } })
  })
