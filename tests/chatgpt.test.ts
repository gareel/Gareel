import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' }, shell: {}, safeStorage: {} }))
const { meaningOf } = await import('../src/main/chatgpt')

test("OpenAI's refusals say what the user can do, and other errors stay as they are", () => {
  const code = (name: string) => JSON.stringify({ error: { code: name, message: 'x' } })
  // The chat shows its link to the usage page by these first words (see ErrorNote in Chat.tsx).
  expect(meaningOf(code('subscription_sharing_usage_limit_exceeded'), 429)).toMatch(/^Usage limit reached\./)
  expect(meaningOf(code('subscription_sharing_usage_unavailable'), 503)).toContain('Try again later')
  expect(meaningOf(code('subscription_sharing_user_not_eligible'), 403)).toContain('cannot be used in other apps')
  expect(meaningOf('{"detail":"bad"}', 401)).toContain('Sign in to ChatGPT again')
  expect(meaningOf('{"detail":"Unsupported region"}', 403)).toBe('OpenAI refused this: Unsupported region')
  expect(meaningOf(code('context_length_exceeded'), 400)).toBeUndefined()
})
