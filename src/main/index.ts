import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron'
import icon from '../../resources/icon.ico?asset'
import { loadAppearance } from './appearance'
import { attachBrowser } from './browser'
import { stopAllProcesses } from './commands'
import { stopAllLocal } from './connectors'
import { stopAllConsoles } from './console'
import { attachNotifications } from './notify'
import { runningCount, stopAllRuns } from './runs'
import { startServer } from './server'
import { cleanSnapshots } from './snapshots'
import { useStoreFolder } from './store-data'
import { attachUpdates, isRestarting, keepRunning, quit } from './update'
import { finishRemoving } from './worktrees'

// Before anything reads or saves data.
if (process.windowsStore) useStoreFolder()

// One copy per data folder. Two copies at once can disagree on the key that protects
// saved API keys, which leaves a saved key unreadable. A second start shows the first window.
const first = app.requestSingleInstanceLock()
if (!first) app.quit()

app.whenReady().then(async () => {
  if (!first) return
  // The Store package has an id of its own.
  if (process.platform === 'win32' && !process.windowsStore) {
    // Windows shows notifications only for an app it knows: the installed one by this id, a copy run from source by its program.
    app.setAppUserModelId(app.isPackaged ? 'dev.gareel.desktop' : process.execPath)
  }
  nativeTheme.themeSource = loadAppearance().mode
  const { port, token } = await startServer()
  // No native title bar: the page's own header is the drag area, and Windows
  // draws only its minimise, maximise and close buttons on top of it.
  const overlay = (): Electron.TitleBarOverlayOptions => ({
    color: 'rgba(0,0,0,0)',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#e5e5e5' : '#171717',
    height: 44
  })
  const window = new BrowserWindow({
    icon,
    width: 1100,
    height: 760,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f0e0c' : '#fbfaf7',
    // Electron's spellchecker gets its dictionaries from Google.
    webPreferences: { spellcheck: false }
  })
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  nativeTheme.on('updated', () => window.setTitleBarOverlay(overlay()))
  attachBrowser(window)
  attachNotifications(window)
  attachUpdates(window)
  void cleanSnapshots()
  void finishRemoving()

  // Closing the window quits, which stops the chats that are still working. So it asks first, and lets them save.
  let closing: 'no' | 'asking' | 'yes' = 'no'
  window.on('close', (event) => {
    if (closing === 'yes' || (closing === 'no' && !runningCount())) return
    event.preventDefault()
    if (closing === 'asking') return
    closing = 'asking'
    const count = runningCount()
    const restart = isRestarting()
    void dialog
      .showMessageBox(window, {
        type: 'question',
        message: count === 1 ? 'A chat is still working' : `${count} chats are still working`,
        detail: `${restart ? 'Restarting' : 'Quitting'} stops the work. What is done so far stays saved, and you can continue later.`,
        buttons: ['Keep working', restart ? 'Restart' : 'Quit'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      .then(async ({ response }) => {
        if (response === 0) {
          keepRunning()
          return void (closing = 'no')
        }
        await stopAllRuns()
        closing = 'yes'
        window.close()
      })
  })

  // Python runs in a hidden window of its own, which would keep Gareel running with nothing to see.
  window.on('closed', quit)

  // Links in answers open in the normal browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url)
    return { action: 'deny' }
  })

  const page = process.env['ELECTRON_RENDERER_URL'] ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href
  // The accent rides along, so the first frame already has the right colour instead of waiting for the page to ask.
  const url = `${page}#port=${port}&token=${token}&accent=${loadAppearance().accent}`
  if (process.env['ELECTRON_RENDERER_URL']) console.log(`[dev] ${url}`)
  await window.loadURL(url)
})

// Local connector programs stop with Gareel.
app.on('will-quit', () => {
  void stopAllLocal()
  stopAllProcesses()
  stopAllConsoles()
})
