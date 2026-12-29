import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let data = ''
vi.mock('electron', () => ({ app: { getPath: () => data } }))
const { allowCommand, isAllowed, removeRule, ruleFor, rulesFor } = await import('../src/main/allowed')

beforeEach(() => void (data = mkdtempSync(join(tmpdir(), 'gareel-test-'))))
afterEach(() => rmSync(data, { recursive: true, force: true }))

test.each([
  ['npm test -- --watch=false', 'npm test', true],
  ['npm run build', 'npm run build', true],
  ['git log --oneline -5', 'git log', true],
  ['npm test 2>&1 | Select-Object -Last 20', 'npm test', true],
  // Installing, deleting, running scripts and publishing are only ever offered exactly.
  ['npm install left-pad', 'npm install left-pad', false],
  ['Remove-Item old.txt', 'Remove-Item old.txt', false],
  ['node build.js', 'node build.js', false],
  ['git push', 'git push', false],
  // So is anything with more than one command in it.
  ['npm test; Remove-Item x', 'npm test; Remove-Item x', false]
])('%s', (command, start, wide) => expect(ruleFor(command)).toEqual({ command: start, wide }))

test('allowed in Docker is not allowed on the computer itself, nor the other way round', () => {
  allowCommand('C:\\work\\app', 'npm test', true)
  allowCommand('C:\\work\\app', 'npm run build')
  expect([isAllowed('C:\\work\\app', 'npm test', true), isAllowed('C:\\work\\app', 'npm test')]).toEqual([true, false])
  expect([isAllowed('C:\\work\\app', 'npm run build', true), isAllowed('C:\\work\\app', 'npm run build')]).toEqual([false, true])
})

test('variations of an allowed command run without asking, in that project only', () => {
  allowCommand('C:\\work\\app', 'npm test')
  allowCommand('C:\\work\\app', 'npm run typecheck')
  for (const command of ['npm test', 'npm test -- login', 'npm test 2>&1 | Select-Object -First 50', 'npm run typecheck; npm test'])
    expect(isAllowed('C:\\work\\app', command), command).toBe(true)
  expect(isAllowed('C:\\work\\other', 'npm test')).toBe(false)
})

test('nothing can be hidden behind an allowed command', () => {
  allowCommand('C:\\work', 'npm test')
  for (const command of [
    'npm test; Remove-Item x',
    'npm test\nRemove-Item x',
    'npm test | Out-File x',
    'npm test > x',
    'npm test (Remove-Item x)',
    'npm test $(Remove-Item x)',
    'npm test "$(Remove-Item x)"',
    'npm test & calc',
    'npm test `\nRemove-Item x',
    'npm test | Select-Object -Last 5; Remove-Item x',
    'npm testing',
    'npm test:evil'
  ])
    expect(isAllowed('C:\\work', command), command).toBe(false)
})

test('an exact command does not cover a variation, and a removed one asks again', () => {
  const [rule] = allowCommand('C:\\work', 'npm install left-pad')
  expect(isAllowed('C:\\work', 'npm install left-pad')).toBe(true)
  expect(isAllowed('C:\\work', 'npm install left-pad evil')).toBe(false)
  expect(removeRule('C:\\work', rule)).toEqual([])
  expect(isAllowed('C:\\work', 'npm install left-pad')).toBe(false)
})

test('a damaged list allows nothing', () => {
  writeFileSync(join(data, 'allowed-commands.json'), '{"c:')
  expect(rulesFor('C:\\work')).toEqual([])
})
