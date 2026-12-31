import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createOpenAI } from '@ai-sdk/openai'
import { APICallError, wrapLanguageModel } from 'ai'
import { shell } from 'electron'
import * as oidc from 'openid-client'
import { addChatGPT, decrypt, hostId, loadSettings, saveKey, type Provider } from './settings'

// Sign in with ChatGPT: a user's own ChatGPT plan pays for the models, through OpenAI's route for
// open-source apps (https://developers.openai.com/siwc/token-sharing-open-source). Gareel gets its own
// permission from the user in the browser, and never sees their password or their ChatGPT chats.

// Fixed, so nothing in the environment can send the tokens somewhere else.
const ISSUER = new URL('https://auth.openai.com')
const API = 'https://api.openai.com/v1'
const USE_PLAN = 'chatgpt.tokens.use.direct'
const SCOPE = `openid profile email offline_access resource.invoke ${USE_PLAN}`
// Names Gareel at the first sign-in. OpenAI then gives this user their own client id.
const NEW_CLIENT = 'dynamic_agent_client'
const SIGN_IN_TIME = 10 * 60_000

// Kept encrypted, in the place of an API key.
type Account = { clientId: string; subject: string; email: string; idToken: string; accessToken: string; refreshToken: string; expiresAt: number }

const accountOf = (provider: Provider | undefined): Account | undefined => (provider?.key ? JSON.parse(decrypt(provider.key)) : undefined)
const providerOf = (id: string | undefined): Provider | undefined => loadSettings().providers.find((item) => item.id === id && item.type === 'chatgpt')

// For the client that OpenAI gave this user, or for a new one.
async function configFor(clientId: string): Promise<oidc.Configuration> {
  const found = await oidc.discovery(ISSUER, clientId, undefined, oidc.None()).catch(() => {
    throw new Error('Could not reach OpenAI. Check your connection and try again.')
  })
  // OpenAI says its answers name the issuer, but its instructions show one without. When it is there, it is checked.
  const config = new oidc.Configuration(
    { ...(found.serverMetadata() as oidc.ServerMetadata), authorization_response_iss_parameter_supported: false },
    clientId,
    { id_token_signed_response_alg: 'RS256' },
    oidc.None()
  )
  // Also checks the signature of the ID token.
  oidc.enableNonRepudiationChecks(config)
  return config
}

const tokensOf = (tokens: oidc.TokenEndpointResponse, before?: Account) => ({
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token ?? before?.refreshToken ?? '',
  idToken: tokens.id_token ?? before?.idToken ?? '',
  expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000
})

let stopWaiting: ((reason: Error) => void) | undefined
export const cancelSignIn = (): void => stopWaiting?.(new Error('The sign-in was cancelled.'))

