import { shell } from 'electron'
import { calculatePKCECodeChallenge, randomPKCECodeVerifier, randomState } from 'openid-client'
import { listModels } from './models'
import { addSignedIn } from './settings'
import { signInWithBrowser } from './sign-in'

// Sign in with OpenRouter: it makes an API key for Gareel in the user's own account, so they need not copy one.
// From then on it is a provider like any other. https://openrouter.ai/docs/guides/overview/auth/oauth

const SITE = 'https://openrouter.ai'
const API = `${SITE}/api/v1`
// A new user starts with a free model that can use tools, as OpenRouter lists hundreds and the paid ones need credits.
// The second is OpenRouter's own choice among its free models, for when the first is gone.
const FREE = 'z-ai/glm-5.3:free'
const ANY_FREE = 'openrouter/free'

export async function signInToOpenRouter(): Promise<void> {
  const verifier = randomPKCECodeVerifier()
  // Part of the address the browser comes back to, so only an answer to this sign-in is taken.
  const path = `/openrouter/${randomState()}`
  await signInWithBrowser({
    start: async (origin) => {
      const url = new URL('/auth', SITE)
      url.search = new URLSearchParams({
        // OpenRouter promises any port for this name, not for 127.0.0.1.
        callback_url: origin.replace('127.0.0.1', 'localhost') + path,
        code_challenge: await calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        key_label: 'Gareel'
      }).toString()
      await shell.openExternal(url.href)
    },
    isOurs: (url) => url.pathname === path,
    finish: async (url) => {
      const code = url.searchParams.get('code')
      if (!code) throw new Error('You did not give Gareel permission, so nothing was added.')
      const response = await fetch(`${API}/auth/keys`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
      }).catch(() => {
        throw new Error('Could not reach OpenRouter. Check your connection and try again.')
      })
      const key = response.ok ? (await response.json()).key : undefined
      if (!key) throw new Error(`OpenRouter did not complete the sign-in (${response.status}). Try again.`)
      // The key is there already: a list that fails does not undo the sign-in.
      const models = await listModels({ type: 'compatible', baseURL: API, apiKey: key }).catch(() => [])
      addSignedIn({ type: 'compatible', name: 'OpenRouter', baseURL: API, model: models.some((model) => model.id === FREE) ? FREE : ANY_FREE }, key)
    }
  })
}
