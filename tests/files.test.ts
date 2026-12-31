import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

let base = ''
vi.mock('electron', () => ({ app: { getPath: () => base, getLocale: () => 'en', getAppPath: () => '.' }, shell: {}, dialog: {} }))
const pageImages = vi.fn(async (_data: unknown, pages: number[]) => pages.map((page) => ({ mediaType: 'image/jpeg', data: String(page) })))
vi.mock('../src/main/pages', () => ({ pageImages }))
vi.mock('../src/main/python', () => ({ runPython: vi.fn() }))
const { attachedDir, fileInfo, filesDir, keepAttached } = await import('../src/main/files')
const { fileTools } = await import('../src/main/tools')

const attach = (filename: string, text: string) => ({
  type: 'file',
  filename,
  mediaType: 'text/plain',
  url: `data:text/plain;base64,${Buffer.from(text).toString('base64')}`
})
const user = (...parts: object[]) => ({ role: 'user', parts })
let tools: any
const use = (name: string, input: object): Promise<any> => tools[name].execute(input, { toolCallId: 'a' })

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'gareel-files-'))
  keepAttached('chat', [user(attach('../../notes.txt', 'old words'))])
  tools = fileTools(filesDir('chat'), async () => {}, attachedDir('chat'), true)
})
afterAll(() => rm(base, { recursive: true, force: true }))

test('In Chat a changed attachment is a new file, and the attached one stays', async () => {
  expect(await use('read', { path: 'notes.txt' })).toBe('1\told words')
  const { message } = await use('edit', { path: 'notes.txt', edits: [{ oldText: 'old', newText: 'new' }] })
  expect(message).toContain('new file')
  expect(await readFile(join(attachedDir('chat'), 'notes.txt'), 'utf8')).toBe('old words')
  // From here on the name means the new file.
  expect(await use('read', { path: 'notes.txt' })).toBe('1\tnew words')
  expect(await fileInfo('chat', 'notes.txt')).toEqual({ size: 9 })
})

test('A file attached again later goes before the one the agent made', async () => {
  await utimes(join(filesDir('chat'), 'notes.txt'), new Date(0), new Date(0))
  keepAttached('chat', [user(attach('notes.txt', 'old words')), user(attach('notes.txt', 'sent again'))])
  expect(await use('read', { path: 'notes.txt' })).toBe('1\tsent again')
})

test('Chat makes only files that are safe to open, inside its own folder', async () => {
  await writeFile(join(base, 'secret.txt'), 'secret')
  await expect(use('read', { path: '../../secret.txt' })).rejects.toThrow('outside the folder')
  await expect(use('write', { path: '../out.txt', content: 'x' })).rejects.toThrow('outside the folder')
  for (const path of ['run.bat', 'page.html', 'a.exe', 'link.lnk'])
    await expect(use('write', { path, content: 'x' }), path).rejects.toThrow('In Chat you can make')
  await expect(use('write', { path: 'a.xlsx', content: 'x' })).rejects.toThrow('plain text')
  await expect(fileInfo('chat', '../../secret.txt')).rejects.toThrow('outside the folder')
  expect(existsSync(join(filesDir('chat'), 'run.bat'))).toBe(false)
})

// A PDF whose pages have this text; '' for a page without any.
function pdf(pages: string[]): Buffer {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'
  ]
  pages.forEach((text, i) => {
    const content = text ? `BT /F1 12 Tf 20 100 Td (${text}) Tj ET` : '0 0 50 50 re f'
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`)
    objects.push(`<</Length ${content.length}>>stream\n${content}\nendstream`)
  })
  let text = '%PDF-1.4\n'
  const places = objects.map((object, i) => {
    const at = text.length
    text += `${i + 1} 0 obj${object}endobj\n`
    return at
  })
  return Buffer.from(
    `${text}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${text.length}\n%%EOF`
  )
}

test('A scanned PDF comes as images, a few pages at a time', async () => {
  await writeFile(join(filesDir('chat'), 'scan.pdf'), pdf(Array(10).fill('')))
  const first = await use('read', { path: 'scan.pdf' })
  expect(first.images.map((image: any) => image.data)).toEqual(['1', '2', '3', '4'])
  expect(first.message).toContain('Continue with pages "5-8"')
  const last = await use('read', { path: 'scan.pdf', pages: '9-12' })
  expect(last.images).toHaveLength(2)
  expect(last.message).not.toContain('Continue')
  expect(tools.read.toModelOutput({ output: last }).value).toHaveLength(3)
  await expect(use('read', { path: 'scan.pdf', pages: '11' })).rejects.toThrow('The PDF has 10 pages')
})

test('In a PDF with both, only pages without text come as images', async () => {
  await writeFile(join(filesDir('chat'), 'both.pdf'), pdf(['Hello', '', 'Bye']))
  const text = await use('read', { path: 'both.pdf' })
  expect(text).toContain('Hello')
  expect(text).toContain('use read with pages "2"')
  const seen = await use('read', { path: 'both.pdf', pages: '1-3' })
  expect(seen.images.map((image: any) => image.data)).toEqual(['2'])
  expect(seen.message).toContain('Bye')
  expect((await stat(join(filesDir('chat'), 'both.pdf'))).size).toBeGreaterThan(0)
})
