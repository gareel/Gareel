import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, realpath, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { app } from 'electron'
import { errorOf } from './error'
import { git } from './git'
import { writeSafely } from './save'

// A chat's own copy of a project: a Git worktree in Gareel's data, on a branch of its own. The chat works in the copy
// as in any folder. Here is which project a copy belongs to, so it is listed there and follows the choices made for it.

// root: the folder of the worktree. The chat's folder is inside it when the project is a folder inside its repository.
type Worktree = { folder: string; root: string; project: string; branch: string; removing?: boolean }

const place = (): string => join(app.getPath('userData'), 'worktrees')
const listFile = (): string => join(app.getPath('userData'), 'worktrees.json')
let known: Worktree[] | undefined

function all(): Worktree[] {
  if (known) return known
  try {
    known = existsSync(listFile()) ? (JSON.parse(readFileSync(listFile(), 'utf8')) as Worktree[]) : []
  } catch {
    known = []
  }
  return known
}
function save(next: Worktree[]): void {
  known = next
  writeSafely(listFile(), JSON.stringify(next, null, 2))
}

export const worktreeOf = (folder: string | null | undefined): Worktree | undefined => all().find((item) => item.folder === folder)
// The project a chat belongs to: for a copy, the one it was made from.
export const projectOf = (folder: string): string => worktreeOf(folder)?.project ?? folder

const text = async (folder: string, args: string[]): Promise<string> => (await git(folder, args)).toString('utf8').trim()

// Only a project with a commit can be copied. In a folder inside a repository, that commit must have the folder.
export async function canCopy(project: string): Promise<boolean> {
  const prefix = await text(project, ['rev-parse', '--show-prefix']).catch(() => null)
  return prefix !== null && (await git(project, ['cat-file', '-e', `HEAD:${prefix.replace(/\/$/, '')}`]).then(Boolean, () => false))
}

// The branch is named after what the user asked, so it can be told from others.
function branchName(asked: string, end: string): string {
  const words = asked
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .split(/[\s-]+/)
    .filter(Boolean)
  return `gareel/${[...words.slice(0, 5), end].join('-').slice(-60).replace(/^-/, '')}`
}

export async function addWorktree(project: string, asked: string): Promise<{ folder: string; branch: string }> {
  if (!(await canCopy(project))) throw new Error('Only a project with a Git commit can have copies.')
  const [prefix, end] = [await text(project, ['rev-parse', '--show-prefix']), randomBytes(2).toString('hex')]
  const branch = branchName(asked, end)
  await mkdir(place(), { recursive: true })
  const root = join(await realpath(place()), `${basename(project)}-${end}`)
  await git(project, ['-c', 'core.longpaths=true', 'worktree', 'add', '--quiet', '-b', branch, root, 'HEAD'], undefined, 600_000)
  const folder = resolve(root, prefix)
  save([...all(), { folder, root, project, branch }])
  return { folder, branch }
}

// What would be lost with a copy: files not committed and commits on no branch, or null when Git cannot say.
export async function worktreeLoss(folder: string): Promise<{ files: number; commits: number } | null> {
  const found = worktreeOf(folder)
  if (!found || !existsSync(found.root)) return { files: 0, commits: 0 }
  try {
    const files = (await text(found.root, ['status', '--porcelain', '-uall'])).split('\n').filter(Boolean).length
    return { files, commits: Number(await text(found.root, ['rev-list', '--count', 'HEAD', '--not', '--branches', '--remotes'])) }
  } catch {
    return null
  }
}

// For the Changes tab of a copy: the branch the project has open, and how many commits it does not have yet.
export async function mergeState(folder: string): Promise<{ into: string; commits: number } | null> {
  const found = worktreeOf(folder)
  if (!found) return null
  const into = await text(found.project, ['symbolic-ref', '--short', 'HEAD']).catch(() => '')
  const branch = await text(folder, ['symbolic-ref', '--short', 'HEAD']).catch(() => '')
  if (!into || !branch) return null
  return { into, commits: Number(await text(found.project, ['rev-list', '--count', `HEAD..refs/heads/${branch}`]).catch(() => 0)) }
}

// Brings the copy's commits into the project's own folder. When both changed the same lines, nothing is merged.
export async function mergeWorktree(folder: string): Promise<void> {
  const found = worktreeOf(folder)
  const state = await mergeState(folder)
  if (!found || !state?.commits) throw new Error('There is nothing to merge.')
  const merging = () => git(found.project, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD']).then(Boolean, () => false)
  if (await merging()) throw new Error('The project is in the middle of another merge. Finish that one first.')
  const branch = await text(folder, ['symbolic-ref', '--short', 'HEAD'])
  try {
    await git(found.project, ['merge', '--quiet', '--no-edit', `refs/heads/${branch}`], undefined, 600_000)
  } catch (error) {
    // Git speaks of "your local changes", which could be read as those of the copy.
    if (!(await merging())) throw new Error(`Nothing was merged. In the project's own folder, Git says:\n${errorOf(error)}`)
    const files = await text(found.project, ['diff', '--name-only', '--diff-filter=U'])
    await git(found.project, ['merge', '--abort'])
    if (!files) throw error
    throw new Error(
      `Nothing was merged: ${files.split('\n').join(', ')} also changed in ${state.into}. Ask the agent to merge ${state.into} into this copy first, and to solve the conflicts there.`
    )
  }
}

// Removes a copy and what is not committed in it. The branch goes too when the project has all its commits.
// When it fails, for example because a program still uses the folder, it is tried again at the next start.
export async function removeWorktree(folder: string): Promise<void> {
  const found = worktreeOf(folder)
  if (!found) return
  save(all().map((item) => (item === found ? { ...item, removing: true } : item)))
  // Never anything but a folder made here.
  if (dirname(found.root).toLowerCase() !== (await realpath(place()).catch(place)).toLowerCase()) throw new Error('This is not a copy that Gareel made.')
  await rm(found.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  await git(found.project, ['worktree', 'remove', '--force', found.root]).catch(() => {})
  // Git itself refuses this for a branch with commits that are nowhere else.
  await git(found.project, ['branch', '-d', found.branch]).catch(() => {})
  save(all().filter((item) => item.folder !== folder))
}

export async function finishRemoving(): Promise<void> {
  for (const { folder } of all().filter((item) => item.removing)) await removeWorktree(folder).catch(() => {})
}
