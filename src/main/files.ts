import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { copyFile, readFile, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { app, dialog, shell } from 'electron'
import { chatFile } from './chats'
import { inside } from './tools'
import { IMAGES } from './vision'

// A chat's own files: what the agent makes in Chat, and copies of what the user attached.
// They live in Gareel's data folder, and reach a folder of the user only through Save as.

export function filesDir(chatId: string): string {
  chatFile(chatId) // checks the id
  return join(app.getPath('userData'), 'files', chatId)
}
export const attachedDir = (chatId: string): string => join(filesDir(chatId), 'attached')

// Attached files as real files, so the tools can open them. The last one with a name counts.
export function keepAttached(chatId: string, messages: any[]): void {
  const attached = new Map<string, string>()
  for (const part of messages.flatMap((message) => (message.role === 'user' ? (message.parts ?? []) : [])))
    if (part.type === 'file' && part.filename && part.url?.startsWith('data:'))
      attached.set(basename(part.filename.replaceAll('\\', '/')).replace(/[<>:"|?*]/g, '_'), part.url)
  for (const [name, url] of attached) {
    const file = join(attachedDir(chatId), name)
    const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
    if (existsSync(file) && readFileSync(file).equals(data)) continue
    mkdirSync(attachedDir(chatId), { recursive: true })
    writeFileSync(file, data)
  }
}

// A branch has the same messages, so it needs the same files.
export function copyFiles(fromChatId: string, toChatId: string): void {
  if (existsSync(filesDir(fromChatId))) cpSync(filesDir(fromChatId), filesDir(toChatId), { recursive: true })
}
export async function trashFiles(chatId: string): Promise<void> {
  if (existsSync(filesDir(chatId))) await shell.trashItem(filesDir(chatId))
}

// What Chat can make. Opening one only shows it: no programs, and no pages that run scripts.
const MADE = ['.docx', '.pdf', '.xlsx', '.csv', '.txt', '.md', '.json', ...Object.keys(IMAGES)]
export function mayMake(path: string): void {
  if (!MADE.includes(extname(path).toLowerCase())) throw new Error(`In Chat you can make these kinds of files: ${MADE.join(', ')}.`)
}

async function madeFile(chatId: string, path: string): Promise<string> {
  const file = await inside(filesDir(chatId), path)
  // A changed copy of an attached .xlsm keeps the macros it came with, so Excel asks before it runs them.
  if (![...MADE, '.xlsm'].includes(extname(file).toLowerCase()) || !existsSync(file)) throw new Error(`${basename(path)} is no longer there.`)
  return file
}
export async function fileInfo(chatId: string, path: string): Promise<{ size: number; image?: string }> {
  const file = await madeFile(chatId, path)
  const type = IMAGES[extname(file).toLowerCase()]
  return { size: (await stat(file)).size, ...(type ? { image: `data:${type};base64,${(await readFile(file)).toString('base64')}` } : {}) }
}
export async function openMade(chatId: string, path: string): Promise<void> {
  const problem = await shell.openPath(await madeFile(chatId, path))
  if (problem) throw new Error(problem)
}
export async function saveMade(chatId: string, path: string): Promise<{ saved: boolean }> {
  const file = await madeFile(chatId, path)
  const ext = extname(file).slice(1)
  const { filePath } = await dialog.showSaveDialog({
    defaultPath: join(app.getPath('downloads'), basename(file)),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  })
  if (filePath) await copyFile(file, filePath)
  return { saved: !!filePath }
}
