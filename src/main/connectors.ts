import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { auth, createMCPClient, type MCPClient, type OAuthClientProvider } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import type { ToolSet } from 'ai'
import { app, safeStorage, shell } from 'electron'
import { writeSafely } from './save'

// Connectors are MCP servers. Remote ones are reached by URL; local ones are a program on this computer
// that Gareel starts and talks to over its input and output. The AI SDK's MCP client does the protocol
// and the OAuth sign-in; this file stores what it needs, encrypted, and runs the browser sign-in.

type Secret = {
  token?: string // a key the user pasted, sent as a bearer token
  tokens?: Awaited<ReturnType<OAuthClientProvider['tokens']>>
  client?: Awaited<ReturnType<OAuthClientProvider['clientInformation']>>
  verifier?: string
  state?: string
  env?: Record<string, string> // a local program's settings, often keys
}
// sse: the older MCP connection type some services still use. Missing means http (Streamable HTTP).
type Transport = 'http' | 'sse'
// A local connector has a command and an empty url. allowed: its actions that run without asking.
type Stored = {
  id: string
  name: string
  url: string
  transport?: Transport
  command?: string
  args?: string[]
  enabled: boolean
  secret: string
  allowed?: string[]
}
export type ConnectorSummary = {
  id: string
  name: string
  url: string
  command?: string
  enabled: boolean
  signedIn: boolean
  hasToken: boolean
  allowed: string[]
}

const file = (): string => join(app.getPath('userData'), 'connectors.json')
const load = (): Stored[] => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : [])
const store = (list: Stored[]): void => writeSafely(file(), JSON.stringify(list, null, 2))

const open = (stored: Stored): Secret => (stored.secret ? JSON.parse(safeStorage.decryptString(Buffer.from(stored.secret, 'base64'))) : {})
function updateSecret(id: string, change: (secret: Secret) => Secret): void {
  const list = load()
  const stored = list.find((item) => item.id === id)
  if (!stored) return
  stored.secret = safeStorage.encryptString(JSON.stringify(change(open(stored)))).toString('base64')
  store(list)
}
const secretOf = (id: string): Secret => {
  const stored = load().find((item) => item.id === id)
  return stored ? open(stored) : {}
}

export function listConnectors(): ConnectorSummary[] {
  return load().map((stored) => {
    const secret = open(stored)
    const command = stored.command ? [stored.command, ...(stored.args ?? [])].map((part) => (/\s/.test(part) ? `"${part}"` : part)).join(' ') : undefined
    return {
      id: stored.id,
      name: stored.name,
      url: stored.url,
      command,
      enabled: stored.enabled,
      signedIn: !!secret.tokens,
      hasToken: !!secret.token,
      allowed: stored.allowed ?? []
    }
  })
}

// Splits a command line into words. Quotes group words; backslashes stay, for Windows paths.
function words(line: string): string[] {
  const found: string[] = []
  for (const match of line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) found.push(match[1] ?? match[2] ?? match[3])
  return found
}

// Settings for a local program, one NAME=value per line.
function settings(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const line of text
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)) {
    const at = line.indexOf('=')
    const key = line.slice(0, at).trim()
    if (at < 1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`"${line.slice(0, 40)}" is not NAME=value.`)
    env[key] = line.slice(at + 1).trim()
  }
  return env
}

export function addConnector(input: { name: string; url?: string; token?: string; transport?: Transport; command?: string; env?: string }): ConnectorSummary[] {
  const name = input.name.trim()
  if (!name) throw new Error('Give the connector a name.')
  if (input.command !== undefined) {
    const [command, ...args] = words(input.command.trim())
    if (!command) throw new Error('Give the command that starts the program.')
    const secret: Secret = { env: settings(input.env ?? '') }
    store([
      ...load(),
      { id: randomUUID(), name, url: '', command, args, enabled: true, secret: safeStorage.encryptString(JSON.stringify(secret)).toString('base64') }
    ])
    return listConnectors()
  }
  const url = new URL((input.url ?? '').trim())
  // Plain http only for servers on this computer; anything else must be encrypted.
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    throw new Error('The address must start with https://.')
  const secret: Secret = input.token?.trim() ? { token: input.token.trim() } : {}
  const transport = input.transport === 'sse' ? 'sse' : undefined
  store([
    ...load(),
    { id: randomUUID(), name, url: url.href, transport, enabled: true, secret: safeStorage.encryptString(JSON.stringify(secret)).toString('base64') }
  ])
  return listConnectors()
}

