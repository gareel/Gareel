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

// The text of each page; '' for one without, such as a scan.
export async function pdfPages(data: Buffer): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: false })
  return text.map((page) => page.trim())
}

// Pages that go to the model as images in one go, so a long scan does not fill its context window.
export const PAGES_AT_ONCE = 4

async function pdfText(data: Buffer): Promise<string> {
  const pages = await pdfPages(data)
  if (!pages.some(Boolean))
    return `[This PDF has ${pages.length} ${pages.length === 1 ? 'page' : 'pages'} without text, so it is probably scanned. Look at the pages as images: use read with pages, such as "1${pages.length > 1 ? `-${Math.min(PAGES_AT_ONCE, pages.length)}` : ''}". If you cannot see images, tell the user to choose a model that can, in the menu below the message box.]`
  return pages
    .map(
      (page, index) =>
        `--- Page ${index + 1} of ${pages.length} ---\n${page || `[No text on this page, so it is probably scanned. To look at it, use read with pages "${index + 1}".]`}`
    )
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
  const { edgeText } = await import('./office')
  const edges = edgeText(data)
  return turndown.turndown(html) + (edges.length ? `\n\n--- Headers and footers ---\n${edges.join('\n')}` : '')
}

async function spreadsheetText(data: Buffer): Promise<string> {
  const XLSX = await import('xlsx')
  const book = XLSX.read(data, { type: 'buffer', cellDates: true, sheetStubs: true })
  return book.SheetNames.map((name) => `## Sheet: ${name}\n${sheetText(XLSX, book.Sheets[name]) || '[empty]'}`).join('\n\n')
}

// CSV with the column letters above it and the row numbers before it, so a cell can be named. The formulas follow.
const MOST_FORMULAS = 200
function sheetText(XLSX: typeof import('xlsx'), sheet: import('xlsx').WorkSheet): string {
  const rows = XLSX.utils.sheet_to_json<Record<string, string> & { __rowNum__: number }>(sheet, { header: 'A', raw: false, blankrows: false })
  if (!rows.length) return ''
  const last = Math.max(...rows.map((row) => Math.max(...Object.keys(row).map(XLSX.utils.decode_col))))
  const columns = Array.from({ length: last + 1 }, (_, index) => XLSX.utils.encode_col(index))
  const quoted = (value = ''): string => (/[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)
  const lines = [['', ...columns], ...rows.map((row) => [String(row.__rowNum__ + 1), ...columns.map((column) => quoted(row[column]))])]
  const formulas = Object.entries(sheet).flatMap(([cell, item]) =>
    cell[0] !== '!' && item.f ? [`${cell} =${item.f}${item.t === 'z' ? ' (no result until Excel opens the file)' : ''}`] : []
  )
  const shown = formulas.slice(0, MOST_FORMULAS).join('; ') + (formulas.length > MOST_FORMULAS ? `; and ${formulas.length - MOST_FORMULAS} more` : '')
  return lines.map((line) => line.join(',')).join('\n') + (shown ? `\nFormulas: ${shown}` : '')
}
