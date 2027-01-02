// The main process passes the local server's port and token in the URL hash.
const params = new URLSearchParams(location.hash.slice(1))

export const apiUrl = `http://127.0.0.1:${params.get('port')}`
export const apiHeaders = { Authorization: `Bearer ${params.get('token')}` }
// The saved accent colour at startup, so the first frame shows it.
export const startAccent: 'amber' | 'blue' = params.get('accent') === 'blue' ? 'blue' : 'amber'

export type ProviderType = 'compatible' | 'anthropic' | 'ollama' | 'chatgpt'
// How much a model thinks before it answers.
export type Level = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
// One configured provider. The key itself never reaches the window, only whether one is saved.
export type Provider = {
  id: string
  type: ProviderType
  name: string
  baseURL: string
  model: string
  hasKey: boolean
  shortlist?: string[]
  account?: string
  // For each model where the user chose it.
  thinking?: Record<string, Level>
  // Without it, helpers use the chat's model.
  helperModel?: string
}
// Gareel's own version, and where a newer one is: see src/main/update.ts.
export type Update = { current: string; state: 'off' | 'store' | 'latest' | 'checking' | 'downloading' | 'ready' | 'failed'; next?: string }
export type ResponseStyle = 'normal' | 'concise' | 'detailed'

export type Settings = {
  active: string
  providers: Provider[]
  search: { provider: 'exa' | 'tavily'; hasExaKey: boolean; hasTavilyKey: boolean }
  style: Record<'chat' | 'work', ResponseStyle>
  // What each style adds to the agent's instructions; empty for Normal.
  styleText: Record<ResponseStyle, string>
  notifications: boolean
  // Whether commands run in Docker, and in which image.
  docker: { on: boolean; image: string }
  // The versions of Gareel and Windows, for feedback.
  about: string
}

export const activeProvider = (settings: Settings | null): Provider | undefined => settings?.providers.find((provider) => provider.id === settings.active)

// True when a provider can be asked for its models, and when it has everything a chat needs.
export const isReachable = (provider: Provider): boolean =>
  provider.type === 'ollama' || (provider.hasKey && (provider.type !== 'compatible' || provider.baseURL !== ''))
export const isComplete = (provider: Provider | undefined): boolean => !!provider && provider.model !== '' && isReachable(provider)
export const isReady = (settings: Settings): boolean => isComplete(activeProvider(settings))
// running: a reply is being written, also when the chat is not open. waiting: it needs an approval.
// project: where the chat is listed. branch: only when it works in its own copy of the project, which is its folder then.
export type ChatSummary = {
  id: string
  title: string
  folder: string | null
  project: string | null
  branch?: string
  updatedAt: number
  running: boolean
  waiting: boolean
}

export async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(apiUrl + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...apiHeaders, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

// Chat errors arrive either as plain text or as the server's {"error": "..."} body.
export function errorText(error: Error): string {
  try {
    return JSON.parse(error.message).error ?? error.message
  } catch {
    return error.message
  }
}

export type Appearance = { mode: 'system' | 'light' | 'dark'; accent: 'amber' | 'blue' }