export function changeConnector(input: { id: string; enabled?: boolean; remove?: boolean; signOut?: boolean; askAgain?: string }): ConnectorSummary[] {
  if (input.remove || input.enabled === false) void stopLocal(input.id)
  if (input.signOut) updateSecret(input.id, (secret) => ({ token: secret.token }))
  const list = load()
    .filter((item) => !(input.remove && item.id === input.id))
    .map((item) => (item.id === input.id && input.enabled !== undefined ? { ...item, enabled: input.enabled } : item))
    .map((item) => (item.id === input.id && input.askAgain ? { ...item, allowed: item.allowed?.filter((tool) => tool !== input.askAgain) } : item))
  store(list)
  return listConnectors()
}

// The sign-in comes back to this fixed address, so a client registered with the server keeps working.
const CALLBACK_PORT = 47613
const redirectUrl = `http://127.0.0.1:${CALLBACK_PORT}/callback`

// interactive: may open the browser to sign in. In a chat it may not; the connector then needs a sign-in.
function authProvider(id: string, interactive: boolean): OAuthClientProvider {
  return {
    get redirectUrl() {
      return redirectUrl
    },
    get clientMetadata() {
      return {
        client_name: 'Gareel',
        redirect_uris: [redirectUrl],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none'
      }
    },
    tokens: () => secretOf(id).tokens,
    saveTokens: (tokens) => updateSecret(id, (secret) => ({ ...secret, tokens })),
    clientInformation: () => secretOf(id).client,
    saveClientInformation: (client) => updateSecret(id, (secret) => ({ ...secret, client })),
    isClientInformationDynamicallyRegistered: () => true,
    codeVerifier: () => secretOf(id).verifier ?? '',
    saveCodeVerifier: (verifier) => updateSecret(id, (secret) => ({ ...secret, verifier })),
    state: () => randomBytes(16).toString('hex'),
    saveState: (state) => updateSecret(id, (secret) => ({ ...secret, state })),
    storedState: () => secretOf(id).state,
    invalidateCredentials: (scope) =>
      updateSecret(id, (secret) =>
        scope === 'all'
          ? { token: secret.token }
          : scope === 'client'
            ? { ...secret, client: undefined }
            : scope === 'tokens'
              ? { ...secret, tokens: undefined }
              : { ...secret, verifier: undefined }
      ),
    redirectToAuthorization: async (url) => {
      if (!interactive) throw new Error('needs-sign-in')
      await shell.openExternal(url.href)
    }
  }
}

// Local programs keep running between messages, since starting one can take seconds.
// They stop when their connector is turned off or removed, or when Gareel quits.
const running = new Map<string, Promise<MCPClient>>()

async function stopLocal(id: string): Promise<void> {
  const client = running.get(id)
  running.delete(id)
  await client?.then((item) => item.close()).catch(() => undefined)
}

export const stopAllLocal = (): Promise<unknown> => Promise.allSettled([...running.keys()].map(stopLocal))

// A running program, started if it is not running yet.
function local(stored: Stored): Promise<MCPClient> {
  let client = running.get(stored.id)
  if (!client) {
    client = createMCPClient({ transport: new StdioMCPTransport({ command: stored.command!, args: stored.args, env: open(stored).env }) })
    running.set(stored.id, client)
    client.catch(() => running.delete(stored.id))
  }
  return client
}

// The tools of a connector. A local program that stopped since the last message is started once more.
async function toolsOf(stored: Stored, client: MCPClient): Promise<Record<string, unknown>> {
  try {
    return await client.tools()
  } catch (error) {
    if (!stored.command) throw error
    await stopLocal(stored.id)
    return (await local(stored)).tools()
  }
}

async function connect(stored: Stored, interactive = false): Promise<MCPClient> {
  if (stored.command) return local(stored)
  const secret = open(stored)
  return createMCPClient({
    transport: {
      type: stored.transport ?? 'http',
      url: stored.url,
      headers: secret.token ? { authorization: `Bearer ${secret.token}` } : undefined,
      authProvider: secret.token ? undefined : authProvider(stored.id, interactive)
    }
  })
}

// "fetch failed" and the like mean nothing to a user: name what happened.
const reason = (error: unknown, stored?: Stored): string => {
  const text = error instanceof Error ? error.message : String(error)
  if (stored?.command && /ENOENT/.test(text)) return `Could not start "${stored.command}". Check that it is installed.`
  // On Windows a missing program also ends up here: it is started through cmd, which exits.
  if (stored?.command && /closed|EPIPE|exit/i.test(text))
    return `The program did not start, or stopped right away. Check that "${stored.command}" is installed and the command is right.`
  return /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|network/i.test(text) ? 'Could not reach the server. Check the address and your connection.' : text
}
const needsSignIn = (error: unknown): boolean =>
  /needs-sign-in|unauthorized|401/i.test(error instanceof Error ? `${error.name} ${error.message}` : String(error))

