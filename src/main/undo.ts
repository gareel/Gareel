import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app } from 'electron'
import { chatFile, type Chat } from './chats'
import { isDocument } from './documents'
import { writeSafely } from './save'
import type { BeforeChange } from './tools'

// Undo: before each change, keep what the file was, per chat and tool call (run_python can change several files).
// Undo puts it back, but only while the file still holds what that change wrote,
// so it never throws away a later change.
export function undoDir(chatId: string): string {
  chatFile(chatId) // checks the id
  return join(app.getPath('userData'), 'undo', chatId)
}
const hash = (text: string | Buffer): string => createHash('sha256').update(text).digest('hex')
type Copy = { file: string; before: string | null; afterHash: string }
// One copy per file a tool call changed. Copies from before run_python are a single object.
const readCopies = (path: string): Copy[] => [JSON.parse(readFileSync(path, 'utf8'))].flat()
const copyFile = (chatId: string, toolCallId: string): string => join(undoDir(chatId), `${toolCallId.replace(/[^\w-]/g, '_')}.json`)

// Tool calls that change a file, each with a kept copy for Undo.
const changeTypes = ['tool-write', 'tool-edit', 'tool-write_document', 'tool-run_python']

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
  }

export function undo(chatId: string, toolCallId: string): void {
  const copyPath = copyFile(chatId, toolCallId)
  if (!existsSync(copyPath)) throw new Error('There is no copy of this change to undo.')
  const copies = readCopies(copyPath)
  // All files must still be as this change left them, or none is put back.
  for (const copy of copies) {
    const now = existsSync(copy.file) ? readFileSync(copy.file) : null
    if (!now || hash(now) !== copy.afterHash) throw new Error(`${basename(copy.file)} has changed since. Undo the later changes first.`)
  }
  for (const copy of copies) {
    if (copy.before === null) unlinkSync(copy.file)
    else writeFileSync(copy.file, Buffer.from(copy.before, 'base64'))
  }
  unlinkSync(copyPath)
}

// For the Changes tab: each file this chat changed, as it was before its first change and as it is now.
// Built from the kept copies, so an undone change drops out. Steps are the tool calls that changed the file, latest first.
type FileChange = { file: string; before: string | null; now: string | null; binary: boolean; steps: { toolCallId: string; files: string[] }[] }
const MAX_DIFF = 500_000

export function chatChanges(chatId: string): FileChange[] {
  const dir = undoDir(chatId)
  if (!existsSync(dir)) return []
  const calls = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ toolCallId: name.slice(0, -5), copies: readCopies(join(dir, name)), at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => a.at - b.at)
  const files = [...new Set(calls.flatMap((step) => step.copies.map((copy) => copy.file)))]
  const asText = (data: Buffer | null): string | null | undefined =>
    data === null ? null : data.length > MAX_DIFF || data.subarray(0, 8000).includes(0) ? undefined : data.toString('utf8')
  return files.flatMap((file) => {
    const touching = calls.filter((step) => step.copies.some((copy) => copy.file === file))
    const first = touching[0].copies.find((copy) => copy.file === file)!
    const beforeData = first.before === null ? null : Buffer.from(first.before, 'base64')
    const nowData = existsSync(file) ? readFileSync(file) : null
    if (beforeData === null && nowData === null) return []
    if (beforeData && nowData && beforeData.equals(nowData)) return []
    const before = asText(beforeData)
    const now = asText(nowData)
    const binary = isDocument(file) || before === undefined || now === undefined
    return [
      {
        file,
        before: binary ? null : (before ?? null),
        now: binary ? null : (now ?? null),
        binary,
        steps: touching.reverse().map((step) => ({ toolCallId: step.toolCallId, files: step.copies.map((copy) => copy.file) }))
      }
    ]
  })
}
