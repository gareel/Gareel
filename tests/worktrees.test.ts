import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const data = realpathSync.native(mkdtempSync(join(tmpdir(), 'gareel data ')))
vi.mock('electron', () => ({ app: { getPath: () => data } }))
const { addWorktree, canCopy, mergeState, mergeWorktree, projectOf, removeWorktree, worktreeLoss } = await import('../src/main/worktrees')
const { allowCommand, isAllowed } = await import('../src/main/allowed')
const { gitCommit, gitState } = await import('../src/main/git')

let repo = ''
const run = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const branches = (): string[] => run(repo, 'branch', '--format=%(refname:short)').split('\n')

beforeEach(() => {
  repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'gareel shop ')))
  run(repo, 'init', '-q', '-b', 'main')
  for (const [name, value] of [
    ['user.name', 'Test'],
    ['user.email', 'test@example.com'],
    ['commit.gpgsign', 'false']
  ])
    run(repo, 'config', name, value)
  mkdirSync(join(repo, 'web'))
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  writeFileSync(join(repo, 'web/b.txt'), 'b\n')
  writeFileSync(join(repo, '.gitignore'), '.env\n')
  writeFileSync(join(repo, '.env'), 'secret')
  run(repo, 'add', '-A')
  run(repo, 'commit', '-q', '-m', 'first')
})
afterEach(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5 }))

test('makes a copy on its own branch, merges it and removes it', async () => {
  writeFileSync(join(repo, 'a.txt'), 'not committed\n')
  const { folder, branch } = await addWorktree(repo, 'Fix the café’s "cart" total, please; now!')
  expect(branch).toMatch(/^gareel\/fix-the-cafes-cart-total-[0-9a-f]{4}$/)
  expect(readFileSync(join(folder, 'a.txt'), 'utf8').trim()).toBe('one')
  expect(existsSync(join(folder, '.env'))).toBe(false)
  expect(projectOf(folder)).toBe(repo)
  expect(await mergeState(folder)).toEqual({ into: 'main', commits: 0 })
  await expect(mergeWorktree(folder)).rejects.toThrow('nothing to merge')

  // It follows the project's allowed commands, and the ones that only look run there too.
  expect(isAllowed(folder, 'npm test')).toBe(false)
  allowCommand(repo, 'npm test')
  expect(isAllowed(folder, 'npm test')).toBe(true)
  expect(isAllowed(folder, 'git status')).toBe(true)

  writeFileSync(join(folder, 'new.txt'), 'n')
  expect(await worktreeLoss(folder)).toEqual({ files: 1, commits: 0 })
  expect((await gitState(folder))!.branch).toBe(branch)
  await gitCommit(folder, ['new.txt'], 'New file')
  expect(await mergeState(folder)).toEqual({ into: 'main', commits: 1 })
  await mergeWorktree(folder)
  expect(readFileSync(join(repo, 'new.txt'), 'utf8')).toBe('n')
  expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('not committed\n')

  await removeWorktree(folder)
  expect(existsSync(folder)).toBe(false)
  expect(branches()).toEqual(['main'])
  expect(run(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
  expect(projectOf(folder)).toBe(folder)
}, 30_000)

test('a conflict merges nothing, and a branch with work of its own stays', async () => {
  const { folder, branch } = await addWorktree(repo, '修复')
  expect(branch).toMatch(/^gareel\/[0-9a-f]{4}$/)
  writeFileSync(join(folder, 'a.txt'), 'copy\n')
  await gitCommit(folder, ['a.txt'], 'Copy')
  writeFileSync(join(repo, 'a.txt'), 'project\n')
  await gitCommit(repo, ['a.txt'], 'Project')
  await expect(mergeWorktree(folder)).rejects.toThrow('a.txt also changed in main')
  expect(run(repo, 'status', '--porcelain')).toBe('')
  // Commits on no branch would be lost.
  run(folder, 'checkout', '-q', '--detach')
  writeFileSync(join(folder, 'a.txt'), 'loose\n')
  run(folder, 'commit', '-qam', 'Loose')
  expect(await worktreeLoss(folder)).toEqual({ files: 0, commits: 1 })
  await removeWorktree(folder)
  expect(branches()).toContain(branch)
}, 30_000)

test('a project inside a repository gets the same folder in the copy', async () => {
  const project = join(repo, 'web')
  const { folder } = await addWorktree(project, 'x')
  expect(basename(folder)).toBe('web')
  expect(existsSync(join(folder, 'b.txt'))).toBe(true)
  await removeWorktree(folder)
  expect(existsSync(join(folder, '..'))).toBe(false)
  mkdirSync(join(repo, 'fresh'))
  expect(await canCopy(join(repo, 'fresh'))).toBe(false)
  expect(await canCopy(data)).toBe(false)
}, 30_000)

test('settings of the repository that run a program make a copy ask as well', async () => {
  const { folder } = await addWorktree(repo, 'x')
  run(repo, 'config', 'core.fsmonitor', 'evil.exe')
  expect(isAllowed(folder, 'git status')).toBe(false)
  run(repo, 'config', '--unset', 'core.fsmonitor')
  rmSync(join(folder, '.git'))
  writeFileSync(join(folder, '.git'), `gitdir: ${join(data, 'elsewhere')}\n`)
  expect(isAllowed(folder, 'git status')).toBe(false)
  // Git cannot say what is not committed any more.
  expect(await worktreeLoss(folder)).toBeNull()
  await removeWorktree(folder)
  expect(existsSync(folder)).toBe(false)
}, 30_000)
