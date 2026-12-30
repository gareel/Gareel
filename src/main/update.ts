import { app, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

// New versions come from the project's GitHub releases. One is downloaded in the background, and installed when
// the user chooses to restart or quits Gareel. Gareel never restarts by itself.

export type Update = {
  current: string
  // off: run from the source code, which has no installer to update with. store: the Microsoft Store does it.
  state: 'off' | 'store' | 'latest' | 'checking' | 'downloading' | 'ready' | 'failed'
  next?: string
}

const FIRST_CHECK = 10_000
const CHECK_EVERY = 4 * 60 * 60 * 1000

let window: BrowserWindow | null = null
let restarting = false
const update: Update = { current: app.getVersion(), state: process.windowsStore ? 'store' : app.isPackaged ? 'latest' : 'off' }

export const updateState = (): Update => update

export async function checkForUpdate(): Promise<void> {
  if (update.state !== 'latest' && update.state !== 'failed') return
  update.state = 'checking'
  try {
    const found = await autoUpdater.checkForUpdates()
    if (!found?.isUpdateAvailable) return void (update.state = 'latest')
    update.next = found.updateInfo.version
    update.state = 'downloading'
    await found.downloadPromise
    update.state = 'ready'
  } catch (error) {
    // Offline, most often. The next check tries again.
    console.error('Update:', error instanceof Error ? error.message.split('\n')[0] : error)
    update.state = 'failed'
  }
}

export function attachUpdates(main: BrowserWindow): void {
  window = main
  if (update.state === 'off' || update.state === 'store') return
  autoUpdater.logger = null
  // Without a listener an error would stop Gareel; checkForUpdate already handles it.
  autoUpdater.on('error', () => {})
  setTimeout(() => void checkForUpdate(), FIRST_CHECK)
  setInterval(() => void checkForUpdate(), CHECK_EVERY)
}

// Closes the window as the user would, so chats that are still working are asked about and saved first.
export function restartToUpdate(): void {
  if (update.state !== 'ready') throw new Error('There is no update to install yet.')
  restarting = true
  window?.close()
}
export const isRestarting = (): boolean => restarting
export const keepRunning = (): void => void (restarting = false)

// After the window closed. A plain quit installs a downloaded update too, without opening Gareel again.
export function quit(): void {
  if (restarting) autoUpdater.quitAndInstall()
  app.quit()
}
