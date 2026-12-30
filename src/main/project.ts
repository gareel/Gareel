import { watch, type FSWatcher } from 'node:fs'
import { cp, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { shell } from 'electron'
import { documentText, isDocument } from './documents'
import { gitFiles } from './git'
import { find } from './search'
import { noteWrite } from './snapshots'
import { inside } from './tools'
import { IMAGES } from './vision'

// The Work folder as the project panel shows it: one folder level at a time, opened as the user unfolds it.
// Paths are relative to the Work folder and must stay inside it.

export type Entry = { name: string; path: string; dir: boolean }

// Version control internals: never useful to browse, and large.
const HIDDEN = new Set(['.git'])

export async function listFolder(folder: string, path: string): Promise<Entry[]> {
  const dir = await inside(folder, path || '.')
  const entries = await readdir(dir, { withFileTypes: true })
  return entries
    .filter((entry) => !HIDDEN.has(entry.name))
    .map((entry) => ({ name: entry.name, path: relative(folder, join(dir, entry.name)).replaceAll('\\', '/'), dir: entry.isDirectory() }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

// The project's files for @ in the input box: what Git knows, so nothing built or downloaded; without Git, all of them.
export async function projectFiles(folder: string): Promise<string[]> {
  const known = await gitFiles(folder).catch(() => [])
  return (known.length ? known : await find(folder, '**/*')).slice(0, 20_000)
}

// The open Work folder is watched, and each change counts up a number. The panel asks for the number
// every second and reloads its tree when it moved, so files the agent or the user makes show up by themselves.
let watched: { folder: string; watcher: FSWatcher; version: number } | null = null

export function folderVersion(folder: string): number {
  if (watched?.folder !== folder) {
    watched?.watcher.close()
    watched = null
    try {
      const entry = { folder, version: 0, watcher: null as unknown as FSWatcher }
      entry.watcher = watch(folder, { recursive: true }, (_event, name) => {
        if (!name || !/^\.git([\\/]|$)/.test(String(name))) entry.version++
      })
      // A folder that is removed or renamed: the next question starts a new watcher, or reports -1.
      entry.watcher.on('error', () => {
        entry.watcher.close()
        if (watched === entry) watched = null
      })
      watched = entry
    } catch {
      return -1
    }
  }
  return watched.version
}

// A new empty file or folder. The name may hold folders, such as src/notes.md; missing ones are made.
export async function createEntry(folder: string, path: string, dir: boolean): Promise<void> {
  const name = path
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
  if (!name) throw new Error('Type a name.')
  if (/[<>:"|?*]/.test(name) || name.split('/').some((part) => part === '' || part === '.' || part === '..'))
    throw new Error('A name cannot hold < > : " | ? * or empty parts.')
  const target = await inside(folder, name)
  if (await stat(target).catch(() => null)) throw new Error(`${name} already exists.`)
  if (dir) await mkdir(target, { recursive: true })
  else {
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, '', { flag: 'wx' })
  }
}

// To the Recycle Bin, so it can be restored. The Work folder itself cannot go.
export async function trashEntry(folder: string, path: string): Promise<void> {
  const target = await inside(folder, path)
  if (relative(folder, target) === '') throw new Error('The project folder itself cannot be deleted here.')
  await shell.trashItem(target)
}

// Cut or copied in the panel, then pasted into a folder of the project ('' is the project folder).
// A name that is taken gets " copy" added, as in Explorer and editors.
export async function pasteEntry(folder: string, from: string, into: string, cut: boolean): Promise<void> {
  const source = await inside(folder, from)
  const dir = await inside(folder, into || '.')
  if (!(await stat(dir)).isDirectory()) throw new Error('Paste into a folder.')
  if (dir === source || dir.startsWith(source + sep)) throw new Error('A folder cannot go inside itself.')
  if (cut && dirname(source) === dir) return
  const ext = extname(source)
  const stem = basename(source, ext)
  let target = join(dir, basename(source))
  for (let n = 1; await stat(target).catch(() => null); n++) target = join(dir, `${stem} copy${n > 1 ? ` ${n}` : ''}${ext}`)
  if (cut) await rename(source, target)
  else await cp(source, target, { recursive: true, errorOnExist: true, force: false })
}

// A file for the chat's input box, as the attach button would give it. Text of any kind is sent as text.
const MAX_CHAT_FILE = 20_000_000

export async function fileForChat(folder: string, path: string): Promise<{ name: string; type: string; data: string }> {
  const file = await inside(folder, path)
  if ((await stat(file)).size > MAX_CHAT_FILE) throw new Error('Files can be up to 20 MB.')
  const data = await readFile(file)
  const ext = extname(file).toLowerCase()
  const type =
    IMAGES[ext] ?? (ext === '.pdf' ? 'application/pdf' : isDocument(file) ? 'application/octet-stream' : data.subarray(0, 8000).includes(0) ? '' : 'text/plain')
  if (!type) throw new Error('This kind of file cannot be added to a chat.')
  return { name: basename(file), type, data: data.toString('base64') }
}

// The files Gareel itself edits in the panel: the folder's instructions and its skills.
const EDITABLE = /^(AGENTS\.md|CLAUDE\.md|\.agents\/skills\/[a-z0-9]+(-[a-z0-9]+)*\/SKILL\.md)$/

function editable(path: string): string {
  if (!EDITABLE.test(path)) throw new Error('Gareel edits only AGENTS.md and skills here.')
  return path
}

export async function writeProjectFile(folder: string, path: string, text: string): Promise<void> {
  const file = await inside(folder, editable(path))
  await mkdir(dirname(file), { recursive: true })
  noteWrite(file, text)
  await writeFile(file, text, 'utf8')
}

// Whether the folder has its own instructions and skills yet, for the placeholders in the panel.
export async function projectState(folder: string): Promise<{ instructions: string | null; skills: boolean }> {
  const exists = async (path: string): Promise<boolean> => !!(await stat(join(folder, path)).catch(() => null))
  const instructions = (await exists('AGENTS.md')) ? 'AGENTS.md' : (await exists('CLAUDE.md')) ? 'CLAUDE.md' : null
  return { instructions, skills: await exists('.agents/skills') }
}

// A file for the File tab of the control pane: text to edit, an image to show, or the text of a PDF, Word or spreadsheet file to read.
export type OpenedFile =
  { kind: 'text'; text: string } | { kind: 'image'; type: string; data: string } | { kind: 'document'; text: string } | { kind: 'other'; reason: string }
const MAX_EDIT = 2_000_000

export async function readForPane(folder: string, path: string): Promise<OpenedFile> {
  const file = await inside(folder, path)
  const info = await stat(file)
  if (info.isDirectory()) return { kind: 'other', reason: 'This is a folder.' }
  const ext = extname(file).toLowerCase()
  if (IMAGES[ext]) {
    if (info.size > MAX_CHAT_FILE) return { kind: 'other', reason: 'Images larger than 20 MB do not show here.' }
    return { kind: 'image', type: IMAGES[ext], data: (await readFile(file)).toString('base64') }
  }
  if (isDocument(file)) return { kind: 'document', text: await documentText(file) }
  if (info.size > MAX_EDIT) return { kind: 'other', reason: 'Files larger than 2 MB do not open here.' }
  const data = await readFile(file)
  if (data.subarray(0, 8000).includes(0)) return { kind: 'other', reason: 'This file is not text.' }
  return { kind: 'text', text: data.toString('utf8') }
}

// Saved from the File tab: the user's own edit, so it needs no approval. Only existing files inside the folder.
export async function saveFromPane(folder: string, path: string, text: string): Promise<void> {
  const file = await inside(folder, path)
  if (!(await stat(file)).isFile()) throw new Error('This file no longer exists.')
  noteWrite(file, text)
  await writeFile(file, text, 'utf8')
}
