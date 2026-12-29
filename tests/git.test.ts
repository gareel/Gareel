import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { gitCommit, gitFile, gitPush, gitState, pullRequestPage } from '../src/main/git'

let repo = ''
const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const put = (path: string, text: string): void => writeFileSync(join(repo, path), text)
const summary = async (folder = repo) => (await gitState(folder))?.files.map((item) => `${item.status} ${item.path}`).sort()

beforeEach(() => {
  repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'gareel git ')))
  git('init', '-q', '-b', 'main')
  for (const [name, value] of [
    ['user.name', 'Test'],
    ['user.email', 'test@example.com'],
    ['core.autocrlf', 'true'],
    ['commit.gpgsign', 'false']
  ])
    git('config', name, value)
  mkdirSync(join(repo, 'sub'))
  put('a.txt', 'one\r\ntwo\r\n')
  put('gone.txt', 'x')
  put('sub/b [1].txt', 'b')
  git('add', '-A')
  git('commit', '-q', '-m', 'first')
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

test('shows new, changed and deleted files, also in a folder inside the repository', async () => {
  expect(await gitState(repo)).toEqual({ branch: 'main', files: [], more: 0, push: null })
  put('a.txt', 'one\r\n2\r\n')
  put('sub/new é.txt', 'n')
  rmSync(join(repo, 'gone.txt'))
  expect(await summary()).toEqual(['changed a.txt', 'deleted gone.txt', 'new sub/new é.txt'])
  expect(await summary(join(repo, 'sub'))).toEqual(['new new é.txt'])
  expect((await gitState(join(repo, 'sub')))!.files[0].file).toBe(join(repo, 'sub', 'new é.txt'))
  // Only the line that changed, not every line for its line ending.
  expect(await gitFile(repo, 'a.txt')).toEqual({ before: 'one\ntwo\n', now: 'one\n2\n', binary: false })
  expect(await gitFile(join(repo, 'sub'), 'new é.txt')).toMatchObject({ before: null, now: 'n' })
})

test('commits the picked files only, and leaves what else was staged as it was', async () => {
  put('a.txt', 'changed')
  put('sub/b [1].txt', 'changed')
  put('new.txt', 'n')
  put('secret.env', 's')
  rmSync(join(repo, 'gone.txt'))
  git('add', 'secret.env')
  await expect(gitCommit(repo, ['a.txt'], ' ')).rejects.toThrow('message')
  await expect(gitCommit(repo, ['../elsewhere.txt'], 'x')).rejects.toThrow('at least one')
  await gitCommit(repo, ['sub/b [1].txt', 'new.txt', 'gone.txt'], 'Pick "three" files')
  expect(git('log', '-1', '--format=%s').trim()).toBe('Pick "three" files')
  expect(git('show', '--name-status', '--format=', 'HEAD').trim().split('\n').sort()).toEqual(['A\tnew.txt', 'D\tgone.txt', 'M\tsub/b [1].txt'])
  expect(git('diff', '--cached', '--name-only').trim()).toBe('secret.env')
  expect(await summary()).toEqual(['changed a.txt', 'new secret.env'])
})

test('a refused commit says why, and leaves everything as it was', async () => {
  put('a.txt', 'changed')
  put('new.txt', 'n')
  rmSync(join(repo, 'gone.txt'))
  const before = git('status', '--porcelain')
  put('.git/hooks/pre-commit', '#!/bin/sh\necho "lint failed" >&2\nexit 1\n')
  await expect(gitCommit(repo, ['a.txt', 'new.txt', 'gone.txt'], 'x')).rejects.toThrow('lint failed')
  expect(git('status', '--porcelain')).toBe(before)
})

test('works before the first commit, and is off without a repository', async () => {
  const empty = join(repo, 'sub', 'fresh')
  mkdirSync(empty)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: empty })
  writeFileSync(join(empty, 'f.txt'), 'f')
  expect(await gitFile(empty, 'f.txt')).toEqual({ before: null, now: 'f', binary: false })
  const none = mkdtempSync(join(tmpdir(), 'gareel-none-'))
  expect(await gitState(none)).toBeNull()
  rmSync(none, { recursive: true })
})

// Runs git many times, which can take longer than the usual 5 seconds on GitHub.
test('pushes the branch, then offers a pull request', async () => {
  const remote = realpathSync.native(mkdtempSync(join(tmpdir(), 'gareel remote ')))
  try {
    git('init', '-q', '--bare', remote)
    // Named as on GitHub, but pushed to a folder.
    git('remote', 'add', 'origin', 'https://github.com/acme/shop.git')
    git('config', 'remote.origin.pushurl', remote)
    const push = async () => (await gitState(repo))?.push
    expect(await push()).toEqual({ remote: 'origin', unsent: null, pullRequest: null })
    await gitPush(repo)
    // The main branch has nothing to ask a pull request for.
    expect(await push()).toEqual({ remote: 'origin', unsent: 0, pullRequest: null })
    git('switch', '-q', '-c', 'fix/a#b')
    expect(await push()).toEqual({ remote: 'origin', unsent: null, pullRequest: null })
    await gitPush(repo)
    expect(await push()).toEqual({ remote: 'origin', unsent: 0, pullRequest: 'https://github.com/acme/shop/pull/new/fix/a%23b' })
    git('commit', '-q', '--allow-empty', '-m', 'second')
    expect(await push()).toMatchObject({ unsent: 1 })
    await gitPush(repo)
    expect(git('--git-dir', remote, 'log', '-1', '--format=%s', 'fix/a#b').trim()).toBe('second')
    // A branch that follows the main one gets a branch of its own.
    git('fetch', '-q', remote, 'main:refs/remotes/origin/main')
    git('switch', '-q', '--track', '-c', 'next', 'origin/main')
    expect(await push()).toEqual({ remote: 'origin', unsent: null, pullRequest: null })
    await gitPush(repo)
    expect(await push()).toMatchObject({ unsent: 0, pullRequest: 'https://github.com/acme/shop/pull/new/next' })
    git('switch', '-q', 'fix/a#b')
    // Somebody else's commit is never overwritten.
    git('commit', '-q', '--amend', '--allow-empty', '-m', 'other')
    await expect(gitPush(repo)).rejects.toThrow('rejected')
    expect(git('--git-dir', remote, 'log', '-1', '--format=%s', 'fix/a#b').trim()).toBe('second')
  } finally {
    rmSync(remote, { recursive: true, force: true })
  }
}, 30_000)

test('the pull request page, for GitHub only and without a key in the address', () => {
  const page = 'https://github.com/acme/my.shop/pull/new/main'
  for (const remote of [
    'https://github.com/acme/my.shop.git',
    'https://github.com/acme/my.shop',
    'git@github.com:acme/my.shop.git',
    'ssh://git@github.com/acme/my.shop',
    'https://me:secret@github.com/acme/my.shop.git'
  ])
    expect(pullRequestPage(remote, 'main'), remote).toBe(page)
  for (const remote of ['https://gitlab.com/acme/shop.git', 'https://github.com.evil.test/acme/shop', 'C:/shop.git'])
    expect(pullRequestPage(remote, 'main'), remote).toBeNull()
})
