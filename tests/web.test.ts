import { expect, test } from 'vitest'
import { webTools } from '../src/main/web'

const user = (...parts: object[]) => ({ role: 'user', parts })
const agent = (...parts: object[]) => ({ role: 'assistant', parts })
const text = (value: string) => ({ type: 'text', text: value })
const used = (name: string, state: string, more: object = {}) => ({ type: `tool-${name}`, state, ...more })
const asks = (messages: object[], url: string, trusted = true, current: any[] = []): boolean =>
  webTools(messages, { provider: 'exa', key: '' }, trusted).approval.web_fetch({ url }, { messages: current }) === 'user-approval'

const bonus = 'https://www.ah.nl/bonus'
const question = user(text('what is in bonus at albert heijn'))
const failedSearch = agent(used('web_search', 'output-error', { errorText: 'limit' }))
const read = agent(used('web_fetch', 'output-available', { input: { url: 'https://news.test/a' }, output: 'See https://news.test/b?id=1 for more' }))

test('a plain made-up address opens while nothing from outside was read', () => {
  expect(asks([question], bonus)).toBe(false)
  expect(asks([question, failedSearch], bonus)).toBe(false)
  expect(asks([question, agent(used('todo', 'output-available', { output: 'ok' }))], bonus)).toBe(false)
})

test('an address the user sends while the reply is written opens', () => {
  const heard: string[] = []
  const web = webTools([question], { provider: 'exa', key: '' }, false, heard)
  const url = 'https://shop.test/item?id=1'
  expect(web.isKnown(url)).toBe(false)
  heard.push(`Look at ${url} too`)
  expect(web.isKnown(url)).toBe(true)
})

test('an address that can carry data asks', () => {
  for (const url of [
    'http://www.ah.nl/bonus',
    'https://www.ah.nl/bonus?q=secret',
    'https://secret@www.ah.nl/',
    'https://www.ah.nl:8443/',
    `https://www.ah.nl/${'a'.repeat(200)}`
  ])
    expect(asks([question], url), url).toBe(true)
})

test('it asks once something from outside is in the chat', () => {
  expect(asks([question, read], bonus)).toBe(true)
  expect(asks([question, agent(used('web_fetch', 'output-error', { input: { url: bonus } }))], bonus)).toBe(true)
  expect(asks([question, agent({ type: 'dynamic-tool', toolName: 'mail_read', state: 'output-available' })], bonus)).toBe(true)
  expect(asks([user(text('read this'), { type: 'file', mediaType: 'application/pdf' })], bonus)).toBe(true)
  expect(asks([question], bonus, false)).toBe(true) // In a project.
})

test('what this same reply read counts too', () => {
  const result = (toolName: string, type: string) => [
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: '1', toolName, output: { type, value: 'x' } }] }
  ]
  expect(asks([question], bonus, true, result('web_search', 'text'))).toBe(true)
  expect(asks([question], bonus, true, result('web_fetch', 'error-text'))).toBe(true)
  expect(asks([question], bonus, true, result('web_search', 'error-text'))).toBe(false)
})

test('a site the user approved stays open for plain addresses, that site only', () => {
  const approved = agent(used('web_fetch', 'output-available', { input: { url: bonus }, output: 'x', approval: { id: '1', approved: true } }))
  expect(asks([question, read, approved], 'https://www.ah.nl/folder')).toBe(false)
  expect(asks([question, read, approved], 'https://www.ah.nl/zoeken?q=secret')).toBe(true)
  expect(asks([question, read, approved], 'https://ah.nl.evil.test/folder')).toBe(true)
  expect(asks([question, read, approved], 'https://ah.nl/folder')).toBe(false) // The same site without www.
})

test('a site the user declined is refused without asking, until the next message', () => {
  const declined = agent(used('web_fetch', 'approval-responded', { input: { url: bonus }, approval: { id: '1', approved: false } }))
  const status = (messages: object[], url: string): any => webTools(messages, { provider: 'exa', key: '' }, false).approval.web_fetch({ url }, { messages: [] })
  for (const url of [bonus, 'https://ah.nl/folder', 'https://www.ah.nl/x?q=1'])
    expect(status([question, declined], url), url).toMatchObject({ type: 'denied', reason: expect.stringContaining('ah.nl') })
  expect(status([question, declined], 'https://www.jumbo.com/')).toBe('user-approval')
  expect(status([question, declined, user(text('try once more'))], bonus)).toBe('user-approval')
  expect(status([user(text(`read ${bonus}`)), declined], bonus)).toBeUndefined() // The user gave this address.
})

test('addresses from the user, a search or a page open as before', () => {
  expect(asks([question, read], 'https://news.test/b?id=1')).toBe(false)
  expect(asks([user(text('read http://shop.test/x?y=1')), read], 'http://shop.test/x?y=1')).toBe(false)
})
