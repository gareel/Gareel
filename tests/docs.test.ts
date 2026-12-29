import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { examples, services } from '../src/renderer/src/start'

const page = readFileSync('docs/src/content/docs/getting-started.md', 'utf8').replaceAll('\r\n', '\n')
const guide = page.slice(page.indexOf('## Connect a model'), page.indexOf('## Chat or Code'))
const folder = 'src/renderer/src/'
const app = readdirSync(folder)
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => readFileSync(folder + name, 'utf8'))
  .join('\n')

test('Getting started names every provider and example a new user can choose', () => {
  for (const { name } of services) expect(guide).toContain(`**${name}**`)
  for (const { label } of examples) expect(guide).toContain(`**${label}**`)
})

test('every button and field that Getting started names exists in the app', () => {
  const headings = [...guide.matchAll(/^##+ (?!Try an example)(.+)$/gm)].map((match) => match[1])
  const names = [...guide.matchAll(/\*\*(.+?)\*\*/g)].map((match) => match[1])
  expect(headings).toHaveLength(3)
  expect(names.length).toBeGreaterThan(15)
  // As a whole text in the window's code, not as part of a longer word.
  const missing = [...headings, ...names].filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(app))
  expect(missing).toEqual([])
})
