import { diffLines } from 'diff'
import { mkdir, open, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { tool } from 'ai'
import { z } from 'zod'
import { documentText, isDocument, PAGES_AT_ONCE, pdfPages } from './documents'
import { mayMake } from './files'
import { editCells, editWord, type CellChange, type CellEdit } from './office'
import { makeDocument, type DocumentType } from './output'
import { pageImages } from './pages'
import { runPython, type PythonFile } from './python'
import { find, findFolders, searchText, type Hit } from './search'
import { asContent, IMAGES, openImage, type OpenedImage } from './vision'

const MAX_LINES = 2000
const MAX_CHARS = 60_000
const MAX_PATHS = 500
const MAX_MATCHES = 200
const MAX_FILE_BYTES = 1_000_000

// Where a path really is, with links followed, or its nearest folder that exists.
async function realPlace(target: string): Promise<string> {
  for (let existing = target; ; existing = dirname(existing)) {
    const real = await realpath(existing).catch(() => null)
    if (real || dirname(existing) === existing) return real ?? existing
  }
}

// Resolves a model-supplied path and rejects anything outside the chat folder,
// including via "..", absolute paths and links.
export async function inside(root: string, path: string): Promise<string> {
  const realRoot = await realpath(root)
  const target = resolve(realRoot, path)
  const rel = relative(realRoot, await realPlace(target))
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`"${path}" is outside the folder`)
  return target
}

// The same for a file the agent changes, which is never one of Git's own: those can name programs that Git then runs.
const GIT_FOLDER = /(^|[\\/])(\.git[. ]*|git~\d+)(:[^\\/]*)?([\\/]|$)/i
export async function changeable(root: string, path: string): Promise<string> {
  const file = await inside(root, path)
  // Also through a link in the project that leads there.
  if ([path, file, await realPlace(file)].some((item) => GIT_FOLDER.test(item)))
    throw new Error(`"${path}" belongs to Git, which changes its own files. Use a git command instead.`)
  return file
}

async function readText(file: string): Promise<string> {
  const info = await stat(file)
  if (info.size > MAX_FILE_BYTES) throw new Error('File is larger than 1 MB')
  const text = await readFile(file, 'utf8')
  if (text.includes('\0')) throw new Error('Binary file, cannot read as text')
  return text
}

// The text of a PDF, Word or Excel file, as read shows it. Kept per file version, so searching
// the same documents again is quick.
const documentCache = new Map<string, string>()
async function cachedDocumentText(file: string): Promise<string> {
  const info = await stat(file)
  const key = `${file}|${info.size}|${info.mtimeMs}`
  const known = documentCache.get(key)
  if (known !== undefined) return known
  const text = await documentText(file)
  if (documentCache.size >= 200) documentCache.delete(documentCache.keys().next().value!)
  documentCache.set(key, text)
  return text
}

// Called before a change lands, so the caller can keep what the file was.
// Lines added and removed by a change, for the +N -M on its row. The model sees only the message.
function lineCounts(before: string, after: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const part of diffLines(before.replace(/\r\n/g, '\n'), after.replace(/\r\n/g, '\n'))) {
    if (part.added) added += part.count ?? 0
    if (part.removed) removed += part.count ?? 0
  }
  return { added, removed }
}

export type BeforeChange = (file: string, after: string | Buffer, toolCallId: string) => Promise<void>

const shownHit = ({ path, line, text }: Hit): string => `${path}:${line}:${text.trim().slice(0, 300)}`

const MAX_WORKBOOK_BYTES = 50_000_000
export async function workbookOf(file: string): Promise<Buffer> {
  if (!['.xlsx', '.xlsm'].includes(extname(file).toLowerCase()))
    throw new Error('Only .xlsx and .xlsm files can be edited in place. Tell the user, and offer to make a new .xlsx file.')
  if ((await stat(file)).size > MAX_WORKBOOK_BYTES) throw new Error('File is larger than 50 MB')
  return readFile(file)
}

const MAX_DOCUMENT_CHARS = 200_000
const MAX_PYTHON_INPUT_BYTES = 50_000_000
const MAX_PYTHON_SAVE_BYTES = 50_000_000
const MAX_PYTHON_OUTPUT_CHARS = 20_000

// A path inside Python's working directory, as the model may write it: "out/a.png", "./a.png" or "/data/a.png".
const pythonPath = (path: string): string =>
  path
    .replaceAll('\\', '/')
    .replace(/^(\/data\/|\.\/)/, '')
    .replace(/^\/+/, '')

