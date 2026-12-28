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

test('grep searches every file, and names the ones it could not', async () => {
  const result = await run('grep', { pattern: 'needle' })
  expect(result).toBe('many/f650.txt:1:needle\n[not searched, larger than 1 MB: big.csv]')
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

test('Stop ends a search', async () => {
  await expect(run('grep', { pattern: 'needle' }, AbortSignal.abort())).rejects.toThrow()
})
