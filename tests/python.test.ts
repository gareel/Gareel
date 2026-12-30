import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '', getLocale: () => 'en', getAppPath: () => '.' } }))
const runPython = vi.fn()
vi.mock('../src/main/python', () => ({ runPython }))
const { fileTools } = await import('../src/main/tools')

let base = ''
let tools: any
// The files the code gets, and what the model is told.
async function run(input: object, error?: string): Promise<{ given: string[]; message: string }> {
  runPython.mockResolvedValueOnce({ output: '', error, files: [] })
  const { message } = await tools.run_python.execute(input, { toolCallId: 'a' })
  return { given: runPython.mock.lastCall![0].files.map((file: any) => file.path), message }
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'gareel-python-'))
  await mkdir(join(base, 'folder', 'data'), { recursive: true })
  await writeFile(join(base, 'folder', 'data', 'orders.csv'), 'a')
  await writeFile(join(base, 'folder', 'other.csv'), 'b')
  await writeFile(join(base, 'secret.csv'), 'c')
  tools = fileTools(join(base, 'folder'), async () => {})
})
afterAll(() => rm(base, { recursive: true, force: true }))

test('Python gets the folder files its code names, once, and none from outside', async () => {
  expect((await run({ code: `open("data/orders.csv")` })).given).toEqual(['data/orders.csv'])
  expect((await run({ code: `open('./data/orders.csv')`, files: ['data/orders.csv'] })).given).toEqual(['data/orders.csv'])
  expect((await run({ code: `open('data/orders.csv')`, files: ['other.csv'] })).given).toEqual(['other.csv', 'data/orders.csv'])
  expect((await run({ code: `open('../secret.csv'); x = 'data'; open('new.csv', 'w')` })).given).toEqual([])
})

test('a file that is not there: the model hears which ones are', async () => {
  const { message } = await run({ code: `open('x.csv'); open('other.csv')` }, "FileNotFoundError: [Errno 44] No such file or directory: 'x.csv'")
  expect(message).toContain('these folder files: other.csv')
  expect((await run({ code: '1/0' }, 'ZeroDivisionError')).message).not.toContain('folder files')
})