// The file to read for a path. A file attached to the chat is found by its name, when the folder has none by that name
// or only an older one that the agent made itself.
export async function sourceOf(root: string, path: string, attached?: string, own = false): Promise<string> {
  const file = await inside(root, path)
  const name = pythonPath(path).replace(/^attached\//, '')
  if (!attached || !name || name.includes('/')) return file
  const copy = join(attached, name)
  const [there, sent] = await Promise.all([file, copy].map((item) => stat(item).catch(() => null)))
  return sent?.isFile() && (!there || (own && sent.mtimeMs > there.mtimeMs)) ? copy : file
}

// Office locks a file it has open. Better to know before anything is kept or written.
async function checkFree(file: string): Promise<void> {
  const handle = await open(file, 'r+').catch((error) => {
    if (error.code === 'ENOENT') return null
    if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code))
      throw new Error(`${basename(file)} cannot be changed: it is open in another program, such as Word or Excel, or read-only. Nothing was changed.`)
    throw error
  })
  await handle?.close()
}

// "3", "3-6" or "1, 4" as page numbers.
function pageNumbers(pages: string, count: number): number[] {
  const found = pages.split(',').flatMap((part) => {
    const [, from, to = from] = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/) ?? []
    if (!from || +from < 1 || +to < +from || +from > count)
      throw new Error(`"${pages}" is not a page or range, such as "3" or "3-6". The PDF has ${count} pages.`)
    return Array.from({ length: Math.min(+to, count) - +from + 1 }, (_, index) => +from + index)
  })
  return [...new Set(found)]
}

// Pages of a PDF: their text, or for a page without text an image of it.
async function readPages(file: string, path: string, pages?: string): Promise<{ message: string; images: OpenedImage[] } | null> {
  const data = await readFile(file)
  const texts = await pdfPages(data)
  if (!pages && texts.some(Boolean)) return null
  const asked = pageNumbers(pages ?? `1-${texts.length}`, texts.length)
  const shown: number[] = []
  for (const number of asked) {
    if (shown.filter((item) => !texts[item - 1]).length >= PAGES_AT_ONCE) break
    shown.push(number)
  }
  const scans = shown.filter((number) => !texts[number - 1])
  const lines = shown.map((number) => `--- Page ${number} of ${texts.length} ---\n${texts[number - 1] || `[Image ${scans.indexOf(number) + 1} below]`}`)
  const next = asked[shown.length]
  if (next) lines.push(`[Not shown yet: page ${next} and on. Continue with pages "${next}-${Math.min(next + PAGES_AT_ONCE - 1, asked.at(-1)!)}".]`)
  return { message: `${path}\n${lines.join('\n\n')}`, images: scans.length ? await pageImages(data, scans) : [] }
}

const cellLine = ({ sheet, cell, before, after }: CellChange): string => `${sheet}!${cell}: ${before || '(empty)'} → ${after || '(empty)'}`

