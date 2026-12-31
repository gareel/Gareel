import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { defaultSettingsMiddleware, wrapLanguageModel } from 'ai'
import { net } from 'electron'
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

async function send(path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  const response = await fetch(ollamaURL() + path, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, signal }).catch(() => {
    throw new Error(isInstalled() ? 'Ollama is not running. Start it and try again.' : 'Ollama is not installed.')
  })
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? `Ollama answered ${response.status}.`)
  return response
}
const ask = async (path: string, body?: unknown): Promise<any> => (await send(path, body, AbortSignal.timeout(10_000))).json()

const isInstalled = (): boolean =>
  [join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama'), ...(process.env.PATH ?? '').split(delimiter)].some(
    (folder) => folder && (existsSync(join(folder, 'ollama.exe')) || existsSync(join(folder, 'ollama')))
  )

export type OllamaModel = { id: string; tools: boolean; sees: boolean; thinks: boolean; window: number }

async function ollamaModel(id: string): Promise<OllamaModel> {
  const { capabilities = [], model_info: info = {} } = await ask('/api/show', { model: id })
  const most = Number(info[`${info['general.architecture']}.context_length`]) || WINDOW
  return {
    id,
    tools: capabilities.includes('tools'),
    sees: capabilities.includes('vision'),
    thinks: capabilities.includes('thinking'),
    window: Math.min(WINDOW, most)
  }
}

// The models downloaded in Ollama. One it cannot describe is left out.
export async function ollamaModels(): Promise<OllamaModel[]> {
  const { models } = await ask('/api/tags')
  const found = await Promise.all((models as { name: string }[]).map(({ name }) => ollamaModel(name).catch(() => null)))
  return found.filter((model) => model !== null).sort((x, y) => x.id.localeCompare(y.id))
}

// Node's own fetch gives up after five minutes without a word, and a slow model can take longer to write a tool call.
const patientFetch = ((url: string | URL, init?: RequestInit) => net.fetch(String(url), init)) as typeof fetch

// Ollama's first pieces of an answer are empty while the model still thinks. The library starts the text there, so the
// thinking would come after the answer and stay open until the end. Here the text starts with its first word.
export function thinkingFirst(): TransformStream<any, any> {
  let start: unknown
  let thinking: string | undefined
  return new TransformStream({
    transform(part, controller) {
      if (part.type === 'text-start') return void (start = part)
      if (part.type === 'reasoning-start') thinking = part.id
      else if (part.type.startsWith('reasoning-') && !thinking) return // Closed below.
      if (part.type === 'reasoning-end') thinking = undefined
      if (start && part.type === 'text-end') return void (start = undefined) // There was no text.
      if (start && part.type === 'text-delta') {
        if (!part.delta) return
        if (thinking) controller.enqueue({ type: 'reasoning-end', id: thinking })
        thinking = undefined
        controller.enqueue(start)
        start = undefined
      }
      controller.enqueue(part)
    }
  })
}

// The window goes with every request: Ollama loads a model again when it changes. Its OpenAI-compatible address cannot set it.
export const ollamaChat = (id: string, window: number) =>
  wrapLanguageModel({
    model: createOllama({ baseURL: `${ollamaURL()}/api`, fetch: patientFetch })(id),
    middleware: [
      defaultSettingsMiddleware({ settings: { providerOptions: { ollama: { options: { num_ctx: window } } } } }),
      {
        wrapStream: async ({ doStream }) => {
          const { stream, ...rest } = await doStream()
          return { stream: stream.pipeThrough(thinkingFirst()), ...rest }
        }
      }
    ]
  })

// Models being downloaded, by name. They go on while the window shows something else, until Gareel closes.
type Download = { model: string; total: number; done: number; error?: string }
const downloads = new Map<string, { state: Download; stop: AbortController }>()
export const ollamaDownloads = (): Download[] => [...downloads.values()].map(({ state }) => state)
export function cancelDownload(model: string): void {
  downloads.get(model)?.stop.abort()
  downloads.delete(model)
}

// People copy a name, the command to download it, or the address of its page.
export function modelName(given: string): string {
  const name = given
    .trim()
    .replace(/^ollama\s+(pull|run)\s+/i, '')
    .replace(/^(https?:\/\/)?(www\.)?ollama\.com\/(library\/)?/i, '')
    .replace(/\/+$/, '')
  if (!/^\w[\w.-]*([/:]\w[\w.-]*)*$/.test(name)) throw new Error('Enter the name of a model, such as qwen3:4b.')
  // Without a version, Ollama takes and lists the latest.
  return /:[^/]+$/.test(name) ? name : `${name}:latest`
}

// Downloads a model through Ollama. Done once the download has begun, so a wrong name is known at once.
export function downloadModel(given: string, ready: (model: string) => void): Promise<void> {
  const model = modelName(given)
  const before = downloads.get(model)
  if (before && !before.state.error) return Promise.resolve()
  const state: Download = { model, total: 0, done: 0 }
  const stop = new AbortController()
  downloads.set(model, { state, stop })
  return new Promise((begun, failed) => {
    follow(state, stop.signal, begun).then(
      () => {
        downloads.delete(model)
        ready(model)
        begun()
      },
      (error: Error) => {
        if (stop.signal.aborted) return begun()
        const message = /file does not exist/.test(error.message) ? `Ollama has no model called ${model}.` : error.message
        if (state.total) state.error = message
        else downloads.delete(model)
        failed(new Error(message))
      }
    )
  })
}

async function follow(state: Download, signal: AbortSignal, begun: () => void): Promise<void> {
  const response = await send('/api/pull', { model: state.model }, signal)
  // A model comes in parts, each with its own size.
  const parts = new Map<string, { total: number; completed: number }>()
  let rest = ''
  let status = ''
  for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + text).split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line)
      if (event.error) throw new Error(event.error)
      status = event.status
      if (!event.total) continue
      parts.set(event.digest, { total: event.total, completed: event.completed ?? 0 })
      state.total = [...parts.values()].reduce((sum, part) => sum + part.total, 0)
      state.done = [...parts.values()].reduce((sum, part) => sum + part.completed, 0)
      begun()
    }
  }
  if (status !== 'success') throw new Error('The download stopped.')
}
