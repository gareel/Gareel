import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '', getLocale: () => 'en', getAppPath: () => '.' },
  BrowserWindow: class {},
  session: {},
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  ipcMain: { on() {}, handle() {} }
}))
const { fileTools } = await import('../src/main/tools')

let base = ''
let tools: any
const run = (name: string, input: object, abortSignal?: AbortSignal): Promise<string> => tools[name].execute(input, { abortSignal })

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'gareel-search-'))
  const root = join(base, 'folder')
  await mkdir(join(root, 'many'), { recursive: true })
  await mkdir(join(root, 'node_modules'))
  await mkdir(join(base, 'outside'))
  await Promise.all(Array.from({ length: 700 }, (_, i) => writeFile(join(root, 'many', `f${String(i).padStart(3, '0')}.txt`), i === 650 ? 'needle' : 'hay')))
  await writeFile(join(root, 'big.csv'), 'needle\n' + 'x'.repeat(1_100_000))
  await writeFile(join(root, 'node_modules', 'a.txt'), 'needle')
  await writeFile(join(base, 'outside', 'secret.txt'), 'needle')
  await symlink(join(base, 'outside'), join(root, 'link'), 'junction')
  tools = fileTools(root, async () => {})
})
afterAll(() => rm(base, { recursive: true, force: true }))

test('grep searches every file, also a large one', async () => {
  const result = await run('grep', { pattern: 'needle' })
  expect(result).toBe('big.csv:1:needle\nmany/f650.txt:1:needle')
  expect(await run('grep', { pattern: 'needle', glob: 'many/f0*' })).toBe('No matches')
})

test('list says how many files it left out', async () => {
  const lines = (await run('list', { pattern: 'many/*' })).split('\n')
  expect(lines).toHaveLength(501)
  expect(lines.at(-1)).toBe('[200 more files, use a narrower pattern]')
  expect(await run('list', { pattern: '*.nothing' })).toBe('No files match')
})

test('nothing outside the folder shows, also not through a link', async () => {
  for (const pattern of ['link/*', '../outside/*', '**/secret.txt']) expect(await run('list', { pattern }), pattern).toBe('No files match')
  expect(await run('grep', { pattern: 'needle', glob: 'link/*' })).toBe('No matches')
})

test('a glob counts from the folder', async () => {
  expect(await run('list', { pattern: '*.txt' })).toMatch(/^Not directly in the folder, but deeper:\nmany\/f000.txt\n/)
  for (const pattern of ['**/f650.txt', './many/f650.txt', 'many\\f650.txt', 'MANY/f650.*', '{many,other}/f65[0].txt'])
    expect(await run('list', { pattern }), pattern).toBe('many/f650.txt')
})

test('grep takes the regular expressions JavaScript knows', async () => {
  await writeFile(join(base, 'folder', 'code.ts'), 'const café = "a/b"\r\n  const other = 1\r\n\r\nconst other = 1\r\n')
  const lines = async (pattern: string, ignoreCase = false) =>
    (await run('grep', { pattern, ignoreCase, glob: 'code.ts' })).match(/(?<=^code\.ts:)\d+/gm)?.join() ?? ''
  expect(await lines('other = 1$')).toBe('2,4')
  expect(await lines('(?<=const )o')).toBe('2,4')
  expect(await lines('a\\/b')).toBe('1')
  expect(await lines('(o)\\w+ = \\d')).toBe('2,4')
  expect(await lines('CAFÉ', true)).toBe('1')
  expect(await lines('-x')).toBe('')
  await expect(run('grep', { pattern: '(' })).rejects.toThrow('regular expression')
})

test('grep stops at 200 matches, and leaves out binary files', async () => {
  expect((await run('grep', { pattern: 'hay' })).split('\n').slice(-1)).toEqual(['[stopped at 200 matches]'])
  await writeFile(join(base, 'folder', 'a.bin'), Buffer.from('\0\0binary-word\n'))
  expect(await run('grep', { pattern: 'binary-word' })).toBe('No matches')
})

test('Stop ends a search', async () => {
  await expect(run('grep', { pattern: 'needle' }, AbortSignal.abort())).rejects.toThrow()
})

test('list shows folders, and where a file is that is not at the top', async () => {
  expect((await run('list', { pattern: '*' })).split('\n')).toEqual(expect.arrayContaining(['many/', 'big.csv']))
  expect(await run('list', { pattern: '*' })).not.toMatch(/node_modules|link|secret/)
  expect(await run('list', { pattern: 'many' })).toBe('many/')
  expect(await run('list', { pattern: './many/' })).toBe('many/')
  expect(await run('list', { pattern: 'f650.txt' })).toBe('Not directly in the folder, but deeper:\nmany/f650.txt')
  expect(await run('list', { pattern: 'F65?.txt' })).toContain('many/f651.txt')
  expect(await run('list', { pattern: 'secret.txt' })).toBe('No files match')
  expect(await run('list', { pattern: '../*' })).not.toMatch(/outside|secret/)
  expect(await run('list', { pattern: '**/*.csv' })).toBe('big.csv')
})
