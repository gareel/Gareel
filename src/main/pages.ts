import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, session } from 'electron'
import type { OpenedImage } from './vision'

// Pages of a PDF as images, for pages without text. pdf.js draws them in a hidden, sandboxed window
// (src/renderer/src/pages.ts) that can load nothing but its own page, and is gone when they are done.

const TIMEOUT = 60_000

export async function pageImages(data: Uint8Array, pages: number[]): Promise<OpenedImage[]> {
  const base = process.env['ELECTRON_RENDERER_URL']
    ? `${process.env['ELECTRON_RENDERER_URL']}/`
    : pathToFileURL(join(app.getAppPath(), 'out', 'renderer')).href + '/'
  const own = session.fromPartition('gareel-pages')
  own.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(base) && !/^(blob|data|wss?):/.test(details.url) }))
  own.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false }
  })
  let timer: NodeJS.Timeout | undefined
  try {
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await window.loadURL(`${base}pages.html`)
    const drawn: string[] = await Promise.race([
      window.webContents.executeJavaScript(`window.draw(${JSON.stringify(Buffer.from(data).toString('base64'))}, ${JSON.stringify(pages)})`),
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Error('Drawing these pages took too long. Ask for fewer pages.')), TIMEOUT)
        window.webContents.once('render-process-gone', () => fail(new Error('These pages could not be drawn.')))
      })
    ])
    return drawn.map((url) => ({ mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) }))
  } finally {
    clearTimeout(timer)
    window.destroy()
  }
}
