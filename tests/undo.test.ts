import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const data = mkdtempSync(join(tmpdir(), 'gareel data '))
vi.mock('electron', () => ({ app: { getPath: () => data } }))
const { chatChanges, keepChanges, keepCopy, undo } = await import('../src/main/undo')

let folder = ''
let count = 0
const at = (path: string): string => join(folder, path)
const put = (path: string, text: string | Buffer): void => writeFileSync(at(path), text)
const text = (path: string): string | null => (existsSync(at(path)) ? readFileSync(at(path), 'latin1') : null)
// A command, as run_command wraps it.
async function command(work: () => unknown, chat = 'chat', id = `call-${++count}`) {
  const done = await keepChanges(chat)(folder, id)
  await work()
  return { id, ...(await done()) }
}

beforeEach(() => {
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'gareel undo ')))
  mkdirSync(at('src'))
  put('src/a.txt', 'one\r\ntwo\n')
  put('src/gone é.txt', 'bye')
  put('.gitignore', 'ignored/\n')
  put('.gitattributes', '* text=auto eol=lf\n')
  mkdirSync(at('ignored'))
  put('ignored/mine.txt', 'mine')
})
afterEach(() => {
  rmSync(folder, { recursive: true, force: true })
  rmSync(join(data, 'undo'), { recursive: true, force: true })
})

test('puts back what a command changed, made and deleted, byte for byte', async () => {
  const run = await command(() => {
    put('src/a.txt', 'changed')
    rmSync(at('src/gone é.txt'))
    mkdirSync(at('out'))
    put('out/new [1].bin', Buffer.from([0, 255, 13, 10]))
    put('ignored/other.txt', 'x')
  })
  expect(run.changed.sort()).toEqual(['out/new [1].bin', 'src/a.txt', 'src/gone é.txt'])
  expect(run.notKept).toBeUndefined()
  expect(await chatChanges('chat')).toHaveLength(3)
  undo('chat', [run.id])
  expect([text('src/a.txt'), readFileSync(at('src/gone é.txt'), 'utf8'), text('out/new [1].bin'), text('ignored/other.txt')]).toEqual([
    'one\r\ntwo\n',
    'bye',
    null,
    'x'
  ])
  expect(await chatChanges('chat')).toEqual([])
  // A folder without a repository does not get one.
  expect(existsSync(at('.git'))).toBe(false)
}, 30_000)

test('undoes several steps at once, or none of them', async () => {
  const first = await command(() => put('src/a.txt', '1'))
  await keepCopy('chat')(at('src/a.txt'), '2', 'edit')
  put('src/a.txt', '2')
  const last = await command(() => (put('src/a.txt', '3'), put('src/b.txt', 'b')))
  expect(() => undo('chat', [first.id])).toThrow('has changed since')
  put('src/b.txt', 'edited by the user')
  expect(() => undo('chat', [last.id, 'edit', first.id])).toThrow('b.txt has changed since')
  expect(text('src/a.txt')).toBe('3')
  put('src/b.txt', 'b')
  undo('chat', [last.id, 'edit', first.id])
  expect([text('src/a.txt'), text('src/b.txt')]).toEqual(['one\r\ntwo\n', null])
}, 30_000)

test('never deletes files that were there before the command', async () => {
  // Older than the command, but new to Git once they are no longer ignored.
  await new Promise((resolve) => setTimeout(resolve, 1200))
  put('big.bin', Buffer.alloc(5_000_001))
  const run = await command(() => put('.gitignore', ''))
  expect(run.changed).toEqual(['.gitignore'])
  expect(run.notKept).toContain('1 file')
  undo('chat', [run.id])
  expect([text('ignored/mine.txt'), text('big.bin')?.length]).toEqual(['mine', 5_000_001])
}, 30_000)

test('leaves out what Gareel itself wrote meanwhile, and what two commands both saw is undone once', async () => {
  const run = await command(async () => {
    await keepCopy('other')(at('src/a.txt'), 'edit', 'edit')
    put('src/a.txt', 'edit')
  })
  expect(run.changed).toEqual([])
  const [one, two] = await Promise.all([command(() => put('src/x.txt', 'x')), command(() => put('src/y.txt', 'y'))])
  undo('chat', [two.id, one.id])
  expect([text('src/a.txt'), text('src/x.txt'), text('src/y.txt')]).toEqual(['edit', null, null])
}, 30_000)

test('says so when a command changed too many files', async () => {
  const run = await command(() => {
    for (let i = 0; i < 301; i++) put(`src/${i}.txt`, `${i}`)
  })
  expect(run).toMatchObject({ changed: [], notKept: expect.stringContaining('301 files') })
}, 30_000)

test('does not write through a link that a command put in place of a folder', async () => {
  const outside = realpathSync.native(mkdtempSync(join(tmpdir(), 'gareel outside ')))
  const run = await command(() => {
    rmSync(at('src'), { recursive: true })
    symlinkSync(outside, at('src'), 'junction')
  })
  expect(() => undo('chat', [run.id])).toThrow('link')
  expect(existsSync(join(outside, 'a.txt'))).toBe(false)
}, 30_000)

test('works in a repository without touching it', async () => {
  execFileSync('git', ['init', '-q'], { cwd: folder })
  const before = execFileSync('git', ['status', '--porcelain'], { cwd: folder, encoding: 'utf8' })
  const run = await command(() => put('src/a.txt', 'x'))
  undo('chat', [run.id])
  expect(execFileSync('git', ['status', '--porcelain'], { cwd: folder, encoding: 'utf8' })).toBe(before)
  expect(existsSync(at('.git/index'))).toBe(false)
}, 30_000)
