import { diffLines } from 'diff'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve } from 'node:path'
import { tool } from 'ai'
import { z } from 'zod'
import { documentText, isDocument } from './documents'
import { makeDocument, type DocumentType } from './output'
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

// The files in the folder that Python code names in quotes, so they are there also when the model forgets to list them.
async function filesNamedIn(root: string, code: string): Promise<string[]> {
  const names = new Set([...code.matchAll(/(['"])([^'"\n]{1,300})\1/g)].map(([, , name]) => pythonPath(name)))
  const found = await Promise.all(
    [...names].map(async (name) => {
      const info = await inside(root, name)
        .then((file) => stat(file))
        .catch(() => null)
      return info?.isFile() && info.size <= MAX_PYTHON_INPUT_BYTES ? [name] : []
    })
  )
  return found.flat()
}

export function fileTools(root: string, beforeChange: BeforeChange) {
  return {
    read: tool({
      description:
        'Read a file. Returns numbered lines. Use offset and limit for long files. PDF, Word (.docx) and spreadsheet (.xlsx, .xls, .ods) files come as text: PDF pages are marked, each sheet is CSV under its name. Images in them are left out. PNG, JPEG, GIF and WebP files come as an image you can look at.',
      inputSchema: z.object({
        path: z.string(),
        offset: z.number().int().min(1).optional().describe('First line, from 1'),
        limit: z.number().int().min(1).max(MAX_LINES).optional()
      }),
      execute: async ({
        path,
        offset = 1,
        limit = MAX_LINES
      }: {
        path: string
        offset?: number
        limit?: number
      }): Promise<string | { message: string; image: OpenedImage }> => {
        const file = await inside(root, path)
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
      toModelOutput: ({ output }) => (typeof output === 'string' ? { type: 'text', value: output } : asContent(output.message, output.image))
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
      description: 'Create a file or overwrite it with new content. The user must approve.',
      inputSchema: z.object({ path: z.string(), content: z.string() }),
      execute: async ({ path, content }, { toolCallId }) => {
        const file = await changeable(root, path)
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
        'Change one file by replacing exact strings. Put all changes to the file in one call. Edits apply in order; each oldText must occur exactly once in the text as it is after the edits before it. If one fails, nothing is changed. The user must approve.',
      inputSchema: z.object({
        path: z.string(),
        edits: z.array(z.object({ oldText: z.string().min(1), newText: z.string() })).min(1)
      }),
      execute: async ({ path, edits }, { toolCallId }) => {
        const file = await changeable(root, path)
        const text = await readText(file)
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
        return { message: `Edited ${path}`, ...lineCounts(text, after) }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    write_document: tool({
      description:
        'Create a Word (.docx) or PDF (.pdf) document from markdown: headings, paragraphs, bold and italic, links, lists, tables, quotes and code. A first "# " heading becomes the title. Images are not supported. The file type follows the path. To replace an existing file, set replace; its formatting is lost. The user must approve. Afterwards, read the file to check it.',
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
        const file = await changeable(root, path)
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
        'print() what you want to see. To keep a result in the folder, write it to the working directory and list its path in save; only those are saved, ' +
        'and saving needs the user\'s approval. For a chart, use plt.savefig("chart.png") and save it. Each run starts fresh.',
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
        for (const path of [...files, ...(await filesNamedIn(root, code)).filter((name) => !listed.includes(name))]) {
          const data = await readFile(await inside(root, path))
          size += data.length
          if (size > MAX_PYTHON_INPUT_BYTES) throw new Error('The files together are larger than 50 MB.')
          inputs.push({ path: pythonPath(path), data })
        }
        // Checked before running, so a bad path fails fast.
        const targets = await Promise.all(save.map(async (path) => ({ name: pythonPath(path), file: await changeable(root, pythonPath(path)) })))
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