// The files in the folder that Python code names in quotes, so they are there also when the model forgets to list them.
async function filesNamedIn(source: (path: string) => Promise<string>, code: string): Promise<string[]> {
  const names = new Set([...code.matchAll(/(['"])([^'"\n]{1,300})\1/g)].map(([, , name]) => pythonPath(name)))
  const found = await Promise.all(
    [...names].map(async (name) => {
      const info = await source(name)
        .then((file) => stat(file))
        .catch(() => null)
      return info?.isFile() && info.size <= MAX_PYTHON_INPUT_BYTES ? [name] : []
    })
  )
  return found.flat()
}

// attached: the folder with copies of files attached to the chat, which are only read.
// own: root is a folder of the chat itself, so changes need no approval, and only some kinds of files can be made.
export function fileTools(root: string, beforeChange: BeforeChange, attached?: string, own = false) {
  const source = (path: string): Promise<string> => sourceOf(root, path, attached, own)
  const target = async (path: string): Promise<string> => {
    if (own) mayMake(path)
    return changeable(root, path)
  }
  const approval = own ? '' : ' The user must approve.'
  // Where the change of a file goes: over the file itself, or for an attached one to a new file.
  const change = async (path: string): Promise<{ from: string; file: string; note: string }> => {
    const from = await source(path)
    const isAttached = !!attached && dirname(from) === attached
    const file = await changeable(root, isAttached ? basename(from) : path)
    return { from, file, note: isAttached ? ` This is a new file, ${basename(from)}. The attached one stays as it was.` : '' }
  }
  return {
    read: tool({
      description:
        'Read a file. Returns numbered lines. Use offset and limit for long files. PDF, Word (.docx) and spreadsheet (.xlsx, .xls, .ods) files come as text: PDF pages are marked, each sheet is CSV under its name, with column letters and row numbers. Images in them are left out. Pages of a PDF without text, such as scans, come as images when you ask for them with pages. A file attached to the chat is read by its name. PNG, JPEG, GIF and WebP files come as an image you can look at.',
      inputSchema: z.object({
        path: z.string(),
        offset: z.number().int().min(1).optional().describe('First line, from 1'),
        limit: z.number().int().min(1).max(MAX_LINES).optional(),
        pages: z.string().optional().describe(`Only for a PDF: pages to look at, such as "3" or "5-8". At most ${PAGES_AT_ONCE} scanned pages at once`)
      }),
      execute: async ({
        path,
        offset = 1,
        limit = MAX_LINES,
        pages
      }: {
        path: string
        offset?: number
        limit?: number
        pages?: string
      }): Promise<string | { message: string; image: OpenedImage } | { message: string; images: OpenedImage[] }> => {
        const file = await source(path)
        if (extname(file).toLowerCase() === '.pdf') {
          const seen = await readPages(file, path, pages)
          if (seen) return seen
        }
        if (IMAGES[extname(file).toLowerCase()]) return { message: `Image ${path}`, image: await openImage(file) }
        const lines = (isDocument(file) ? await cachedDocumentText(file) : await readText(file)).split(/\r?\n/)
        let shown = lines.slice(offset - 1, offset - 1 + limit)
        // Long lines, as in spreadsheets, are capped in characters as well.
        let chars = 0
        const fits = shown.findIndex((line) => (chars += line.length + 1) > MAX_CHARS)
        if (fits > 0) shown = shown.slice(0, fits)
        const end = offset - 1 + shown.length
        const more = end < lines.length ? `\n[${lines.length - end} more lines, use offset ${end + 1}]` : ''
        return shown.map((line, i) => `${offset + i}\t${line}`).join('\n') + more
      },
      toModelOutput: ({ output }) =>
        typeof output === 'string' ? { type: 'text', value: output } : asContent(output.message, 'images' in output ? output.images : output.image)
    }),
    list: tool({
      description: 'List files and folders matching a glob pattern, for example "**/*.md" or "notes/*". Folders end in /. Use ** to look in all folders.',
      inputSchema: z.object({ pattern: z.string() }),
      execute: async ({ pattern }: { pattern: string }, { abortSignal }: { abortSignal?: AbortSignal }) => {
        let paths = [...(await findFolders(root, pattern, abortSignal)), ...(await find(root, pattern, abortSignal))]
        let where = ''
        // A name without a folder is often a file whose place the model does not know.
        if (!paths.length && !/[\\/]/.test(pattern)) {
          paths = await find(root, `**/${pattern}`, abortSignal)
          if (paths.length) where = 'Not directly in the folder, but deeper:\n'
        }
        const more = paths.length > MAX_PATHS ? `\n[${paths.length - MAX_PATHS} more files, use a narrower pattern]` : ''
        return where + paths.slice(0, MAX_PATHS).join('\n') + more || 'No files match'
      }
    }),
    grep: tool({
      description:
        'Search file contents with a regular expression. Also searches inside PDF, Word and Excel files; their line numbers match what read shows. Returns path:line:text.',
      inputSchema: z.object({
        pattern: z.string().describe('JavaScript regular expression'),
        glob: z.string().optional().describe('Files to search, default all'),
        ignoreCase: z.boolean().optional()
      }),
      execute: async (input: { pattern: string; glob?: string; ignoreCase?: boolean }, { abortSignal }: { abortSignal?: AbortSignal }) => {
        const { pattern, glob, ignoreCase } = input
        const regex = new RegExp(pattern, ignoreCase ? 'i' : '')
        const hits = (await searchText(root, { pattern, glob, ignoreCase, most: MAX_MATCHES }, abortSignal)).map(shownHit)
        // ripgrep reads only plain text. Documents are searched in the text that read shows.
        for (const path of hits.length < MAX_MATCHES ? (await find(root, glob ?? '**/*', abortSignal)).filter(isDocument) : []) {
          abortSignal?.throwIfAborted()
          const text = await cachedDocumentText(resolve(root, path)).catch(() => '')
          text.split(/\r?\n/).forEach((line, i) => regex.test(line) && hits.push(shownHit({ path, line: i + 1, text: line })))
          if (hits.length >= MAX_MATCHES) break
        }
        if (hits.length >= MAX_MATCHES) return hits.slice(0, MAX_MATCHES).join('\n') + `\n[stopped at ${MAX_MATCHES} matches]`
        return hits.join('\n') || 'No matches'
      }
    }),
    write: tool({
      description: `Create a text file or overwrite it with new content.${approval}`,
      inputSchema: z.object({ path: z.string(), content: z.string() }),
      execute: async ({ path, content }, { toolCallId }) => {
        if (isDocument(path)) throw new Error('This tool writes plain text. Use write_document for .docx and .pdf, and run_python for a new Excel file.')
        const file = await target(path)
        await beforeChange(file, content, toolCallId)
        await mkdir(dirname(file), { recursive: true })
        // Only for the line counts, so a file the read tool refuses can still be overwritten.
        const before = await readFile(file, 'utf8').catch(() => '')
        await writeFile(file, content, 'utf8')
        return { message: `Wrote ${path}`, ...lineCounts(before, content) }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    edit: tool({
      description:
        'Change one text file or Word file (.docx) by replacing exact strings. A Word file keeps its layout, images, headers and tables: there oldText is plain text within one paragraph or table cell, without markdown marks, and a new line in newText starts a new paragraph. Put all changes to the file in one call. Edits apply in order; each oldText must occur exactly once in the text as it is after the edits before it. If one fails, nothing is changed.' +
        approval,
      inputSchema: z.object({
        path: z.string(),
        edits: z.array(z.object({ oldText: z.string().min(1), newText: z.string() })).min(1)
      }),
      execute: async ({ path, edits }, { toolCallId }) => {
        const { from, file, note } = await change(path)
        const type = extname(from).toLowerCase()
        if (type === '.docx') {
          const after = editWord(await readFile(from), edits)
          await checkFree(file)
          await beforeChange(file, after, toolCallId)
          await writeFile(file, after)
          return { message: `Edited ${path}. Everything else in the document is as it was.${note}` }
        }
        if (isDocument(from))
          throw new Error(
            ['.xlsx', '.xlsm'].includes(type)
              ? 'Use edit_cells for an Excel file.'
              : `A ${type} file cannot be edited in place. Tell the user, and offer to make a new file.`
          )
        const text = await readText(from)
        // The model sees and writes "\n"; keep the file's own line endings.
        const crlf = text.includes('\r\n')
        const fix = (value: string): string => (crlf ? value.replace(/\r?\n/g, '\r\n') : value)
        let after = text
        edits.forEach(({ oldText, newText }, index) => {
          const count = after.split(fix(oldText)).length - 1
          if (count !== 1) throw new Error(`Edit ${index + 1}: oldText occurs ${count} times in ${path}, it must occur exactly once. Nothing was changed.`)
          after = after.replace(fix(oldText), () => fix(newText))
        })
        await beforeChange(file, after, toolCallId)
        await writeFile(file, after, 'utf8')
        return { message: `Edited ${path}.${note}`, ...lineCounts(text, after) }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    edit_cells: tool({
      description:
        'Change cells in an Excel file (.xlsx, .xlsm). Everything else stays: formulas, formatting, charts, images and other sheets. Put all changes to the file in one call. Formulas that use the cells are worked out again. If one change fails, nothing is changed.' +
        approval,
      inputSchema: z.object({
        path: z.string(),
        cells: z
          .array(
            z.object({
              sheet: z.string().optional().describe('Needed when there is more than one sheet'),
              cell: z.string().describe('Such as B4'),
              value: z
                .union([z.string(), z.number(), z.boolean(), z.null()])
                .describe('A number, text, true or false, a formula in English such as "=SUM(B2:B9)", a date as 2026-03-31, or null to empty the cell')
            })
          )
          .min(1)
          .max(1000)
      }),
      execute: async ({ path, cells }: { path: string; cells: CellEdit[] }, { toolCallId }: { toolCallId: string }) => {
        const { from, file, note } = await change(path)
        const { data, changes, notes } = await editCells(await workbookOf(from), cells)
        await checkFree(file)
        await beforeChange(file, data, toolCallId)
        await writeFile(file, data)
        return { message: [`Edited ${path}.${note}`, ...changes.map(cellLine), ...notes].join('\n'), changes, notes }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    write_document: tool({
      description:
        'Create a Word (.docx) or PDF (.pdf) document from markdown: headings, paragraphs, bold and italic, links, lists, tables, quotes and code. A first "# " heading becomes the title. Images are not supported. The file type follows the path. To replace an existing file, set replace; its formatting is lost, so use edit to change one.' +
        approval +
        ' Afterwards, read the file to check it.',
      inputSchema: z.object({
        path: z.string(),
        markdown: z.string().min(1).max(MAX_DOCUMENT_CHARS),
        title: z.string().optional().describe('Document title in the file properties. Defaults to the first heading.'),
        replace: z.boolean().optional()
      }),
      execute: async (
        { path, markdown, title, replace }: { path: string; markdown: string; title?: string; replace?: boolean },
        { toolCallId }: { toolCallId: string }
      ) => {
        const type = extname(path).toLowerCase()
        if (type !== '.docx' && type !== '.pdf') throw new Error('The path must end in .docx or .pdf.')
        const file = await target(path)
        const exists = await stat(file).then(
          () => true,
          () => false
        )
        if (exists && !replace) throw new Error(`${path} already exists. Choose another name, or set replace to overwrite it.`)
        const heading = markdown.match(/^#\s+(.+)$/m)?.[1].trim()
        const made = await makeDocument(type as DocumentType, markdown, title || heading || basename(path, type))
        await beforeChange(file, made.data, toolCallId)
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, made.data)
        return { message: `${exists ? 'Replaced' : 'Created'} ${path}: ${made.note}`, ...made.summary }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    run_python: tool({
      description:
        'Run Python 3 to analyse data, calculate or convert files. numpy, pandas (Excel through openpyxl) and matplotlib are available; nothing can be installed. ' +
        'It runs in a sandbox without network or disk: list in files the folder files the code needs. They are copies, at the same relative paths in the working directory. ' +
        'print() what you want to see. To keep a result in the folder, write it to the working directory and list its path in save; only those are saved' +
        (own ? '' : ", and saving needs the user's approval") +
        '. For a chart, use plt.savefig("chart.png") and save it. Each run starts fresh.',
      inputSchema: z.object({
        code: z.string().min(1).max(100_000),
        files: z.array(z.string()).max(50).optional().describe('Folder files to copy in'),
        save: z.array(z.string()).max(20).optional().describe('Files the code writes that should be saved to the folder'),
        timeout: z.number().int().min(5).max(300).optional().describe('Seconds, default 60')
      }),
      execute: async (
        { code, files = [], save = [], timeout = 60 }: { code: string; files?: string[]; save?: string[]; timeout?: number },
        { toolCallId }: { toolCallId: string }
      ) => {
        const inputs: PythonFile[] = []
        let size = 0
        const listed = files.map(pythonPath)
        for (const path of [...files, ...(await filesNamedIn(source, code)).filter((name) => !listed.includes(name))]) {
          const data = await readFile(await source(path))
          size += data.length
          if (size > MAX_PYTHON_INPUT_BYTES) throw new Error('The files together are larger than 50 MB.')
          inputs.push({ path: pythonPath(path), data })
        }
        // Checked before running, so a bad path fails fast.
        const targets = await Promise.all(save.map(async (path) => ({ name: pythonPath(path), file: await target(pythonPath(path)) })))
        const result = await runPython({ code, files: inputs, timeout })
        let output = result.output
        if (output.length > MAX_PYTHON_OUTPUT_CHARS)
          output = output.slice(0, MAX_PYTHON_OUTPUT_CHARS) + `\n[Output cut off at ${MAX_PYTHON_OUTPUT_CHARS} characters.]`
        const lines = [output.trim() || '(no output)']
        const saved: string[] = []
        if (result.error) {
          lines.push(`Error:\n${result.error.slice(-4000)}`)
          if (result.error.includes('FileNotFoundError'))
            lines.push(
              `Python sees only copies of these folder files: ${inputs.map((file) => file.path).join(', ') || 'none'}. List the ones it needs in files.`
            )
          if (targets.length) lines.push('Nothing was saved, because the code failed.')
        } else {
          const missing: string[] = []
          for (const { name, file } of targets) {
            const made = result.files.find((item) => item.path === name)
            if (!made) missing.push(name)
            else if (made.data.length > MAX_PYTHON_SAVE_BYTES) missing.push(`${name} (larger than 50 MB)`)
            else {
              await beforeChange(file, Buffer.from(made.data), toolCallId)
              await mkdir(dirname(file), { recursive: true })
              await writeFile(file, made.data)
              saved.push(name)
            }
          }
          if (saved.length) lines.push(`Saved: ${saved.join(', ')}`)
          if (missing.length) lines.push(`Not found, so not saved: ${missing.join(', ')}`)
          const unsaved = result.files.map((item) => item.path).filter((path) => !targets.some((target) => target.name === path))
          if (unsaved.length) lines.push(`Also written but not saved: ${unsaved.slice(0, 20).join(', ')}`)
        }
        return { message: lines.join('\n\n'), saved, failed: !!result.error }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    })
  }
}
