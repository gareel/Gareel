import { readFile, stat } from 'node:fs/promises'
import { APICallError, wrapLanguageModel } from 'ai'
import { nativeImage, type NativeImage } from 'electron'

// Images the agent opens with read, and pictures of the browser pane: made smaller, and shown to the model in a way it accepts.

export const IMAGES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

const MAX_FILE = 20_000_000
const MAX_AS_IS = 3_500_000 // Electron cannot make GIF and WebP smaller; providers take up to 5 MB as base64.
const MAX_SENT = 1_000_000
const MAX_EDGE = 1568 // Enough to read a chart or a screenshot. Larger costs more on some models and is scaled down by others.

export type OpenedImage = { mediaType: string; data: string }

// What the bytes are, whatever the file is called: providers refuse an image that is labelled wrong.
function typeOf(data: Buffer): string | undefined {
  const start = data.toString('latin1', 0, 12)
  if (start.startsWith('\x89PNG')) return 'image/png'
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (start.startsWith('GIF8')) return 'image/gif'
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp'
  return undefined
}

export async function openImage(file: string): Promise<OpenedImage> {
  if ((await stat(file)).size > MAX_FILE) throw new Error('Images can be up to 20 MB.')
  const data = await readFile(file)
  const mediaType = typeOf(data)
  const asIs = (): OpenedImage => ({ mediaType: mediaType!, data: data.toString('base64') })
  if (mediaType === 'image/gif' || mediaType === 'image/webp') {
    if (data.length > MAX_AS_IS) throw new Error('GIF and WebP images can be up to 3.5 MB. Convert it to PNG or JPEG first.')
    return asIs()
  }
  const image = mediaType && nativeImage.createFromBuffer(data)
  if (!image || image.isEmpty()) throw new Error('This image is damaged, or is not a PNG, JPEG, GIF or WebP file.')
  const { width, height } = image.getSize()
  if (Math.max(width, height) <= MAX_EDGE && data.length <= MAX_SENT) return asIs()
  return shrink(image, mediaType === 'image/png')
}

// Small enough to send: as PNG when that is wanted and not too heavy, or else as JPEG.
export function shrink(image: NativeImage, asPng: boolean): OpenedImage {
  const { width, height } = image.getSize()
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height))
  const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
  const small = scale < 1 ? image.resize({ ...size, quality: 'best' }) : image
  const png = asPng ? small.toPNG() : undefined
  if (png && png.length <= MAX_SENT) return { mediaType: 'image/png', data: png.toString('base64') }
  return { mediaType: 'image/jpeg', data: small.toJPEG(85).toString('base64') }
}

// What the model gets of images a tool opened: the words, and the images themselves.
export const asContent = (message: string, images: OpenedImage | OpenedImage[]) => ({
  type: 'content' as const,
  value: [
    { type: 'text' as const, text: message },
    ...[images].flat().map(({ mediaType, data }) => ({ type: 'file' as const, mediaType, data: { type: 'data' as const, data } }))
  ]
})

type Model = ReturnType<typeof wrapLanguageModel>
type Request = Parameters<Model['doStream']>[0]
type Prompt = Request['prompt']

// Whether a model can see. undefined: the provider does not say, so it is tried.
export type Sight = { sees?: boolean }

export const isImage = (part: any): boolean => part.type === 'file' && /^image(\/|$)/.test(part.mediaType)
const imagesIn = (part: any): any[] => (part.type === 'tool-result' && part.output.type === 'content' ? part.output.value.filter(isImage) : [])
const hasImages = (prompt: Prompt): boolean =>
  prompt.some(({ content }) => typeof content !== 'string' && (content as any[]).some((part) => isImage(part) || imagesIn(part).length))

const UNSEEN =
  '[An image was left out here, because this model cannot see images. Tell the user: "This model cannot see images. To use them, choose a model that can in the menu below the message box." Then go on without it.]'

const withText = (part: any, text: string): any => ({
  ...part,
  output: {
    type: 'text',
    value: [...part.output.value.filter((item: any) => item.type === 'text').map((item: any) => item.text), text].join('\n')
  }
})

const withoutImages = (prompt: Prompt): Prompt =>
  prompt.map((message) =>
    typeof message.content === 'string'
      ? message
      : ({
          ...message,
          content: (message.content as any[]).map((part) =>
            isImage(part) ? { type: 'text', text: UNSEEN } : imagesIn(part).length ? withText(part, UNSEEN) : part
          )
        } as typeof message)
  )

// Most OpenAI-compatible services take images only in a user message, so there they follow the tool results.
export function imagesAfterResults(prompt: Prompt): Prompt {
  const moved: Prompt = []
  let images: any[] = []
  const place = (): void => {
    if (images.length) moved.push({ role: 'user', content: images })
    images = []
  }
  for (const message of prompt) {
    if (message.role !== 'tool') {
      place()
      moved.push(message)
      continue
    }
    const content = message.content.map((part: any) => {
      const found = imagesIn(part)
      if (!found.length) return part
      const { text } = part.output.value.find((item: any) => item.type === 'text') ?? { text: 'Image' }
      images.push({ type: 'text', text: `${text}, from the tool result above:` }, ...found)
      return withText(part, '[The image is in the next message.]')
    })
    moved.push({ ...message, content })
  }
  place()
  return moved
}

// How services say that a model takes no images. An image they find too large is another matter.
const NO_IMAGES = /image|vision|multi-?modal|modalit|content.{0,40}(string|text)|unexpected role/i
const TOO_LARGE = /too (large|big|long)|exceed|dimension/i
const refusesImages = (error: unknown): boolean => {
  if (!APICallError.isInstance(error) || ![400, 404, 415, 422, 500, 501].includes(error.statusCode ?? 0)) return false
  const text = `${error.message} ${error.responseBody ?? ''}`
  return NO_IMAGES.test(text) && !TOO_LARGE.test(text)
}

export function withSight(model: Model, sight: Sight, imagesInResults: boolean): Model {
  const send = async <T>(params: Request, call: (params: Request) => PromiseLike<T>): Promise<T> => {
    if (!hasImages(params.prompt)) return call(params)
    const blind = { ...params, prompt: withoutImages(params.prompt) }
    if (sight.sees === false) return call(blind)
    try {
      return await call(imagesInResults ? params : { ...params, prompt: imagesAfterResults(params.prompt) })
    } catch (error) {
      if (sight.sees || !refusesImages(error)) throw error
      const answer = await call(blind)
      sight.sees = false // It works without them, so the images were the problem.
      return answer
    }
  }
  return wrapLanguageModel({
    model,
    middleware: {
      wrapStream: ({ params, model: inner }) => send(params, (seen) => inner.doStream(seen)),
      wrapGenerate: ({ params, model: inner }) => send(params, (seen) => inner.doGenerate(seen))
    }
  })
}
