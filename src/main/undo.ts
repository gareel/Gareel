import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { app } from 'electron'
import { chatFile, type Chat } from './chats'
import { convert, isDocument } from './documents'
import { writeSafely } from './save'
import { hash, noteWrite, watchFolder } from './snapshots'
import type { BeforeChange } from './tools'

// Undo: before each change, keep what the file was, per chat and tool call (run_python and a command can change several files).
// Undo puts it back, but only while the file still holds what that change wrote,
// so it never throws away a later change.
export function undoDir(chatId: string): string {
  chatFile(chatId) // checks the id
  return join(app.getPath('userData'), 'undo', chatId)
}
// before and afterHash are null when the file did not exist.
type Copy = { file: string; before: string | null; afterHash: string | null }
// One copy per file a tool call changed. Copies from before run_python are a single object.
const readCopies = (path: string): Copy[] => [JSON.parse(readFileSync(path, 'utf8'))].flat()
const copyFile = (chatId: string, toolCallId: string): string => join(undoDir(chatId), `${toolCallId.replace(/[^\w-]/g, '_')}.json`)

// Tool calls that change a file, each with a kept copy for Undo.
const changeTypes = ['tool-write', 'tool-edit', 'tool-edit_cells', 'tool-write_document', 'tool-run_python', 'tool-run_command']

// Changes that cannot be undone: made before copies were kept, or already undone.
export function noCopy(chat: Chat): string[] {
  return chat.messages
    .flatMap((message) => message.parts ?? [])
    .filter((part) => changeTypes.includes(part.type) && !existsSync(copyFile(chat.id, part.toolCallId)))
    .map((part) => part.toolCallId)
}

export const keepCopy =
  (chatId: string): BeforeChange =>
  async (file, after, toolCallId) => {
    const copy: Copy = { file, before: existsSync(file) ? readFileSync(file).toString('base64') : null, afterHash: hash(after) }
    mkdirSync(undoDir(chatId), { recursive: true })
    const path = copyFile(chatId, toolCallId)
    const earlier = existsSync(path) ? readCopies(path).filter((item) => item.file !== file) : []
    writeSafely(path, JSON.stringify([...earlier, copy]))
    noteWrite(file, after)
  }

// For a command: looks at the folder before it runs, and keeps what it changed once it is done.
// changed: those files, by their path in the folder. notKept: what Undo does not cover, and why.
export type KeepChanges = (folder: string, toolCallId: string) => Promise<() => Promise<{ changed: string[]; notKept?: string }>>
export const keepChanges =
  (chatId: string): KeepChanges =>
  async (folder, toolCallId) => {
    const compare = await watchFolder(folder)
    return async () => {
      const { files, problem } = await compare()
      const copies: Copy[] = files.map(({ file, before, afterHash }) => ({ file, before: before && before.toString('base64'), afterHash }))
      if (copies.length) {
        mkdirSync(undoDir(chatId), { recursive: true })
        writeSafely(copyFile(chatId, toolCallId), JSON.stringify(copies))
      }
      return { changed: files.map((item) => item.path), ...(problem ? { notKept: problem } : {}) }
    }
  }

// A command can put a link where a folder was. Undo does not follow it, since it can lead out of the project.
function throughLink(file: string): boolean {
  let at = dirname(file)
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at)
  return realpathSync.native(at).toLowerCase() !== at.toLowerCase()
}

// Undoes these tool calls, the latest first: all of them, or none when a file is no longer as they left it.
export function undo(chatId: string, toolCallIds: string[]): void {
  const paths = toolCallIds.map((id) => copyFile(chatId, id))
  if (!paths.every((path) => existsSync(path))) throw new Error('There is no copy of this change to undo.')
  // Each file as it will be, step by step.
  const next = new Map<string, Buffer | null>()
  for (const copy of paths.flatMap(readCopies)) {
    const known = next.get(copy.file)
    const now = known !== undefined ? known : existsSync(copy.file) ? readFileSync(copy.file) : null
    const before = copy.before === null ? null : Buffer.from(copy.before, 'base64')
    const nowHash = now && hash(now)
    // Already as it was before is fine too: two commands at once can both have seen the same change.
    if (nowHash !== copy.afterHash && nowHash !== (before && hash(before)))
      throw new Error(`${basename(copy.file)} has changed since. Undo the later changes first.`)
    next.set(copy.file, before)
  }
  for (const [file, before] of next) {
    if (throughLink(file)) throw new Error(`${basename(file)} is now behind a link to another folder, so it was not put back.`)
    if (before === null) rmSync(file, { force: true })
    else {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, before)
    }
    noteWrite(file, before ?? '')
  }
  for (const path of paths) unlinkSync(path)
}

// For the Changes tab: each file this chat changed, as it was before its first change and as it is now.
// Built from the kept copies, so an undone change drops out. Steps are the tool calls that changed the file, latest first.
// binary: no lines to show, since it is large or not text. Word, Excel and PDF files show as the text the agent reads.
type FileChange = {
  file: string
  status: 'new' | 'deleted' | 'changed'
  before: string | null
  now: string | null
  binary: boolean
  steps: { toolCallId: string; files: string[] }[]
}
const MAX_DIFF = 500_000

// The Changes tab asks again every moment, so the text of a document is worked out once.
const documentTexts = new Map<string, string | undefined>()
async function textOfDocument(file: string, data: Buffer): Promise<string | undefined> {
  const key = hash(data)
  if (!documentTexts.has(key)) {
    const text = await convert(data, extname(file).toLowerCase()).catch(() => undefined)
    if (documentTexts.size >= 50) documentTexts.delete(documentTexts.keys().next().value!)
    documentTexts.set(key, text && text.length <= MAX_DIFF ? text : undefined)
  }
  return documentTexts.get(key)
}

export async function chatChanges(chatId: string): Promise<FileChange[]> {
  const dir = undoDir(chatId)
  if (!existsSync(dir)) return []
  const calls = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ toolCallId: name.slice(0, -5), copies: readCopies(join(dir, name)), at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => a.at - b.at)
  const files = [...new Set(calls.flatMap((step) => step.copies.map((copy) => copy.file)))]
  const asText = async (file: string, data: Buffer | null): Promise<string | null | undefined> =>
    data === null
      ? null
      : isDocument(file)
        ? textOfDocument(file, data)
        : data.length > MAX_DIFF || data.subarray(0, 8000).includes(0)
          ? undefined
          : data.toString('utf8')
  const changes = files.map(async (file): Promise<FileChange[]> => {
    const touching = calls.filter((step) => step.copies.some((copy) => copy.file === file))
    const first = touching[0].copies.find((copy) => copy.file === file)!
    const beforeData = first.before === null ? null : Buffer.from(first.before, 'base64')
    const nowData = existsSync(file) ? readFileSync(file) : null
    if (beforeData === null && nowData === null) return []
    if (beforeData && nowData && beforeData.equals(nowData)) return []
    const before = await asText(file, beforeData)
    const now = await asText(file, nowData)
    const binary = before === undefined || now === undefined
    return [
      {
        file,
        status: beforeData === null ? 'new' : nowData === null ? 'deleted' : 'changed',
        before: binary ? null : (before ?? null),
        now: binary ? null : (now ?? null),
        binary,
        steps: touching.reverse().map((step) => ({ toolCallId: step.toolCallId, files: step.copies.map((copy) => copy.file) }))
      }
    ]
  })
  return (await Promise.all(changes)).flat()
}
