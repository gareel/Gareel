import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let folder = ''
vi.mock('electron', () => ({
  app: { getPath: () => folder },
  shell: {},
  safeStorage: { encryptString: (text: string) => Buffer.from(text), decryptString: (data: Buffer) => data.toString() }
}))
const { addConnector, allowTool, changeConnector, listConnectors } = await import('../src/main/connectors')

beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'gareel-test-'))))
afterEach(() => rmSync(folder, { recursive: true, force: true }))

test('"Always allow" covers one action of one connector, and goes when it is taken back or the connector is removed', () => {
  const add = (name: string) => addConnector({ name, url: 'https://example.com/mcp' }).at(-1)!.id
  const allowed = () => listConnectors().map((item) => item.allowed)
  const first = add('My Tasks')
  add('Mail')
  allowTool('my_tasks__create__item')
  allowTool('my_tasks__create__item')
  expect(allowed()).toEqual([['create__item'], []])
  changeConnector({ id: first, askAgain: 'create__item' })
  expect(allowed()).toEqual([[], []])
  allowTool('my_tasks__list')
  changeConnector({ id: first, remove: true })
  expect(() => allowTool('my_tasks__list')).toThrow('removed')
  // Added again, it asks again.
  const second = add('My Tasks')
  expect(allowed()).toEqual([[], []])
  changeConnector({ id: second, enabled: false })
  expect(() => allowTool('my_tasks__list')).toThrow('off')
  // Two with one name: it is not clear which one the user means.
  add('Mail')
  expect(() => allowTool('mail__send')).toThrow('same name')
})
