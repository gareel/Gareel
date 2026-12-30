import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'

// What a command changed in the project folder, so Undo can put it back. Git compares the folder before and after,
// with a store of its own in Gareel's data: the project's own repository is never touched, and does not have to exist.
// Files that Git ignores, such as installed packages, are left out.

export type Changed = { file: string; path: string; before: Buffer | null; afterHash: string | null }
export type Changes = { files: Changed[]; problem?: string }

const MAX_FILE = 5_000_000
const MAX_NEW_FILES = 20_000
const MAX_NEW_BYTES = 500_000_000
// More than this in one command is not kept: the Changes tab could not show it either.
const MAX_CHANGED = 300
const MAX_CHANGED_BYTES = 5_000_000
const TIMEOUT = 30_000
const OLD = 30 * 24 * 3600_000

const place = (): string => join(app.getPath('userData'), 'snapshots')
export const hash = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')

function git(dir: string, folder: string, args: string[], input = '', index = 'index'): Promise<Buffer> {
  const settings = ['core.fsmonitor=false', 'core.hooksPath=/dev/null', 'core.autocrlf=false', 'core.longpaths=true', 'core.fsync=none', 'gc.pruneExpire=now']
  return new Promise((done, fail) => {
    const child = execFile(
      'git',
      // Clearing out goes on after the command, so it must not hold on to the folder.
      [
        ...settings.flatMap((item) => ['-c', item]),
        '--literal-pathspecs',
        '--git-dir',
        dir,
        '--work-tree',
        folder,
        ...(args[0] === 'gc' ? [] : ['-C', folder]),
        ...args
      ],
      {
        // Not the project folder: Windows looks for git.exe there first, and a project could bring its own.
        cwd: dirname(process.execPath),
        encoding: 'buffer',
        windowsHide: true,
        maxBuffer: 100_000_000,
        timeout: TIMEOUT,
        env: { ...process.env, GIT_INDEX_FILE: join(dir, index), GIT_TERMINAL_PROMPT: '0' }
      },
      (error, stdout) => (error ? fail(error) : done(stdout))
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

const listed = async (dir: string, folder: string, index?: string): Promise<string[]> => [
  // A path that ends with a slash is a repository inside the project.
  ...new Set(
    (await git(dir, folder, ['ls-files', '-z', '--others', '--modified', '--exclude-standard'], '', index))
      .toString('utf8')
      .split('\0')
      .filter((path) => path && !path.endsWith('/'))
  )
]

// Several commands can run in one folder at once, but only one at a time may change its store.
const queues = new Map<string, Promise<unknown>>()
function inTurn<T>(dir: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(dir) ?? Promise.resolve()).then(job)
  queues.set(
    dir,
    next.catch(() => {})
  )
  return next
}

// Files that Gareel itself wrote, for a change made while a command ran: that one has its own Undo.
const written = new Map<string, { hash: string; at: number }>()
export const noteWrite = (file: string, data: string | Buffer): void => void written.set(file, { hash: hash(data), at: Date.now() })

// Folders where it took too long. Not tried again until Gareel restarts, so commands do not wait each time.
const tooLarge = new Set<string>()
let counter = 0
const busy = new Map<string, number>()

// Brings the store up to date with the folder. Returns the files that are there but not kept.
async function sync(dir: string, folder: string): Promise<Set<string>> {
  if (!existsSync(join(dir, 'HEAD'))) {
    await mkdir(dir, { recursive: true })
    await git(dir, folder, ['init', '-q'])
    await mkdir(join(dir, 'info'), { recursive: true })
    // Above what the project says about its files: they are kept byte for byte, and no program runs for them.
    await writeFile(join(dir, 'info', 'attributes'), '* -text -filter -ident !eol !working-tree-encoding\n')
    await writeFile(join(dir, 'info', 'exclude'), 'node_modules/\n.venv/\nvenv/\n__pycache__/\n')
  }
  // Left by one that was cut off.
  await rm(join(dir, 'index.lock'), { force: true })
  const paths = await listed(dir, folder)
  const add: string[] = []
  const remove: string[] = []
  const left = new Set<string>()
  let bytes = 0
  await Promise.all(
    paths.map(async (path) => {
      const info = await lstat(join(folder, path)).catch(() => null)
      if (info?.isFile() && info.size <= MAX_FILE) {
        add.push(path)
        bytes += info.size
      } else {
        remove.push(path)
        if (info) left.add(path)
      }
    })
  )
  if (add.length > MAX_NEW_FILES || bytes > MAX_NEW_BYTES) throw new Error('too large')
  if (remove.length) await git(dir, folder, ['update-index', '--force-remove', '-z', '--stdin'], remove.join('\0'))
  if (add.length) await git(dir, folder, ['update-index', '--add', '--replace', '-z', '--stdin'], add.join('\0'))
  return left
}

// The kept content of these files, or null for one that is not in the store.
async function contents(dir: string, folder: string, index: string, paths: string[]): Promise<(Buffer | null)[]> {
  const output = await git(dir, folder, ['cat-file', '--batch'], paths.map((path) => `:0:${path}\n`).join(''), index)
  let at = 0
  return paths.map(() => {
    const end = output.indexOf(10, at)
    const size = output.toString('utf8', at, end).match(/ blob (\d+)$/)?.[1]
    at = end + 1
    if (size === undefined) return null
    const data = output.subarray(at, at + Number(size))
    at += Number(size) + 1
    return data
  })
}

async function compare(dir: string, folder: string, index: string, left: Set<string>, started: number): Promise<Changes> {
  const paths = (await listed(dir, folder, index)).filter((path) => !left.has(path))
  if (paths.length > MAX_CHANGED) return { files: [], problem: `This command changed ${paths.length.toLocaleString('en')} files, which is too many for Undo.` }
  const files: Changed[] = []
  let missed = 0
  let bytes = 0
  const kept = paths.length ? await contents(dir, folder, index, paths) : []
  for (const [at, path] of paths.entries()) {
    const file = join(folder, path)
    const before = kept[at]
    const info = await lstat(file).catch(() => null)
    // A file that is new to Git but older than the command was there all along, such as one no longer ignored.
    // Undo would delete it, so it is left alone.
    if (info && (!info.isFile() || info.size > 100_000_000 || (!before && info.birthtimeMs < started - 1000))) {
      missed++
      continue
    }
    const afterHash = info ? hash(await readFile(file)) : null
    if (afterHash === (before && hash(before))) continue
    const own = written.get(file)
    if (own && own.at >= started && own.hash === afterHash) continue
    bytes += before?.length ?? 0
    files.push({ file, path, before, afterHash })
  }
  if (bytes > MAX_CHANGED_BYTES) return { files: [], problem: 'This command changed too much for Undo.' }
  return { files, ...(missed ? { problem: `Undo leaves out ${missed === 1 ? '1 file' : `${missed} files`} of this command.` } : {}) }
}

// Looks at the folder before a command. The result is called when the command is done, and tells what changed.
// It never stops the command: when it does not work, that is the problem it reports.
export async function watchFolder(folder: string): Promise<() => Promise<Changes>> {
  const dir = join(place(), hash(folder.toLowerCase()).slice(0, 16))
  const nothing = (problem: string) => async (): Promise<Changes> => ({ files: [], problem })
  const large = 'This project is too large for Undo to follow commands.'
  if (tooLarge.has(dir)) return nothing(large)
  const index = `index-${++counter}`
  let left: Set<string>
  try {
    left = await inTurn(dir, async () => {
      const found = await sync(dir, folder)
      // Without files there is no index yet.
      if (existsSync(join(dir, 'index'))) await copyFile(join(dir, 'index'), join(dir, index))
      return found
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return nothing('Undo can follow commands only when Git is installed.')
    if ((error as Error).message === 'too large' || (error as { killed?: boolean }).killed) {
      tooLarge.add(dir)
      return nothing(large)
    }
    return nothing('Undo could not follow this command.')
  }
  const started = Date.now()
  busy.set(dir, (busy.get(dir) ?? 0) + 1)
  return async () => {
    try {
      return await compare(dir, folder, index, left, started)
    } catch {
      return { files: [], problem: 'Undo could not follow this command.' }
    } finally {
      busy.set(dir, busy.get(dir)! - 1)
      await rm(join(dir, index), { force: true })
      // Now and then, clear out old versions. Not while another command still needs one.
      void inTurn(dir, async () => {
        if (!busy.get(dir)) await git(dir, folder, ['gc', '--auto', '--quiet'])
        await utimes(dir, new Date(), new Date())
      }).catch(() => {})
    }
  }
}

// At start: stores of projects that were not used for a month go.
export async function cleanSnapshots(): Promise<void> {
  for (const name of await readdir(place()).catch(() => [])) {
    const dir = join(place(), name)
    const info = await lstat(dir).catch(() => null)
    if (info && Date.now() - info.mtimeMs > OLD) await rm(dir, { recursive: true, force: true })
  }
}
