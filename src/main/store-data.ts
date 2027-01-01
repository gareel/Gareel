import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, dialog } from 'electron'
import { errorOf } from './error'

// Windows gives a Store app a private copy of AppData and deletes that together with the app. So the version from the
// Store keeps its data in a folder of its own in the user's folder, and brings along what the version from GitHub saved.

// A chat's own copy of a project stays where it is: Git knows it by that place. Caches are made again.
const KEEP = [
  'chats',
  'files',
  'pinned',
  'undo',
  'snapshots',
  'skills',
  'MEMORY.md',
  'settings.json',
  'connectors.json',
  'allowed-commands.json',
  'appearance.json',
  // Of the browser inside Electron: the key that protects saved keys, choices made in the window, and sites' sign-ins.
  'Local State',
  'Local Storage',
  'Partitions'
]

// Copies once, and all or nothing. Fails while the other version is open: what it is still saving would be missed.
export function bringAlong(from: string, to: string): void {
  if (existsSync(to)) return
  // Windows removes this file when that version stops, also after a crash.
  if (existsSync(join(from, 'lockfile'))) throw new Error('The Gareel from the website is still open. Quit it, then start this one again.')
  const part = `${to}-${process.pid}`
  try {
    mkdirSync(part, { recursive: true })
    for (const name of KEEP) {
      if (!existsSync(join(from, name))) continue
      cpSync(join(from, name), join(part, name), {
        recursive: true,
        dereference: true,
        filter: (path) => name !== 'Partitions' || !/cache[^\\/]*$/i.test(path)
      })
    }
    renameSync(part, to)
  } catch (error) {
    rmSync(part, { recursive: true, force: true })
    // A second start can have finished first.
    if (!existsSync(to)) throw error
  }
}

export function useStoreFolder(): void {
  const folder = join(homedir(), '.gareel')
  try {
    bringAlong(app.getPath('userData'), folder)
  } catch (error) {
    // Before the app is ready, Electron can show nothing but this.
    dialog.showErrorBox('Your chats and settings could not be copied', `${errorOf(error)}\n\nTo start without them, make an empty folder ${folder} first.`)
    process.exit()
  }
  app.setPath('userData', folder)
}