// Connects once, to show whether a connector works and how many tools it has.
export async function checkConnector(id: string): Promise<{ tools?: number; needsSignIn?: boolean; error?: string }> {
  const stored = load().find((item) => item.id === id)
  if (!stored) throw new Error('No such connector.')
  try {
    const client = await connect(stored)
    try {
      return { tools: Object.keys(await toolsOf(stored, client)).length }
    } finally {
      if (!stored.command) await client.close()
    }
  } catch (error) {
    return needsSignIn(error) ? { needsSignIn: true } : { error: reason(error, stored) }
  }
}

// Sign-in: open the server's page in the browser; it comes back to a small listener here.
let listener: Server | null = null
let pending: Stored | null = null

export async function signIn(id: string): Promise<{ signedIn: boolean }> {
  const stored = load().find((item) => item.id === id)
  if (!stored) throw new Error('No such connector.')
  pending = stored
  if (!listener) {
    listener = createServer(async (req, res) => {
      const query = new URL(req.url ?? '/', redirectUrl).searchParams
      const page = (text: string): void => {
        res
          .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          .end(`<!doctype html><title>Gareel</title><p style="font:16px system-ui;margin:3rem">${text}</p>`)
      }
      const signing = pending
      if (!signing || query.get('state') !== secretOf(signing.id).state) return page('This sign-in is unknown or has expired. Start it again in Gareel.')
      try {
        if (query.get('error')) throw new Error(query.get('error_description') ?? query.get('error') ?? 'Sign-in failed.')
        await auth(authProvider(signing.id, false), {
          serverUrl: signing.url,
          authorizationCode: query.get('code') ?? '',
          callbackState: query.get('state') ?? ''
        })
        page(`Signed in to ${signing.name}. You can close this tab and go back to Gareel.`)
      } catch (error) {
        page(`Sign-in to ${signing.name} failed: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        pending = null
        listener?.close()
        listener = null
      }
    })
    await new Promise<void>((done, fail) => {
      listener!.once('error', () =>
        fail(new Error(`Port ${CALLBACK_PORT} is in use, so the sign-in cannot come back. Close the other program using it and try again.`))
      )
      listener!.listen(CALLBACK_PORT, '127.0.0.1', done)
    })
  }
  const result = await auth(authProvider(id, true), { serverUrl: stored.url })
  if (result === 'AUTHORIZED') {
    pending = null
    listener?.close()
    listener = null
  }
  return { signedIn: result === 'AUTHORIZED' }
}

// How the model sees a connector's tools: "<connector>__<tool>".
const prefixOf = (stored: Stored): string =>
  `${
    stored.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 20) || 'connector'
  }__`

// "Always allow" for one action of one connector. Kept with the connector, so removing it takes this along.
export function allowTool(name: string): ConnectorSummary[] {
  const list = load()
  const owners = list.filter((item) => item.enabled && name.startsWith(prefixOf(item)))
  if (!owners.length) throw new Error('This connector is off or was removed.')
  if (owners.length > 1) throw new Error('Two connectors have the same name, so Gareel cannot tell them apart. Remove one, or approve this once.')
  const tool = name.slice(prefixOf(owners[0]).length)
  owners[0].allowed = [...new Set([...(owners[0].allowed ?? []), tool])]
  store(list)
  return listConnectors()
}

// For a chat: the tools of every enabled connector, and a list for the
// model of connectors that could not connect. Close the remote clients when the chat request ends;
// local programs keep running.
// An action can read or change things in another service, so it waits for the user, unless they always allow it.
// Looked up at each call, so a choice counts right away.
type Approval = Record<string, () => 'user-approval' | 'not-applicable'>
export async function connectorTools(): Promise<{ tools: ToolSet; approval: Approval; problems: string; close: () => Promise<void> }> {
  const clients: MCPClient[] = []
  const tools: ToolSet = {}
  const approval: Approval = {}
  const problems: string[] = []
  await Promise.all(
    load()
      .filter((item) => item.enabled)
      .map(async (stored) => {
        try {
          const client = await connect(stored)
          if (!stored.command) clients.push(client)
          const found = await toolsOf(stored, client)
          const prefix = prefixOf(stored)
          for (const [tool, item] of Object.entries(found)) {
            const name = `${prefix}${tool}`.slice(0, 64)
            tools[name] = item as ToolSet[string]
            approval[name] = () =>
              load().some((other) => other.id === stored.id && other.allowed?.includes(name.slice(prefix.length))) ? 'not-applicable' : 'user-approval'
          }
        } catch (error) {
          problems.push(`${stored.name}: ${needsSignIn(error) ? 'needs the user to sign in again in Settings, Connectors' : reason(error, stored)}`)
        }
      })
  )
  return {
    tools,
    approval,
    problems: problems
      .sort()
      .map((problem) => `- ${problem}`)
      .join('\n'),
    close: async () => void (await Promise.allSettled(clients.map((client) => client.close())))
  }
}
