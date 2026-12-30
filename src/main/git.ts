import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { isDocument } from './documents'

// Git for the Changes tab: what differs from the last commit in the project folder, whoever changed it, committing
// files the user picks, and pushing. Uses the user's own Git, with their name, sign-in, hooks and settings.

export type GitFile = { file: string; path: string; status: 'new' | 'changed' | 'deleted' | 'conflict' }
// remote: where Push sends the branch. unsent: commits it does not have yet, or null when it does not have the branch.
// pullRequest: GitHub's page to make one, when the branch is there and is not the main one.
export type GitPush = { remote: string; unsent: number | null; pullRequest: string | null }
// push: null without a branch, a commit or a remote.
export type GitState = { branch: string; files: GitFile[]; more: number; push: GitPush | null }

// inRepo: Git's own path of the file. untracked: Git does not know the file yet.
type Found = GitFile & { inRepo: string; untracked: boolean }

const MAX_FILES = 300
const MAX_DIFF = 500_000

export function git(folder: string, args: string[], input?: string, timeout = 120_000): Promise<Buffer> {
  return new Promise((done, fail) => {
    const child = execFile(
      'git',
      // No file watcher program from the project's settings, and file names are names, not patterns.
      ['-c', 'core.fsmonitor=false', '--literal-pathspecs', '-C', folder, ...args],
      {
        // Not the project folder: Windows looks for git.exe there first, and a project could bring its own.
        cwd: dirname(process.execPath),
        encoding: 'buffer',
        windowsHide: true,
        maxBuffer: 100_000_000,
        timeout,
        // Looking never locks the repository, so it does not get in the way of the agent's own Git commands.
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
      },
      (error, stdout, stderr) => (error ? fail(new Error((stderr.toString('utf8') || stdout.toString('utf8')).trim() || error.message)) : done(stdout))
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input ?? '')
  })
}

const rootOf = async (folder: string): Promise<string> => resolve((await git(folder, ['rev-parse', '--show-toplevel'])).toString('utf8').trim())

