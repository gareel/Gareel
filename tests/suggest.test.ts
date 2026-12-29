import { expect, test } from 'vitest'
import { askedFor, best, commandIn, mention } from '../src/renderer/src/suggest'

const at = (text: string) => askedFor(text, text.length)

test('@ asks for a file anywhere, / for a skill only at the start', () => {
  expect(at('Look at @src/a')).toEqual({ kind: 'file', query: 'src/a', start: 8 })
  expect(at('@')).toEqual({ kind: 'file', query: '', start: 0 })
  expect(at('/rel')).toEqual({ kind: 'skill', query: 'rel', start: 0 })
  for (const text of ['mail me@site', 'and/or', 'see /rel', '@a done', '/rel now', '']) expect(at(text), text).toBeNull()
  // Where the cursor is counts, not the end of the text.
  expect(askedFor('@ap and more', 3)?.query).toBe('ap')
})

test('the best names come first', () => {
  const files = ['docs/apple/readme.md', 'src/map.ts', 'src/deep/down/app.ts', 'src/app.ts', 'x.md']
  expect(best(files, (file) => file, 'ap')).toEqual(['src/app.ts', 'src/deep/down/app.ts', 'src/map.ts', 'docs/apple/readme.md'])
  expect(best(files, (file) => file, 'src/app')).toEqual(['src/app.ts'])
  expect(best(files, (file) => file, '', 2)).toHaveLength(2)
})

test('a message that is a command, and one that only looks like it', () => {
  expect(commandIn('/clear ')).toEqual({ name: 'clear', text: '' })
  expect(commandIn('/plan')).toEqual({ name: 'plan', text: '' })
  expect(commandIn('/plan add a login\npage')).toEqual({ name: 'plan', text: 'add a login\npage' })
  expect(commandIn('/feedback the timer jumps')).toEqual({ name: 'feedback', text: 'the timer jumps' })
  for (const text of ['/clear the table', '/planning', '/release-notes', 'then /compact']) expect(commandIn(text), text).toBeNull()
})

test('a path with spaces is quoted', () => expect([mention('a.ts'), mention('my notes.md')]).toEqual(['@a.ts', '@"my notes.md"']))
