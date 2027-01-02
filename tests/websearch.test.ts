import { beforeEach, expect, test, vi } from 'vitest'
import { webTools } from '../src/main/web'

// Stand in for both services: they note the key they got, and answer or fail.
let keys: (string | undefined)[]
let problem: string
const answer = (key?: string): void => {
  keys.push(key)
  if (problem) throw new Error(problem)
}
vi.mock('@ai-sdk/mcp', () => ({
  createMCPClient: async ({ transport }: any) => ({
    callTool: async () => (answer(transport.headers['x-api-key']), { content: [{ type: 'text', text: 'from Exa' }] }),
    close: async () => {}
  })
}))
vi.stubGlobal('fetch', async (_url: string, { headers }: any) => {
  answer(headers.authorization?.replace('Bearer ', ''))
  return Response.json({ results: [{ title: 'from Tavily', url: 'https://a.test/', content: '' }] })
})
const search = (provider: 'exa' | 'tavily', key = '') => (webTools([], { provider, key }, true).tools.web_search as any).execute({ query: 'news' })
beforeEach(() => {
  keys = []
  problem = ''
})

test('searches with the chosen service, with or without a key', async () => {
  expect(await search('exa')).toContain('from Exa')
  expect(await search('exa', 'own')).toContain('from Exa')
  expect(await search('tavily')).toContain('from Tavily')
  expect(await search('tavily', 'own')).toContain('from Tavily')
  expect(keys).toEqual([undefined, 'own', undefined, 'own'])
})

test('says what to do at the limit, and passes on any other error', async () => {
  problem = 'HTTP 429'
  await expect(search('exa')).rejects.toThrow('free search limit of Exa is reached. In Settings > Web search the user can switch to Tavily or add a key.')
  await expect(search('tavily', 'own')).rejects.toThrow('The search limit of Tavily is reached. In Settings > Web search the user can switch to Exa.')
  problem = 'Invalid API key'
  await expect(search('exa', 'own')).rejects.toThrow('Invalid API key')
})

test('reads the limit and other refusals of Tavily', async () => {
  const refuse = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => Response.json(body, { status }))
  refuse(429, { error: { code: 'daily_cap', message: 'Out of searches' } })
  await expect(search('tavily')).rejects.toThrow('free search limit of Tavily is reached')
  refuse(432, { detail: { error: "This request exceeds your plan's set usage limit." } })
  await expect(search('tavily', 'own')).rejects.toThrow('The search limit of Tavily is reached')
  refuse(401, { detail: { error: 'Unauthorized: missing or invalid API key.' } })
  await expect(search('tavily', 'own')).rejects.toThrow('Tavily could not search (401). Unauthorized: missing or invalid API key.')
})
