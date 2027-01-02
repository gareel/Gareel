import { expect, test } from 'vitest'
import { frontMatter } from '../src/main/front-matter'

const skill = (fields: string): ((key: string) => string) => frontMatter(`---\n${fields}\n---\n\nname: not this one\n`)

test('reads a description on one line, quoted, or over several lines', () => {
  expect(skill('name: a\ndescription: Short text.')('description')).toBe('Short text.')
  expect(skill('name: a\ndescription: "Use when: always"')('description')).toBe('Use when: always')
  expect(skill('name: a\ndescription: |\n  First line\n  second line.\nlicense: MIT')('description')).toBe('First line second line.')
  expect(skill('name: a\r\ndescription: >\r\n  First line\r\n  second line.')('description')).toBe('First line second line.')
})

test('reads fields that are not valid YAML line by line', () => {
  const field = skill('name: notes\ndescription: Writes notes. Use when: asked')
  expect(field('name')).toBe('notes')
  expect(field('description')).toBe('Writes notes. Use when: asked')
})

test('gives nothing for a missing field or no front matter', () => {
  expect(skill('license: MIT')('name')).toBe('')
  expect(skill('name:')('name')).toBe('')
  expect(frontMatter('name: a')('name')).toBe('')
})
