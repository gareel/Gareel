import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, protocol, session, type Session } from 'electron'

// run_python's sandbox. Python is Pyodide (CPython compiled to WebAssembly), run in a Web Worker
// inside a hidden, sandboxed window of its own:
// - It has no Node.js, so no disk, programs or system calls: only the files handed to it, in memory.
// - Its session refuses every request that is not to gareel-py://, which serves only Pyodide and
//   the bundled libraries. The worker also loses fetch, WebSocket and the like before the code runs.
// - Each run gets a new worker, so nothing carries over, and a run that takes too long is ended.

const SCHEME = 'gareel-py'
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])

export type PythonFile = { path: string; data: Uint8Array }
export type PythonJob = { code: string; files: PythonFile[]; timeout: number }
export type PythonResult = { output: string; error?: string; files: PythonFile[] }

const pyodideDir = (): string => join(app.getAppPath(), 'node_modules', 'pyodide')
const packagesDir = (): string => (app.isPackaged ? join(process.resourcesPath, 'python') : join(app.getAppPath(), 'resources', 'python'))
const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']

// The page only starts workers and hands back what they report.
const page = `<!doctype html><meta charset="utf-8"><script type="module">
const toBytes = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
const toBase64 = (bytes) => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
window.run = (sent) => new Promise((resolve) => {
  const job = { ...sent, files: sent.files.map((file) => ({ path: file.path, data: toBytes(file.data) })) }
  const worker = new Worker('${SCHEME}://app/worker.js', { type: 'module' })
  const end = (result) => {
    clearTimeout(timer)
    worker.terminate()
    resolve({ ...result, files: result.files.map((file) => ({ path: file.path, data: toBase64(file.data) })) })
  }
  const timer = setTimeout(() => end({ output: '', files: [], error: 'Stopped after ' + job.timeout + ' seconds.' }), job.timeout * 1000)
  worker.onmessage = (event) => end(event.data)
  worker.onerror = (event) => end({ output: '', files: [], error: event.message || 'Python stopped.' })
  worker.postMessage(job)
})
</script>`

const worker = (extra: string[]) => `import { loadPyodide } from '${SCHEME}://app/pyodide/pyodide.mjs'
const EXTRA = ${JSON.stringify(extra)}
const same = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i])
self.onmessage = async ({ data: job }) => {
  const output = []
  const write = (text) => output.push(text)
  try {
    const py = await loadPyodide({ indexURL: '${SCHEME}://app/pyodide/', packageBaseUrl: '${SCHEME}://app/packages/', stdout: write, stderr: write, env: { MPLBACKEND: 'Agg', HOME: '/home/pyodide' } })
    const quiet = { messageCallback: () => {} }
    await py.loadPackagesFromImports(job.code, quiet)
    if (/openpyxl|excel|xlsx/i.test(job.code)) await py.loadPackage(EXTRA.map((file) => '${SCHEME}://app/packages/' + file), quiet)
    // From here on there is no way to reach a network.
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts', 'Worker', 'SharedWorker']) {
      for (let scope = self; scope; scope = Object.getPrototypeOf(scope)) if (Object.hasOwn(scope, name)) delete scope[name]
    }
    py.FS.mkdirTree('/data')
    for (const file of job.files) {
      const parts = file.path.split('/')
      if (parts.length > 1) py.FS.mkdirTree('/data/' + parts.slice(0, -1).join('/'))
      py.FS.writeFile('/data/' + file.path, file.data)
    }
    py.FS.chdir('/data')
    let error
    try {
      // With a file name, an error shows the line of code it comes from.
      await py.runPythonAsync(job.code, { filename: 'script.py' })
    } catch (caught) {
      // The traceback from the user's code on; Pyodide's own frames before it only add noise.
      const text = String(caught.message ?? caught)
      const own = text.indexOf('  File "script.py"')
      error = own === -1 ? text : 'Traceback (most recent call last):\\n' + text.slice(own)
    }
    // Every file under /data that is new or changed.
    const files = []
    const walk = (dir, prefix) => {
      for (const name of py.FS.readdir(dir)) {
        if (name === '.' || name === '..') continue
        const full = dir + '/' + name
        const path = prefix + name
        if (py.FS.isDir(py.FS.stat(full).mode)) walk(full, path + '/')
        else {
          const data = py.FS.readFile(full)
          const before = job.files.find((file) => file.path === path)
          if (!before || !same(before.data, data)) files.push({ path, data })
        }
      }
    }
    walk('/data', '')
    self.postMessage({ output: output.join('\\n'), error, files })
  } catch (caught) {
    self.postMessage({ output: output.join('\\n'), error: String(caught.message ?? caught), files: [] })
  }
}`

