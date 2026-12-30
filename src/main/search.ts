import { spawn } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { rgPath } from '@vscode/ripgrep'
import { isDocument } from './documents'

// Finding files and text in a folder, with ripgrep. It does not follow links, so nothing outside the folder shows.

// In the installed app the program sits beside the archive with the code, since Windows cannot start it from inside.
const RIPGREP = rgPath.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked')
// Everything in the folder except these, also what Git ignores. No settings file of the user's own changes that.
const ALWAYS = ['--no-config', '--no-messages', '--hidden', '--no-ignore', '--path-separator=/', '--glob-case-insensitive']
const SKIP = ['--glob=!node_modules', '--glob=!.git']

// A pattern counts from the folder: *.ts is only what is directly in it, **/*.ts is everywhere.
const globOf = (pattern: string): string => `--glob=/${pattern.replaceAll('\\', '/').replace(/^(\.?\/)+/, '')}`

// Gives each line of the answer to `take`, until that returns false.
async function ripgrep(root: string, args: string[], signal: AbortSignal | undefined, take: (line: string) => boolean): Promise<void> {
  signal?.throwIfAborted()
  const cwd = await realpath(root)
  await new Promise<void>((done, fail) => {
    const child = spawn(RIPGREP, [...ALWAYS, ...args, ...SKIP, './'], { cwd, signal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let rest = ''
    let problem = ''
    let enough = false
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      const lines = (rest + text).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        if (enough) return
        if (take(line.replace(/\r$/, '').replace(/^\.\//, ''))) continue
        enough = true
        child.kill()
      }
    })
    child.stderr.setEncoding('utf8').on('data', (text: string) => (problem += text))
    child.on('error', fail)
    child.on('close', () => (problem.trim() && !enough ? fail(new Error(problem.trim())) : done()))
  })
}

// Every file that matches, by path.
export async function find(root: string, pattern: string, signal?: AbortSignal): Promise<string[]> {
  const paths: string[] = []
  await ripgrep(root, ['--files', globOf(pattern)], signal, (path) => paths.push(path) > 0)
  return paths.sort()
}

// The folders that match, as "docs/". ripgrep lists only files, so these come from the files in them.
export async function findFolders(root: string, pattern: string, signal?: AbortSignal): Promise<string[]> {
  const folder = pattern.replaceAll('\\', '/').replace(/^(\.?\/)+|\/+$/g, '')
  if (!folder || folder.includes('**')) return []
  const depth = folder.split('/').length
  const files = await find(root, `${folder}/**`, signal)
  return [...new Set(files.map((path) => `${path.split('/').slice(0, depth).join('/')}/`))]
}

const MANY = 5000
export type Hit = { path: string; line: number; text: string }

// Lines that match, up to `most`, in files that are plain text.
export async function searchText(
  root: string,
  { pattern, glob, ignoreCase, most }: { pattern: string; glob?: string; ignoreCase?: boolean; most: number },
  signal?: AbortSignal
): Promise<Hit[]> {
  // engine auto: the fast one, or the one that also knows look-around and back-references when the pattern needs it.
  const args = [
    '--engine=auto',
    '--crlf',
    '--null',
    '--line-number',
    '--no-heading',
    '--with-filename',
    '--color=never',
    '--max-columns=1000',
    '--max-columns-preview'
  ]
  if (ignoreCase) args.push('--ignore-case')
  if (glob) args.push(globOf(glob))
  const search = async (limit: number, ...more: string[]): Promise<Hit[]> => {
    const hits: Hit[] = []
    await ripgrep(root, [...args, ...more, `--regexp=${pattern}`], signal, (line) => {
      const [, path, number, text] = line.match(/^([^\0]+)\0(\d+):(.*)$/s) ?? []
      if (path && !isDocument(path)) hits.push({ path, line: Number(number), text })
      return hits.length < limit
    })
    return hits
  }
  // The first ones by path, the same every time. Searching in that order takes one processor core at a time, so that is
  // only for a pattern found almost everywhere, which is soon done. Otherwise all cores search, and the answer is sorted.
  const hits = await search(MANY)
  if (hits.length >= MANY) return search(most, '--sort=path')
  return hits.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line)).slice(0, most)
}