// The files Git tracks in the folder, and new ones it does not ignore.
export const gitFiles = async (folder: string): Promise<string[]> =>
  (await git(folder, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'])).toString('utf8').split('\0').filter(Boolean)

// upstream: the branch it is pushed to, such as origin/main. ahead: commits that one does not have, when it exists.
type Changed = { branch: string; upstream: string; ahead: number | null; hasCommit: boolean; files: Found[] }

async function changed(folder: string): Promise<Changed> {
  // The prefix is Git's own path of the folder, so a folder reached through a link still gives paths inside it.
  // Asked before the status and not alongside it: outside a repository this fails, and then no git is left running.
  const [top, prefix] = (await git(folder, ['rev-parse', '--show-toplevel', '--show-prefix'])).toString('utf8').split(/\r?\n/)
  const root = resolve(top)
  const output = await git(folder, ['status', '--porcelain=v2', '--branch', '-z', '-uall', '--no-renames', '--', '.'])
  let branch = ''
  let upstream = ''
  let ahead: number | null = null
  let hasCommit = true
  const files: Found[] = []
  for (const line of output.toString('utf8').split('\0')) {
    if (line.startsWith('# branch.head ')) branch = line.slice(14)
    if (line.startsWith('# branch.upstream ')) upstream = line.slice(18)
    if (line.startsWith('# branch.ab ')) ahead = Number(line.match(/\+(\d+)/)?.[1])
    if (line === '# branch.oid (initial)') hasCommit = false
    // "1 XY ..." has 8 fields before the path, "u XY ..." (a merge conflict) has 10, "? " only the path.
    const inRepo = line.startsWith('? ') ? line.slice(2) : line.match(/^(?:1(?: \S+){7}|u(?: \S+){9}) ([\s\S]+)$/)?.[1]
    if (!inRepo) continue
    const file = join(root, inRepo)
    const xy = line.slice(2, 4)
    const status = line[0] === 'u' ? 'conflict' : line[0] === '?' || xy[0] === 'A' ? 'new' : xy.includes('D') ? 'deleted' : 'changed'
    files.push({
      file: join(folder, relative(prefix || '.', inRepo)),
      path: relative(join(root, prefix), file).replaceAll('\\', '/'),
      status,
      inRepo,
      untracked: line[0] === '?'
    })
  }
  return { branch: branch === '(detached)' ? '' : branch, upstream, ahead, hasCommit, files }
}

// The address GitHub itself gives after a push. It also finds the project a fork came from, and a pull request that exists.
export function pullRequestPage(remote: string, branch: string): string | null {
  const [, repository] = remote.match(/^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i) ?? []
  return repository ? `https://github.com/${repository}/pull/new/${branch.split('/').map(encodeURIComponent).join('/')}` : null
}

// A new branch often follows the one it was made from, such as origin/main. That is not where it is pushed.
const isSent = ({ branch, upstream }: Changed): boolean => upstream.endsWith(`/${branch}`)

async function pushOf(folder: string, state: Changed): Promise<GitPush | null> {
  const { branch, upstream, hasCommit } = state
  if (!branch || !hasCommit) return null
  const lines = async (args: string[]) => (await git(folder, args)).toString('utf8').split('\n').filter(Boolean)
  const [remotes, heads] = await Promise.all([lines(['remote', '-v']), lines(['for-each-ref', '--format=%(refname) %(symref)', 'refs/remotes/*/HEAD'])])
  const urls = new Map(remotes.filter((line) => line.endsWith(' (fetch)')).map((line) => line.slice(0, -8).split('\t') as [string, string]))
  const names = [...urls.keys()]
  const remote =
    names.find((name) => upstream === `${name}/${branch}`) ?? names.find((name) => name === 'origin') ?? (names.length === 1 ? names[0] : undefined)
  if (!remote) return null
  const start = `refs/remotes/${remote}/`
  const main = heads.find((line) => line.startsWith(`${start}HEAD `))?.slice(`${start}HEAD ${start}`.length)
  const isMain = main ? branch === main : ['main', 'master'].includes(branch)
  const unsent = isSent(state) ? state.ahead : null
  return { remote, unsent, pullRequest: unsent === null || isMain ? null : pullRequestPage(urls.get(remote)!, branch) }
}

// Sends the branch as `git push` would, never by force. A branch that was not sent before goes to one of the same name.
// It can take long: Git may wait for the user to sign in, or run the project's own checks first.
export async function gitPush(folder: string): Promise<void> {
  const state = await changed(folder)
  const push = await pushOf(folder, state)
  if (!push) throw new Error('This project has no branch and remote to push to.')
  await git(folder, isSent(state) ? ['push', '--quiet'] : ['push', '--quiet', '--set-upstream', push.remote, `refs/heads/${state.branch}`], undefined, 600_000)
}

// Null when the folder is not in a Git repository, or Git is not installed.
export async function gitState(folder: string): Promise<GitState | null> {
  try {
    const state = await changed(folder)
    const { branch, files } = state
    return {
      branch,
      files: files.slice(0, MAX_FILES).map(({ file, path, status }) => ({ file, path, status })),
      more: Math.max(0, files.length - MAX_FILES),
      push: await pushOf(folder, state).catch(() => null)
    }
  } catch {
    return null
  }
}

// One changed file as it was in the last commit and as it is now. Line endings are made equal:
// Git on Windows changes them on checkout, which would show every line as changed.
export async function gitFile(folder: string, path: string): Promise<{ before: string | null; now: string | null; binary: boolean }> {
  const found = (await changed(folder)).files.find((item) => item.path === path)
  if (!found) throw new Error('This file has no changes any more.')
  const beforeData = await git(folder, ['cat-file', 'blob', `HEAD:${found.inRepo}`]).catch(() => null)
  const info = await stat(found.file).catch(() => null)
  const tooLarge = (info && (!info.isFile() || info.size > MAX_DIFF)) || (beforeData && beforeData.length > MAX_DIFF)
  const nowData = info?.isFile() && !tooLarge ? await readFile(found.file) : null
  if (tooLarge || isDocument(found.file) || [beforeData, nowData].some((data) => data?.subarray(0, 8000).includes(0)))
    return { before: null, now: null, binary: true }
  const text = (data: Buffer | null): string | null => data && data.toString('utf8').replaceAll('\r\n', '\n')
  return { before: text(beforeData), now: text(nowData), binary: false }
}

// Commits the picked files as they are now, and nothing else, also when other files were staged.
export async function gitCommit(folder: string, paths: string[], message: string): Promise<{ commit: string }> {
  if (!message.trim()) throw new Error('Write a message that says what changed.')
  const { files } = await changed(folder)
  const picked = files.filter((item) => paths.includes(item.path))
  if (!picked.length) throw new Error('Choose at least one changed file.')
  const root = await rootOf(folder)
  const list = picked.map((item) => item.inRepo).join('\0')
  const fromInput = ['--pathspec-from-file=-', '--pathspec-file-nul']
  // Git commits only files it knows, so new ones are announced first. When the commit is refused, that is taken back.
  const fresh = picked
    .filter((item) => item.untracked)
    .map((item) => item.inRepo)
    .join('\0')
  if (fresh) await git(root, ['add', '--intent-to-add', ...fromInput], fresh)
  try {
    await git(root, ['commit', '--only', '-m', message.trim(), ...fromInput], list)
  } catch (error) {
    if (fresh) await git(root, ['rm', '--cached', '--force', '-q', ...fromInput], fresh).catch(() => {})
    throw error
  }
  return { commit: (await git(root, ['rev-parse', '--short', 'HEAD'])).toString('utf8').trim() }
}
