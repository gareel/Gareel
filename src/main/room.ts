import { APICallError, wrapLanguageModel } from 'ai'
import { isImage } from './vision'

// Room in the model's context window during a reply. Before each request that would not fit, the oldest tool results
// and the long texts in old tool calls are shortened, for the model only: the chat keeps everything.
// It frees a lot at once, since every change to what was sent before makes the provider read it all again.

type Model = ReturnType<typeof wrapLanguageModel>
type Request = Parameters<Model['doStream']>[0]
type Prompt = Request['prompt']

// How much fits, in tokens. It goes down when the provider says a request was too long.
export type Limit = { tokens: number }
// For a provider that does not say how large the window is.
export const ASSUMED_WINDOW = 128_000

const CHARS_PER_TOKEN = 3 // On the low side, so a request is rather counted as too large.
// Many models read each digit as a token of its own, so a table of numbers takes far more than its length says.
const weight = (text: string): number => text.length + (CHARS_PER_TOKEN - 1) * (text.match(/\d/g)?.length ?? 0)
const FULL = 0.75 // Leaves room for the answer.
const AFTER = 0.5
const RECENT = 0.2 // The newest results stay whole.
const SHORT = 300
const IMAGE_CHARS = 8000

const cut = (text: string, keep: number): string =>
  text.length <= keep + 200
    ? text
    : `${text.slice(0, keep)}\n[Gareel left out ${text.length - keep} characters here to make room. Read the file again or repeat the call if you need them.]`

const cutInput = (value: unknown, keep: number): unknown => {
  if (typeof value === 'string') return cut(value, keep)
  if (Array.isArray(value)) return value.map((item) => cutInput(item, keep))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cutInput(item, keep)]))
  return value
}

const imageCount = (part: any): number => (part.type === 'tool-result' && part.output.type === 'content' ? part.output.value.filter(isImage).length : 0)
const outputText = (output: any): string =>
  typeof output.value === 'string' ? output.value : JSON.stringify(output.value ?? '', (key, value) => (key === 'data' ? undefined : value))

function sizeOf(part: any): number {
  if (part.type === 'text' || part.type === 'reasoning') return weight(part.text)
  if (part.type === 'tool-call') return weight(JSON.stringify(part.input ?? ''))
  if (part.type === 'tool-result') return weight(outputText(part.output)) + imageCount(part) * IMAGE_CHARS
  return part.type === 'file' ? IMAGE_CHARS : 0
}
const sizeOfPrompt = (prompt: Prompt): number =>
  prompt.reduce(
    (sum, { content }) => sum + (typeof content === 'string' ? weight(content) : (content as any[]).reduce((all, part) => all + sizeOf(part), 0)),
    0
  )

function shortPart(part: any, keep: number): any {
  if (part.type === 'tool-call') return { ...part, input: cutInput(part.input, keep) }
  if (part.type !== 'tool-result') return part
  if (imageCount(part)) {
    const value = part.output.value.map((item: any) =>
      isImage(item) ? { type: 'text', text: '[Gareel left out the image to make room. Open it again if you need it.]' } : item
    )
    return { ...part, output: { ...part.output, value } }
  }
  const text = outputText(part.output)
  if (text.length <= keep + 200) return part
  return { ...part, output: { type: part.output.type.startsWith('error') ? 'error-text' : 'text', value: cut(text, keep) } }
}

// kept: how many characters stay of each shortened call. It is remembered, so the next request starts the same way.
const shorten = (prompt: Prompt, kept: Map<string, number>): Prompt =>
  prompt.map((message) =>
    typeof message.content === 'string'
      ? message
      : ({
          ...message,
          content: (message.content as any[]).map((part) => (kept.has(part.toolCallId) ? shortPart(part, kept.get(part.toolCallId)!) : part))
        } as typeof message)
  )

// other: the size of what goes along with the messages, in characters.
export function fit(prompt: Prompt, other: number, tokens: number, kept: Map<string, number>): Prompt {
  const room = tokens * CHARS_PER_TOKEN
  const short = shorten(prompt, kept)
  let size = sizeOfPrompt(short) + other
  if (size <= room * FULL) return short

  // Each tool call with its result, from old to new.
  const calls = new Map<string, any[]>()
  for (const { content } of prompt)
    if (typeof content !== 'string')
      for (const part of content as any[]) if (part.toolCallId) calls.set(part.toolCallId, [...(calls.get(part.toolCallId) ?? []), part])
  const sizeAt = (id: string, keep = kept.get(id)): number =>
    calls.get(id)!.reduce((sum, part) => sum + sizeOf(keep === undefined ? part : shortPart(part, keep)), 0)
  const free = (ids: string[], keep: number, target: number): void => {
    for (const id of ids) {
      if (size <= room * target) return
      const before = sizeAt(id)
      kept.set(id, Math.min(keep, kept.get(id) ?? keep))
      size -= before - sizeAt(id)
    }
  }

  const ids = [...calls.keys()]
  const older = ids.slice(0, -1)
  const newest = ids.slice(-1)
  let recentSize = newest.reduce((sum, id) => sum + sizeAt(id), 0)
  const recentFrom = older.findLastIndex((id) => (recentSize += sizeAt(id)) > room * RECENT) + 1
  // Images first: they take the most, and can be opened again.
  const hasImage = (id: string): boolean => calls.get(id)!.some((part) => imageCount(part))
  const old = older.slice(0, recentFrom)
  free([...old.filter(hasImage), ...old.filter((id) => !hasImage(id))], SHORT, AFTER)
  // Not enough: the recent ones too, and of the newest only its first part.
  free(older.slice(recentFrom), SHORT, FULL)
  free(newest, Math.floor(room / 4), FULL)
  return shorten(prompt, kept)
}

const TOO_LONG = /context.{0,20}(length|window|size|limit)|(prompt|input|request).{0,20}too (long|large)|too many (input )?tokens/i
const isTooLong = (error: unknown): boolean =>
  APICallError.isInstance(error) && [400, 413, 422].includes(error.statusCode ?? 0) && TOO_LONG.test(`${error.message} ${error.responseBody ?? ''}`)

const TRIES = 5 // A model with a small window behind a provider that does not say so.

export function withRoom(model: Model, limit: Limit, kept: Map<string, number>): Model {
  const send = async <T>(params: Request, call: (params: Request) => PromiseLike<T>): Promise<T> => {
    const tools = weight(JSON.stringify(params.tools ?? []))
    let prompt = fit(params.prompt, tools, limit.tokens, kept)
    for (let attempt = 1; ; attempt++) {
      try {
        return await call({ ...params, prompt })
      } catch (error) {
        if (!isTooLong(error)) throw error
        // The window is smaller than thought: go by what did not fit.
        const size = sizeOfPrompt(prompt) + tools
        limit.tokens = Math.min(limit.tokens, Math.floor(size / CHARS_PER_TOKEN)) * 0.8
        prompt = fit(params.prompt, tools, limit.tokens, kept)
        if (attempt >= TRIES || sizeOfPrompt(prompt) + tools >= size)
          throw new Error("This chat no longer fits in the model's context window. Start a new chat, or choose a model with a larger one.", { cause: error })
      }
    }
  }
  return wrapLanguageModel({
    model,
    middleware: {
      wrapStream: ({ params, model: inner }) => send(params, (fitting) => inner.doStream(fitting)),
      wrapGenerate: ({ params, model: inner }) => send(params, (fitting) => inner.doGenerate(fitting))
    }
  })
}
