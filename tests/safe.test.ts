import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, protocol: { registerSchemesAsPrivileged: () => {} } }))
const { isSafe } = await import('../src/main/safe')
const { isAllowed } = await import('../src/main/allowed')
const { changeable } = await import('../src/main/tools')

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'gareel-safe-'))
  execFileSync('git', ['init', '-q', folder])
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

test.each([
  'git status',
  'git --no-pager log --oneline -5',
  'git diff --stat main..feature -- src/app.ts',
  'git show HEAD~1:src/app.ts',
  'git branch -a',
  'Get-ChildItem -Recurse -Filter *.ts src',
  'ls -la',
  'Test-Path src/app.ts',
  'node --version'
])('runs without asking: %s', (command) => expect(isSafe(folder, command)).toBe(true))

test.each([
  // Changes something.
  'git branch new',
  'git branch -D old',
  'git push',
  'git diff --output=x',
  'git diff --outpu=x',
  'git log --ext-diff',
  'git -c core.pager=calc log',
  // Looks outside the project.
  'ls ..',
  'ls src/../..',
  'dir C:\\Users',
  'dir \\\\server\\share',
  'ls ~',
  'ls Env:',
  'ls -Path:..',
  'git diff --no-index a b',
  'git diff ../a b',
  'git diff C:/a b',
  // More than one plain command.
  'ls | Remove-Item',
  'ls > x',
  'ls $HOME',
  'ls (Remove-Item x)',
  'ls & calc',
  'ls\nRemove-Item x',
  'git log "--output=x"',
  'git log “--output=x”',
  'git log –-output=x',
  // Not on the list.
  'Get-Content .env',
  'node build.js',
  'node --version x',
  'lsx',
  'git statusx',
  ''
])('asks: %s', (command) => expect(isSafe(folder, command)).toBe(false))

test('several in a row, also with ones the user allowed, but nothing else in between', () => {
  expect(isAllowed(folder, 'git status; git log -3 2>&1 | Select-Object -First 20')).toBe(true)
  expect(isAllowed(folder, 'git status; Remove-Item x')).toBe(false)
})

test.each(['[core]\n\tfsmonitor = calc', '[core] fsmonitor = calc', '[filter "x"]\n clean = calc', '[diff "a=b"] textconv = calc', '[include]\npath = x'])(
  'Git settings that can start a program make Git ask: %s',
  (setting) => {
    appendFileSync(join(folder, '.git', 'config'), `\n${setting}\n`)
    expect([isSafe(folder, 'git status'), isSafe(folder, 'ls')]).toEqual([false, true])
  }
)

test('an ordinary remote and branch in the Git settings are fine, also from a folder inside', () => {
  appendFileSync(
    join(folder, '.git', 'config'),
    '\n[remote "origin"]\n\turl = https://example.com/path/command.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n'
  )
  mkdirSync(join(folder, 'src'))
  expect(isSafe(join(folder, 'src'), 'git status')).toBe(true)
})

test('a folder made to look like a repository asks', () => {
  mkdirSync(join(folder, 'bare'))
  writeFileSync(join(folder, 'bare', 'HEAD'), 'ref: refs/heads/main')
  expect(isSafe(join(folder, 'bare'), 'git status')).toBe(false)
})

test("the agent cannot change Git's own files", async () => {
  for (const path of ['.git/config', '.GIT\\config', 'sub/.git/hooks/x', '.git./config', '.git::$INDEX_ALLOCATION/config', 'GIT~1/config'])
    await expect(changeable(folder, path), path).rejects.toThrow('belongs to Git')
  symlinkSync(join(folder, '.git'), join(folder, 'link'), 'junction')
  await expect(changeable(folder, 'link/config')).rejects.toThrow('belongs to Git')
  await expect(changeable(folder, 'link/hooks/new/x')).rejects.toThrow('belongs to Git')
  for (const path of ['.gitignore', '.github/workflows/test.yml', 'src/git.ts']) expect(existsSync(await changeable(folder, path))).toBe(false)
})
