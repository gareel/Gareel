import { afterEach, expect, test, vi } from 'vitest'

// The browser: goes to OpenRouter's page and comes back to the address that page was given.
const visit = vi.fn<(url: URL) => void>()
const added = vi.fn()
const listModels = vi.fn(async () => [{ id: 'z-ai/glm-5.3:free' }])
vi.mock('electron', () => ({ shell: { openExternal: async (url: string) => visit(new URL(url)) } }))
vi.mock('../src/main/models', () => ({ listModels }))
vi.mock('../src/main/settings', () => ({ addSignedIn: added }))
const { signInToOpenRouter } = await import('../src/main/openrouter')
const { cancelSignIn } = await import('../src/main/sign-in')

const real = globalThis.fetch
const exchange = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ key: 'sk-or-test' }))
globalThis.fetch = ((url: string, init: RequestInit) =>
  String(url).startsWith('https://openrouter.ai') ? exchange(url, init) : real(url, init)) as typeof fetch
const back = (page: URL, query: string, path = '') => real(page.searchParams.get('callback_url')! + path + query).then((answer) => answer.text())
afterEach(() => vi.clearAllMocks())

test('signing in adds OpenRouter with the key it made and a free model', async () => {
  visit.mockImplementation((page) => void back(page, '?code=abc'))
  await signInToOpenRouter()
  const page = visit.mock.calls[0][0]
  expect(page.origin + page.pathname).toBe('https://openrouter.ai/auth')
  expect(page.searchParams.get('callback_url')).toMatch(/^http:\/\/localhost:\d+\/openrouter\/.{20,}$/)
  const sent = JSON.parse(String(exchange.mock.calls[0][1].body))
  expect(sent.code).toBe('abc')
  // The secret half stays here until the exchange.
  expect(page.href).not.toContain(sent.code_verifier)
  expect(added).toHaveBeenCalledWith(expect.objectContaining({ name: 'OpenRouter', model: 'z-ai/glm-5.3:free' }), 'sk-or-test')
})

test('without that model, or without a list, another free one is used', async () => {
  visit.mockImplementation((page) => void back(page, '?code=abc'))
  listModels.mockRejectedValueOnce(new Error('offline'))
  await signInToOpenRouter()
  expect(added).toHaveBeenCalledWith(expect.objectContaining({ model: 'openrouter/free' }), 'sk-or-test')
})

test('a refusal, a failed exchange and a strange visitor add nothing', async () => {
  visit.mockImplementation((page) => void back(page, '?error=access_denied'))
  await expect(signInToOpenRouter()).rejects.toThrow('did not give Gareel permission')
  exchange.mockResolvedValueOnce(new Response('', { status: 403 }))
  visit.mockImplementation((page) => void back(page, '?code=abc'))
  await expect(signInToOpenRouter()).rejects.toThrow('(403)')
  visit.mockImplementation(async (page) => {
    expect(await back(page, '?code=evil', 'x')).toContain('unknown or has expired')
    cancelSignIn()
  })
  await expect(signInToOpenRouter()).rejects.toThrow('was cancelled')
  expect(added).not.toHaveBeenCalled()
})

test('a second sign-in takes over from the first, and can still be cancelled', async () => {
  visit.mockImplementation(() => undefined)
  const first = expect(signInToOpenRouter()).rejects.toThrow('was cancelled')
  await vi.waitFor(() => expect(visit).toHaveBeenCalledTimes(1))
  const second = expect(signInToOpenRouter()).rejects.toThrow('was cancelled')
  await first
  await vi.waitFor(() => expect(visit).toHaveBeenCalledTimes(2))
  cancelSignIn()
  await second
})
