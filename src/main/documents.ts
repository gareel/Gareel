import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'

// PDF, Word and spreadsheet files as plain text, so the read tool can show them like any text file.
// The libraries load on first use, so they cost nothing at startup.

const MAX_DOCUMENT_BYTES = 50_000_000
const SPREADSHEETS = new Set(['.xlsx', '.xlsm', '.xls', '.ods'])

export const isDocument = (file: string): boolean => ['.pdf', '.docx'].includes(extname(file).toLowerCase()) || SPREADSHEETS.has(extname(file).toLowerCase())

// The last converted file, so reading a long document in parts converts it once.
let cached: { file: string; changed: number; text: string } | null = null

export async function documentText(file: string): Promise<string> {
  const info = await stat(file)
  if (info.size > MAX_DOCUMENT_BYTES) throw new Error('File is larger than 50 MB')
  if (cached?.file === file && cached.changed === info.mtimeMs) return cached.text
  const text = await convert(await readFile(file), extname(file).toLowerCase())
  cached = { file, changed: info.mtimeMs, text }
  return text
}

export const convert = (data: Buffer, type: string): Promise<string> =>
  type === '.pdf' ? pdfText(data) : type === '.docx' ? wordText(data) : spreadsheetText(data)

// Files attached to a message: images stay images, documents become text, since not every model reads PDFs.
const MAX_ATTACHED_CHARS = 200_000
const attachedCache = new Map<string, string>()

async function attachedText(part: { url: string; filename?: string }): Promise<string> {
  const known = attachedCache.get(part.url)
  if (known) return known
  const data = Buffer.from(part.url.slice(part.url.indexOf(',') + 1), 'base64')
  const name = part.filename ?? 'file'
  const type = extname(name).toLowerCase()
  let text = isDocument(name)
    ? await convert(data, type).catch((error) => `[Could not read this file: ${error instanceof Error ? error.message : error}]`)
    : data.toString('utf8')
  if (text.length > MAX_ATTACHED_CHARS) text = text.slice(0, MAX_ATTACHED_CHARS) + `\n[Cut off here: the file has ${text.length} characters.]`
  text = `Attached file ${name}:\n${text}`
  if (attachedCache.size > 20) attachedCache.clear()
  attachedCache.set(part.url, text)
  return text
}

export async function withAttachedText(messages: any[]): Promise<any[]> {
  return Promise.all(
    messages.map(async (message) => {
      if (!message.parts?.some((part: any) => part.type === 'file' && !part.mediaType?.startsWith('image/'))) return message
      const parts = await Promise.all(
        message.parts.map(async (part: any) =>
          part.type === 'file' && !part.mediaType?.startsWith('image/') ? { type: 'text', text: await attachedText(part) } : part
        )
      )
      return { ...message, parts }
    })
  )
}

async function pdfText(data: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const { text: pages } = await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: false })
  if (pages.every((page) => !page.trim()))
    return `[This PDF has ${pages.length} ${pages.length === 1 ? 'page' : 'pages'} but no text layer. It is probably scanned, so its text cannot be read.]`
  return pages
    .map((page, index) => `--- Page ${index + 1} of ${pages.length} ---\n${page.trim() || '[No text on this page. It is probably a scanned image.]'}`)
    .join('\n\n')
}

async function wordText(data: Buffer): Promise<string> {
  const mammoth = (await import('mammoth')).default
  const TurndownService = (await import('turndown')).default
  // Images are left out: they would arrive as long base64 text.
  const { value: html } = await mammoth.convertToHtml({ buffer: data }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) })
  const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' })
  turndown.addRule('image', { filter: 'img', replacement: () => '[image]' })
  // Markdown has no tables without a header row, so tables stay HTML, which keeps rows and columns.
  turndown.keep(['table'])
  return turndown.turndown(html)
}

async function spreadsheetText(data: Buffer): Promise<string> {
  const XLSX = await import('xlsx')
  const book = XLSX.read(data, { type: 'buffer', cellDates: true })
  return book.SheetNames.map((name) => `## Sheet: ${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false }).trim() || '[empty]'}`).join(
    '\n\n'
  )
}
