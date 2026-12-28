import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' }, session: {}, shell: {}, WebContentsView: class {} }))
const { allowLocalPort, browserTools } = await import('../src/main/browser')

// There is no page here, so an action that is let through fails later, on that; one that is refused says why.
test('chats take turns with the one browser pane, and never act on a page another chat opened', async () => {
  allowLocalPort(3000, true)
  const working = new Set(['a'])
  const of = (chat: string) =>
    browserTools(
      chat,
      (id) => working.has(id),
      [],
      () => true
    ).tools
  const run = (chat: string, name: string, input: object): Promise<string> =>
    (async () => (of(chat)[name].execute as any)(input, {}))().then(
      () => 'done',
      (error: Error) => error.message
    )
  const open = { url: 'http://localhost:3000' }

  expect(await run('a', 'browser_open', open)).not.toMatch(/Another chat/)
  expect(await run('b', 'browser_open', open)).toMatch(/Another chat is using/)
  expect(await run('b', 'browser_click', { ref: 'e1' })).toMatch(/Another chat has used/)
  // Once a's reply has ended, b may open its page. An approval given in a after that no longer clicks on it.
  working.clear()
  expect(await run('b', 'browser_open', open)).not.toMatch(/Another chat/)
  expect(await run('a', 'browser_click', { ref: 'e1' })).toMatch(/Another chat has used/)
})
