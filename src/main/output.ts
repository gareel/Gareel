import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, session } from 'electron'
import type { Root } from 'mdast'

// Documents the agent writes: it gives markdown, these turn it into a Word file or a PDF.
// One markdown parser serves both, so the same text looks alike in either.
// Nothing here reaches the network: Word gets no image or HTML plugins, and the PDF is laid out
// in a window that runs no scripts and is refused every request.

export type DocumentType = '.docx' | '.pdf'
export type Summary = { headings: number; tables: number; words: number; images: number; pages?: number }

async function parse(markdown: string): Promise<Root> {
  const { unified } = await import('unified')
  const remarkParse = (await import('remark-parse')).default
  const remarkGfm = (await import('remark-gfm')).default
  const processor = unified().use(remarkParse).use(remarkGfm)
  return processor.runSync(processor.parse(markdown)) as Root
}

// What the document holds, so the model and the user hear what was made.
function summarise(tree: Root): Summary {
  const summary: Summary = { headings: 0, tables: 0, words: 0, images: 0 }
  const walk = (node: any): void => {
    if (node.type === 'heading') summary.headings++
    if (node.type === 'table') summary.tables++
    if (node.type === 'image' || node.type === 'imageReference') summary.images++
    if (node.type === 'text' || node.type === 'inlineCode') summary.words += String(node.value).split(/\s+/).filter(Boolean).length
    node.children?.forEach(walk)
  }
  walk(tree)
  return summary
}

// The converter marks code with these style ids but leaves defining them to the caller.
const monospace = { font: 'Consolas', size: 19 }
const wordStyles = {
  default: { document: { run: { font: 'Calibri', size: 22 } } },
  paragraphStyles: [
    {
      id: 'blockCode',
      name: 'Code Block',
      basedOn: 'Normal',
      run: monospace,
      paragraph: { shading: { type: 'clear', color: 'auto', fill: 'F3F3F3' }, spacing: { after: 120 } }
    }
  ],
  characterStyles: [{ id: 'code', name: 'Inline Code', run: { ...monospace, shading: { type: 'clear', color: 'auto', fill: 'F3F3F3' } } }]
} as const

async function wordFile(tree: Root, title: string): Promise<Buffer> {
  const { toDocx } = await import('@m2d/core')
  const { listPlugin } = await import('@m2d/list')
  const { tablePlugin } = await import('@m2d/table')
  const data = await toDocx(tree, {
    plugins: [listPlugin(), tablePlugin()],
    docxProps: { title, creator: 'Gareel', styles: wordStyles },
    outputType: 'nodebuffer'
  })
  return Buffer.from(data as Uint8Array)
}

const css = `
@page { margin: 22mm 20mm; }
body { font-family: "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1a1a1a; }
h1 { font-size: 22pt; line-height: 1.2; margin: 0 0 12pt; }
h2 { font-size: 15pt; margin: 18pt 0 6pt; }
h3 { font-size: 12.5pt; margin: 14pt 0 4pt; }
h4, h5, h6 { font-size: 11pt; margin: 12pt 0 4pt; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
p, ul, ol, table, pre, blockquote { margin: 0 0 8pt; }
table { border-collapse: collapse; width: 100%; font-size: 9.5pt; }
th, td { border: 1px solid #c8c8c8; padding: 4pt 6pt; text-align: left; vertical-align: top; }
th { background: #f0f0f0; }
tr { break-inside: avoid; }
code { font-family: Consolas, "Cascadia Mono", Menlo, monospace; font-size: 9pt; background: #f3f3f3; padding: 0 2pt; }
pre { background: #f3f3f3; padding: 6pt 8pt; white-space: pre-wrap; }
pre code { background: none; padding: 0; }
blockquote { border-left: 3pt solid #d0d0d0; padding-left: 8pt; color: #444; }
a { color: #1a56b0; }
hr { border: none; border-top: 1px solid #d0d0d0; margin: 12pt 0; }
`

async function html(tree: Root, title: string): Promise<string> {
  const { unified } = await import('unified')
  const remarkRehype = (await import('remark-rehype')).default
  const rehypeSanitize = (await import('rehype-sanitize')).default
  const { defaultSchema } = await import('rehype-sanitize')
  const rehypeStringify = (await import('rehype-stringify')).default
  // Raw HTML in the markdown is dropped by remark-rehype; sanitising also removes images,
  // which would otherwise point the page at outside addresses.
  const schema = { ...defaultSchema, tagNames: (defaultSchema.tagNames ?? []).filter((tag) => tag !== 'img') }
  const processor = unified().use(remarkRehype).use(rehypeSanitize, schema).use(rehypeStringify)
  const body = String(processor.stringify(await processor.run(tree as any)))
  const escaped = title.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escaped}</title><style>${css}</style></head><body>${body}</body></html>`
}

// Letter for the US and Canada, A4 elsewhere.
const pageSize = (): 'Letter' | 'A4' => (/^en-(US|CA)$|^es-US$|^fr-CA$/.test(app.getLocale()) ? 'Letter' : 'A4')

// The page is a temporary file, since a long document does not fit in an address.
// The window may load that one file and nothing else.
async function pdfFile(tree: Root, title: string): Promise<Buffer> {
  const page = join(tmpdir(), `gareel-${randomUUID()}.html`)
  const allowed = pathToFileURL(page).href
  await writeFile(page, await html(tree, title), 'utf8')
  const pdfSession = session.fromPartition('gareel-pdf')
  pdfSession.webRequest.onBeforeRequest((details, done) => done({ cancel: details.url !== allowed }))
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: pdfSession, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true }
  })
  try {
    await window.loadURL(allowed)
    return await window.webContents.printToPDF({ pageSize: pageSize(), printBackground: true, generateTaggedPDF: true, generateDocumentOutline: true })
  } finally {
    window.destroy()
    await rm(page, { force: true })
  }
}

async function pageCount(data: Buffer): Promise<number> {
  const { getDocumentProxy } = await import('unpdf')
  return (await getDocumentProxy(new Uint8Array(data))).numPages
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

export async function makeDocument(type: DocumentType, markdown: string, title: string): Promise<{ data: Buffer; summary: Summary; note: string }> {
  const tree = await parse(markdown)
  const summary = summarise(tree)
  const data = type === '.docx' ? await wordFile(tree, title) : await pdfFile(tree, title)
  if (type === '.pdf') summary.pages = await pageCount(data)
  const parts = [
    summary.pages ? plural(summary.pages, 'page') : '',
    plural(summary.words, 'word'),
    plural(summary.headings, 'heading'),
    summary.tables ? plural(summary.tables, 'table') : ''
  ]
  const note = [parts.filter(Boolean).join(', '), summary.images ? `${plural(summary.images, 'image')} left out: images are not supported yet.` : '']
    .filter(Boolean)
    .join('. ')
  return { data, summary, note }
}