// Opens OpenAI's page in the browser and waits until the user comes back from it.
// id: signs in again to an account that is already there. Otherwise a new one is added.
export async function signInToChatGPT(id?: string): Promise<void> {
  cancelSignIn()
  const before = accountOf(providerOf(id))
  const config = await configFor(before?.clientId ?? NEW_CLIENT)
  const pkceCodeVerifier = oidc.randomPKCECodeVerifier()
  const expectedState = oidc.randomState()
  const expectedNonce = oidc.randomNonce()

  let server: Server | undefined
  let timer: NodeJS.Timeout | undefined
  try {
    await new Promise<void>((done, fail) => {
      stopWaiting = fail
      timer = setTimeout(() => fail(new Error('The sign-in took too long. Try again.')), SIGN_IN_TIME)
      let used = false
      server = createServer((request, response) => {
        const page = (text: string): void =>
          void response
            .writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
            .end(`<!doctype html><title>Gareel</title><p style="font:16px system-ui;margin:3rem">${text}</p>`)
        const url = new URL(request.url ?? '/', redirect)
        // Anything else on this computer can call this address too: it does not end the wait.
        if (used || url.pathname !== '/auth/callback' || url.searchParams.get('state') !== expectedState) return page('This sign-in is unknown or has expired.')
        used = true
        finish(url).then(
          () => (page('Signed in. You can close this tab and go back to Gareel.'), done()),
          (error) => (page('The sign-in failed. Go back to Gareel to see why.'), fail(error))
        )
      })
      let redirect = ''
      server.once('error', fail)
      server.listen(0, '127.0.0.1', () => {
        redirect = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/auth/callback`
        start(redirect).catch(fail)
      })
    })
  } finally {
    clearTimeout(timer)
    stopWaiting = undefined
    server?.close()
  }

  async function start(redirect: string): Promise<void> {
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirect,
      scope: SCOPE,
      resource: API,
      state: expectedState,
      nonce: expectedNonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(pkceCodeVerifier),
      code_challenge_method: 'S256',
      ext_agent_host_id: hostId(),
      ...(before ? { login_hint: before.email, ...(before.idToken ? { id_token_hint: before.idToken } : {}) } : { agent_name_hint: 'Gareel' })
    })
    await shell.openExternal(url.href)
  }

  async function finish(url: URL): Promise<void> {
    if (url.searchParams.get('error') === 'access_denied') throw new Error('You did not give Gareel permission, so nothing was added.')
    const issued = url.searchParams.get('client_id')
    const clientId = before?.clientId ?? issued
    if (!clientId || (issued && issued !== clientId)) throw new Error('OpenAI did not complete the sign-in. Try again.')
    const tokens = await oidc
      .authorizationCodeGrant(
        before ? config : await configFor(clientId),
        url,
        { pkceCodeVerifier, expectedState, expectedNonce, idTokenExpected: true },
        { resource: API }
      )
      .catch((error) => {
        throw new Error("OpenAI's answer could not be checked, so nothing was saved. Try again.", { cause: error })
      })
    const claims = tokens.claims()!
    if (before && claims.sub !== before.subject) throw new Error('That is another ChatGPT account. Add it as a new one instead.')
    if (!tokens.scope?.split(' ').includes(USE_PLAN)) throw new Error('Gareel was not allowed to use your ChatGPT plan. Sign in again and allow it.')
    const account: Account = { clientId, subject: claims.sub, email: String(claims.email ?? before?.email ?? ''), ...tokensOf(tokens) }
    if (before) return saveKey(id!, JSON.stringify(account))
    addChatGPT(account.email, JSON.stringify(account), (await modelsWith(account.accessToken))[0]?.slug ?? '')
  }
}

// Ends the permission at OpenAI too. Offline, it stays there until the user removes it in ChatGPT's settings.
export async function signOutOfChatGPT(id: string): Promise<void> {
  const account = accountOf(providerOf(id))
  if (!account?.refreshToken) return
  await oidc.tokenRevocation(await configFor(account.clientId), account.refreshToken, { token_type_hint: 'refresh_token' }).catch(() => undefined)
}

const SIGN_IN_AGAIN = 'Signed out of ChatGPT. Sign in again under Models.'

// Each renewal replaces the refresh token, so two at once would lose one.
const renewing = new Map<string, Promise<string>>()
async function renew(id: string, account: Account): Promise<string> {
  try {
    const tokens = await oidc.refreshTokenGrant(await configFor(account.clientId), account.refreshToken, { resource: API })
    const next = { ...account, ...tokensOf(tokens, account) }
    saveKey(id, JSON.stringify(next))
    return next.accessToken
  } catch (error) {
    // Refused for good, and not a connection that failed.
    if (!(error instanceof oidc.ResponseBodyError) || error.status >= 500 || error.error === 'invalid_client') throw error
    saveKey(id, JSON.stringify({ ...account, accessToken: '', refreshToken: '', expiresAt: 0 }))
    throw new Error(SIGN_IN_AGAIN, { cause: error })
  }
}

async function accessToken(id: string): Promise<string> {
  const account = accountOf(providerOf(id))
  if (account && account.expiresAt > Date.now() + 5 * 60_000) return account.accessToken
  if (!account?.refreshToken) throw new Error(SIGN_IN_AGAIN)
  if (!renewing.has(id))
    renewing.set(
      id,
      renew(id, account).finally(() => renewing.delete(id))
    )
  return renewing.get(id)!
}

// What this account can use, in OpenAI's own order. The field names beyond these three are not documented.
type Listed = { slug: string; display_name?: string; visibility?: string; [other: string]: unknown }
async function modelsWith(token: string): Promise<Listed[]> {
  const response = await fetch(`${API}/models`, { headers: { authorization: `Bearer ${token}` } }).catch(() => {
    throw new Error('Could not reach OpenAI.')
  })
  const text = await response.text()
  if (!response.ok) throw new Error(meaningOf(text, response.status) ?? `OpenAI answered ${response.status} to the model list request.`)
  return (JSON.parse(text).models ?? []).filter((model: Listed) => model.visibility === 'list')
}
export const chatgptModels = async (id: string): Promise<Listed[]> => modelsWith(await accessToken(id))

// What OpenAI's own codes mean for the user. The chat shows a link to ChatGPT's usage page with the first (see ErrorNote).
export function meaningOf(text: string, status?: number): string | undefined {
  if (text.includes('subscription_sharing_usage_limit_exceeded'))
    return 'Usage limit reached. Your ChatGPT plan, or the part of it that Gareel may use, is used up for now.'
  if (text.includes('subscription_sharing_user_not_eligible')) return 'This ChatGPT account or workspace cannot be used in other apps.'
  if (/subscription_sharing_(usage|user)_unavailable/.test(text) || status === 503) return 'OpenAI cannot check your ChatGPT plan right now. Try again later.'
  if (text.includes('subscription_sharing_invalid_user') || status === 401) return 'OpenAI did not accept your sign-in. Sign in to ChatGPT again under Models.'
  // A refusal before the model is reached, such as for a region, has another form.
  const detail = /^\{"detail":\s*"((?:[^"\\]|\\.)+)"/.exec(text)?.[1]
  return detail && `OpenAI refused this: ${detail}`
}
function explained(error: unknown): unknown {
  const call = APICallError.isInstance(error) ? error : undefined
  const meaning = meaningOf(call?.responseBody ?? (error instanceof Error ? error.message : (JSON.stringify(error) ?? '')), call?.statusCode)
  return meaning ? new Error(meaning, { cause: error }) : error
}

// This route only answers as a stream. For a request that wants one answer, the stream is read to its end.
async function whole(response: Response): Promise<Response> {
  const output: unknown[] = []
  for (const line of (await response.text()).split('\n')) {
    if (!line.startsWith('data: {')) continue
    const event = JSON.parse(line.slice(6))
    if (event.type === 'response.output_item.done') output.push(event.item)
    if (event.type === 'response.failed' || event.type === 'error') throw new Error(JSON.stringify(event.response?.error ?? event))
    if (event.type === 'response.completed' || event.type === 'response.incomplete') return Response.json({ ...event.response, output })
  }
  throw new Error('The connection was lost before the answer was complete.')
}

// This route takes tools only as part of a group.
const GROUP = { name: 'gareel', description: 'What Gareel can do for you.' }

export function chatgptChat(id: string, model: string) {
  const openai = createOpenAI({
    baseURL: API,
    // Each request gets the current token below.
    apiKey: 'unused',
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers)
      headers.set('authorization', `Bearer ${await accessToken(id)}`)
      const body = JSON.parse(String(init?.body))
      if (body.stream) return fetch(url, { ...init, headers })
      const response = await fetch(url, { ...init, headers, body: JSON.stringify({ ...body, stream: true }) })
      return response.ok ? whole(response) : response
    }
  })
  return wrapLanguageModel({
    model: openai.responses(model),
    middleware: {
      transformParams: async ({ params }) => ({
        ...params,
        // Refused on this route.
        maxOutputTokens: undefined,
        temperature: undefined,
        topP: undefined,
        tools: params.tools?.map((tool) =>
          tool.type === 'function'
            ? { ...tool, providerOptions: { ...tool.providerOptions, openai: { ...tool.providerOptions?.openai, namespace: GROUP } } }
            : tool
        ),
        // Earlier calls too, also those another provider's model made in this chat.
        prompt: params.prompt.map((message) =>
          message.role === 'assistant'
            ? {
                ...message,
                content: message.content.map((part) =>
                  part.type === 'tool-call'
                    ? { ...part, providerOptions: { ...part.providerOptions, openai: { ...part.providerOptions?.openai, namespace: GROUP.name } } }
                    : part
                )
              }
            : message
        ),
        providerOptions: {
          ...params.providerOptions,
          openai: {
            store: false,
            forceReasoning: true,
            reasoningSummary: 'auto',
            systemMessageMode: 'developer',
            promptCacheKey: params.providerOptions?.openai?.promptCacheKey
          }
        }
      }),
      wrapGenerate: async ({ doGenerate }) => {
        try {
          return await doGenerate()
        } catch (error) {
          throw explained(error)
        }
      },
      wrapStream: async ({ doStream }) => {
        try {
          const { stream, ...rest } = await doStream()
          const explain = new TransformStream({
            transform: (part, controller) => controller.enqueue(part.type === 'error' ? { ...part, error: explained(part.error) } : part)
          })
          return { stream: stream.pipeThrough(explain), ...rest }
        } catch (error) {
          throw explained(error)
        }
      }
    }
  })
}
