import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { bringAlong } from '../src/main/store-data'

vi.mock('electron', () => ({ app: {}, dialog: {} }))

let root: string
const from = (...path: string[]): string => join(root, 'old', ...path)
const to = (...path: string[]): string => join(root, '.gareel', ...path)
const save = (path: string, text = path): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'gareel-é中-'))))
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('brings chats, settings and sign-ins along, without caches', () => {
  save(from('chats', 'a.json'), 'chat')
  save(from('files', 'a', 'attached', 'résumé 中.docx'), 'word')
  save(from('skills', 'cache', 'SKILL.md'), 'skill')
  save(from('Local State'), 'key')
  save(from('Partitions', 'gareel-browser', 'Network', 'Cookies'), 'cookies')
  save(from('Partitions', 'gareel-browser', 'Cache', 'x'))
  save(from('Cache', 'x'))
  save(from('worktrees.json'))
  bringAlong(from(), to())
  expect(readFileSync(to('chats', 'a.json'), 'utf8')).toBe('chat')
  expect(readFileSync(to('files', 'a', 'attached', 'résumé 中.docx'), 'utf8')).toBe('word')
  expect(readFileSync(to('skills', 'cache', 'SKILL.md'), 'utf8')).toBe('skill')
  expect(readFileSync(to('Partitions', 'gareel-browser', 'Network', 'Cookies'), 'utf8')).toBe('cookies')
  expect(readdirSync(to()).sort()).toEqual(['Local State', 'Partitions', 'chats', 'files', 'skills'])
  expect(readdirSync(to('Partitions', 'gareel-browser'))).toEqual(['Network'])
  expect(existsSync(from('chats', 'a.json'))).toBe(true)
})

test('copies only once', () => {
  save(from('MEMORY.md'), 'old')
  save(to('MEMORY.md'), 'new')
  bringAlong(from(), to())
  expect(readFileSync(to('MEMORY.md'), 'utf8')).toBe('new')
})

test('starts empty without the other version', () => {
  bringAlong(from(), to())
  expect(readdirSync(to())).toEqual([])
})

test('waits for the other version to close', () => {
  save(from('chats', 'a.json'))
  save(from('lockfile'))
  expect(() => bringAlong(from(), to())).toThrow('open')
  expect(existsSync(to())).toBe(false)
})

test('leaves nothing behind when it fails', () => {
  save(from('chats', 'a.json'))
  save(join(root, 'file'))
  expect(() => bringAlong(from(), join(root, 'file', '.gareel'))).toThrow()
  expect(readdirSync(root).sort()).toEqual(['file', 'old'])
})