let sandbox: Promise<BrowserWindow> | null = null

function serve(pythonSession: Session): void {
  const { files } = JSON.parse(readFileSync(join(packagesDir(), 'files.json'), 'utf8')) as { files: string[] }
  const extra = files.filter((file) => /^(openpyxl|et_xmlfile)-/.test(file))
  const type: Record<string, string> = { mjs: 'text/javascript', js: 'text/javascript', wasm: 'application/wasm', json: 'application/json', html: 'text/html' }
  const send = (body: string | Buffer, name: string): Response =>
    new Response(new Uint8Array(Buffer.from(body)), { headers: { 'content-type': type[name.split('.').pop() ?? ''] ?? 'application/octet-stream' } })
  pythonSession.protocol.handle(SCHEME, (request) => {
    const { host, pathname } = new URL(request.url)
    const name = decodeURIComponent(pathname.slice(1))
    if (host === 'app' && name === 'index.html') return send(page, name)
    if (host === 'app' && name === 'worker.js') return send(worker(extra), name)
    // Everything comes from one origin, since a module worker may only import from its own.
    // Only files on these lists, by exact name, so no path can reach anything else.
    const [folder, file] = name.split(/\/(.*)/s)
    if (host === 'app' && folder === 'pyodide' && PYODIDE_FILES.includes(file)) return send(readFileSync(join(pyodideDir(), file)), file)
    if (host === 'app' && folder === 'packages' && files.includes(file)) return send(readFileSync(join(packagesDir(), file)), file)
    return new Response('Not found', { status: 404 })
  })
}

function open(): Promise<BrowserWindow> {
  if (!sandbox) {
    sandbox = (async () => {
      if (!existsSync(join(packagesDir(), 'files.json'))) throw new Error('Python is not installed. Run npm run fetch-python.')
      const pythonSession = session.fromPartition('gareel-python')
      serve(pythonSession)
      pythonSession.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(`${SCHEME}://`) }))
      pythonSession.setPermissionRequestHandler((_contents, _permission, done) => done(false))
      const window = new BrowserWindow({
        show: false,
        webPreferences: { session: pythonSession, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false }
      })
      // A crash, such as running out of memory, starts a fresh window next time.
      window.webContents.on('render-process-gone', () => {
        sandbox = null
        window.destroy()
      })
      if (!app.isPackaged) window.webContents.on('console-message', (event) => console.log(`[python] ${event.message}`))
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', (event) => event.preventDefault())
      await window.loadURL(`${SCHEME}://app/index.html`)
      return window
    })()
    sandbox.catch(() => (sandbox = null))
  }
  return sandbox
}

export async function runPython(job: PythonJob): Promise<PythonResult> {
  const window = await open()
  // File contents travel as base64 between here and the page.
  const sent = { code: job.code, timeout: job.timeout, files: job.files.map((file) => ({ path: file.path, data: Buffer.from(file.data).toString('base64') })) }
  try {
    const result: { output: string; error?: string; files: { path: string; data: string }[] } = await window.webContents.executeJavaScript(
      `window.run(${JSON.stringify(sent)})`
    )
    return { ...result, files: result.files.map((file) => ({ path: file.path, data: Buffer.from(file.data, 'base64') })) }
  } catch {
    return { output: '', files: [], error: 'Python stopped unexpectedly, perhaps out of memory.' }
  }
}
