import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let folder = ''
vi.mock('electron', () => ({ app: { getPath: () => folder } }))
const { chatFile, closeOpenCalls, findChats, hasTitle, listChats, loadChat, renameChat, saveChat, searchChats } = await import('../src/main/chats')
const { writeSafely } = await import('../src/main/save')

const said = (role: string, text: string) => ({ id: text, role, parts: [{ type: 'text', text }] })

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'gareel-test-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

test('a damaged chat file is left out of the list and search, and left on disk', () => {
  saveChat('good', { messages: [said('user', 'find the invoice')] })
  writeFileSync(chatFile('half'), '{"id":"half","messages":[{"ro')
  writeFileSync(chatFile('odd'), '{}')
  expect(listChats().map((chat) => chat.id)).toEqual(['good'])
  expect(searchChats('invoice', '')).toContain('find the invoice')
  expect(readFileSync(chatFile('half'), 'utf8')).toBe('{"id":"half","messages":[{"ro')
})

test('a failed save keeps the previous version and leaves no temporary file', () => {
  const path = join(folder, 'a.json')
  writeSafely(path, 'one')
  // A folder cannot be replaced by a file, so this save fails at its last step.
  const blocked = join(folder, 'blocked')
  mkdirSync(blocked)
  writeFileSync(join(blocked, 'file'), '')
  expect(() => writeSafely(blocked, 'two')).toThrow()
  writeSafely(path, 'three')
  expect(readFileSync(path, 'utf8')).toBe('three')
  expect(readdirSync(folder).filter((name) => name.endsWith('.tmp'))).toEqual([])
})

test('saving settings keeps the messages, and does not create a chat that never started', () => {
  saveChat('a', { messages: [said('user', 'hello')], folder: 'C:\\work' })
  saveChat('a', { allowEdits: true })
  expect(loadChat('a')).toMatchObject({ title: 'hello', folder: 'C:\\work', allowEdits: true, messages: [{ role: 'user' }] })
  saveChat('b', { allowEdits: true })
  expect(listChats()).toHaveLength(1)
})

test('a name given later stays, and is not given to a deleted chat', () => {
  saveChat('a', { messages: [said('user', 'hello')] })
  renameChat('a', 'Greeting')
  saveChat('a', { messages: [said('user', 'something else')] })
  expect(loadChat('a').title).toBe('Greeting')
  renameChat('gone', 'Ghost')
  expect(listChats()).toHaveLength(1)
})

test('a chat that asked for approval shows as waiting', () => {
  const asks = { id: 'r', role: 'assistant', parts: [{ type: 'tool-write', toolCallId: '1', state: 'approval-requested' }] }
  saveChat('a', { messages: [said('user', 'hello'), asks] })
  expect(listChats()[0].waiting).toBe(true)
})

test('calls left open by a stopped reply get a result; a reply about to continue keeps its approvals', () => {
  const reply = {
    id: 'r',
    role: 'assistant',
    parts: [
      { type: 'tool-write', toolCallId: '1', state: 'approval-responded', approval: { id: 'x', approved: true }, input: {} },
      { type: 'tool-read', toolCallId: '2', state: 'output-available', output: 'text' }
    ]
  }
  expect(closeOpenCalls([said('user', 'go'), reply])[1]).toBe(reply)
  const [, closed] = closeOpenCalls([said('user', 'go'), reply, said('user', 'Continue')])
  expect(closed.parts[0]).toMatchObject({ state: 'output-error', toolCallId: '1' })
  expect(closed.parts[0].approval).toBeUndefined()
  expect(closed.parts[1]).toBe(reply.parts[1])
})

test('an emptied chat stays in the list, and is named again by its next message', () => {
  saveChat('a', { folder: 'C:\\work', messages: [said('user', 'first')] })
  saveChat('a', { title: '', messages: [] })
  expect(listChats()).toMatchObject([{ id: 'a', title: 'New chat', folder: 'C:\\work' }])
  expect([hasTitle('a'), hasTitle('unknown')]).toEqual([false, false])
  saveChat('a', { messages: [said('user', 'second')] })
  expect(loadChat('a').title).toBe('second')
  expect(hasTitle('a')).toBe(true)
})

test('the user finds a chat by words in its title and one message together', () => {
  saveChat('a', { title: 'Invoices 2026', messages: [said('user', 'x'.repeat(200) + ' put them in a\nspreadsheet')] })
  saveChat('b', { title: 'Garden', messages: [said('user', 'when to plant tulips'), said('assistant', 'In autumn.')] })
  const ids = (query: string) => findChats(query).map((hit) => hit.id)
  expect(ids('')).toHaveLength(2)
  expect(ids('INVOICES')).toEqual(['a'])
  expect(findChats('invoices')[0].snippet).toBe('')
  expect(ids('invoices spreadsheet')).toEqual(['a'])
  expect(findChats('spreadsheet')[0].snippet).toMatch(/^…x.* in a spreadsheet$/)
  // Words from two different messages do not belong together.
  expect(ids('tulips autumn')).toEqual([])
  expect(ids('nothing')).toEqual([])
})
