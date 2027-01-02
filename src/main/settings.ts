import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { version as osVersion } from 'node:os'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import { DEFAULT_IMAGE, isImage } from './docker'
import { writeSafely } from './save'
import { LEVELS, type Level } from './thinking'

// What the user set up: providers and their keys, web search, response style, notifications and Docker.

type ProviderType = 'compatible' | 'anthropic' | 'ollama' | 'chatgpt'
// key: for ChatGPT the sign-in, see chatgpt.ts. account: whose it is.
// shortlist: the models the user wants in the chat's menu; without it the window picks them.
// thinking: how much each model thinks, where the user chose that.
// helperModel: the model of helpers; without it they use the chat's. Of the same provider, so a helper sends files nowhere else.
type Thinking = Record<string, Level>
export type Provider = {
  id: string
  type: ProviderType
  name: string
  baseURL: string
  model: string
  key: string
  shortlist?: string[]
  account?: string
  thinking?: Thinking
  helperModel?: string
}
// active: the provider chats use. search: which service web search uses, with any model, and the
// user's own key for each. Both work without a key too, up to a free limit.
type SearchProvider = 'exa' | 'tavily'
type Search = { provider: SearchProvider; exaKey: string; tavilyKey: string }
// How the agent writes its answers. Normal adds nothing to the instructions.
type ResponseStyle = 'normal' | 'concise' | 'detailed'
// One style for Chat, one for Work.
type Styles = { chat: ResponseStyle; work: ResponseStyle }
// Whether commands run in Docker, and in which image.
type DockerChoice = { on: boolean; image: string }
export type Settings = { active: string; providers: Provider[]; search: Search; style: Styles; notifications: boolean; docker: DockerChoice; host?: string }
const dockerOf = (saved: any): DockerChoice => ({ on: saved?.on === true, image: isImage(String(saved?.image ?? '')) ? saved.image : DEFAULT_IMAGE })
const styleOf = (saved: any): ResponseStyle => (saved === 'concise' || saved === 'detailed' ? saved : 'normal')
export const styleText: Record<ResponseStyle, string> = {
  normal: '',
  concise: 'Answer as briefly as the question allows: the point first, no filler, no repeating the question, no closing offers. Use lists only for real lists.',
  detailed: 'Answer thoroughly: explain your reasoning, give context and examples, and cover the main alternatives and caveats.'
}
// A shortlist of null goes back to the automatic one, a level of null to the provider's own, a helper model of null to the chat's.
export type ProviderInput = {
  id?: string
  type?: ProviderType
  name?: string
  baseURL?: string
  model?: string
  apiKey?: string
  shortlist?: string[] | null
  thinking?: { model: string; level: Level | null }
  helperModel?: string | null
}
type SettingsInput = {
  active?: string
  searchProvider?: SearchProvider
  searchKey?: string
  removeSearchKey?: boolean
  style?: { mode: 'chat' | 'work'; style: ResponseStyle }
  notifications?: boolean
  docker?: { on?: boolean; image?: string }
}

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')
const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
const defaultName = (type: ProviderType, baseURL: string): string =>
  type === 'anthropic' ? 'Anthropic' : type === 'ollama' ? 'Ollama' : type === 'chatgpt' ? 'ChatGPT' : hostOf(baseURL) || 'OpenAI-compatible'

const searchOf = (saved: any): Search => ({
  provider: saved?.provider === 'tavily' ? 'tavily' : 'exa',
  exaKey: saved?.exaKey ?? '',
  tavilyKey: saved?.tavilyKey ?? ''
})

const writeSettings = (settings: Settings): void => writeSafely(settingsFile(), JSON.stringify(settings, null, 2))

export function loadSettings(): Settings {
  const saved = existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : {}
  return {
    active: saved.active ?? '',
    providers: saved.providers ?? [],
    search: searchOf(saved.search),
    style: { chat: styleOf(saved.style?.chat), work: styleOf(saved.style?.work) },
    notifications: saved.notifications !== false,
    docker: dockerOf(saved.docker),
    host: saved.host
  }
}

const encrypt = (text: string): string => safeStorage.encryptString(text.trim()).toString('base64')
export const activeProvider = (settings: Settings): Provider | undefined => settings.providers.find((provider) => provider.id === settings.active)

// Keys are stored encrypted by the operating system and never sent back to the window.
export function saveSettings(input: SettingsInput): void {
  const settings = loadSettings()
  if (input.active && settings.providers.some((provider) => provider.id === input.active)) settings.active = input.active
  if (input.searchProvider === 'exa' || input.searchProvider === 'tavily') settings.search.provider = input.searchProvider
  // A key belongs to the service chosen at that moment.
  const slot = settings.search.provider === 'exa' ? 'exaKey' : 'tavilyKey'
  if (input.searchKey) settings.search[slot] = encrypt(input.searchKey)
  if (input.removeSearchKey) settings.search[slot] = ''
  if (input.style) settings.style = { ...settings.style, [input.style.mode === 'work' ? 'work' : 'chat']: styleOf(input.style.style) }
  if (typeof input.notifications === 'boolean') settings.notifications = input.notifications
  if (typeof input.docker?.on === 'boolean') settings.docker.on = input.docker.on
  if (typeof input.docker?.image === 'string') {
    const image = input.docker.image.trim() || DEFAULT_IMAGE
    if (!isImage(image)) throw new Error('That is not the name of a Docker image.')
    settings.docker.image = image
  }
  writeSettings(settings)
}

function thinkingOf(before: Thinking | undefined, change: ProviderInput['thinking']): Thinking | undefined {
  if (!change) return before
  const { [change.model]: _, ...others } = before ?? {}
  if (change.level === null) return others
  if (!LEVELS.includes(change.level)) throw new Error('Choose how much the model thinks.')
  return { ...others, [change.model]: change.level }
}

// Adds a provider, or changes the fields given of one. The first provider becomes the one in use.
export function saveProvider(input: ProviderInput): void {
  const settings = loadSettings()
  const existing = settings.providers.find((provider) => provider.id === input.id)
  const type = existing?.type ?? input.type
  if (type !== 'compatible' && type !== 'anthropic' && type !== 'ollama' && type !== 'chatgpt') throw new Error('Choose a provider type.')
  const baseURL = type === 'compatible' ? (input.baseURL ?? existing?.baseURL ?? '').trim() : ''
  const provider: Provider = {
    id: existing?.id ?? randomUUID(),
    type,
    name: (input.name ?? existing?.name ?? '').trim() || defaultName(type, baseURL),
    baseURL,
    model: (input.model ?? existing?.model ?? '').trim(),
    key: input.apiKey ? encrypt(input.apiKey) : (existing?.key ?? ''),
    shortlist: input.shortlist === null ? undefined : (input.shortlist?.map(String) ?? existing?.shortlist),
    account: existing?.account,
    thinking: thinkingOf(existing?.thinking, input.thinking),
    helperModel: input.helperModel === null ? undefined : (input.helperModel ?? existing?.helperModel)
  }
  settings.providers = existing ? settings.providers.map((item) => (item.id === provider.id ? provider : item)) : [...settings.providers, provider]
  if (!activeProvider(settings)) settings.active = provider.id
  writeSettings(settings)
}

// A ChatGPT account just signed in to: the user wants to use it, so it becomes the one in use.
export function addChatGPT(account: string, key: string, model: string): void {
  const settings = loadSettings()
  const provider: Provider = { id: randomUUID(), type: 'chatgpt', name: 'ChatGPT', baseURL: '', model, key: encrypt(key), account }
  writeSettings({ ...settings, active: provider.id, providers: [...settings.providers, provider] })
}
export function saveKey(id: string, key: string): void {
  const settings = loadSettings()
  // It can have been removed meanwhile.
  settings.providers = settings.providers.map((provider) => (provider.id === id ? { ...provider, key: encrypt(key) } : provider))
  writeSettings(settings)
}

// Names this installation to OpenAI, as its sign-in requires. Random, and made at the first sign-in.
export function hostId(): string {
  const settings = loadSettings()
  const host = settings.host ?? `urn:uuid:${randomUUID()}`
  if (!settings.host) writeSettings({ ...settings, host })
  return host
}

export function deleteProvider(id: string): void {
  const settings = loadSettings()
  settings.providers = settings.providers.filter((provider) => provider.id !== id)
  if (settings.active === id) settings.active = settings.providers[0]?.id ?? ''
  writeSettings(settings)
}

export function publicSettings() {
  const settings = loadSettings()
  return {
    active: settings.active,
    providers: settings.providers.map(({ key, ...provider }) => ({ ...provider, hasKey: key !== '' })),
    search: { provider: settings.search.provider, hasExaKey: settings.search.exaKey !== '', hasTavilyKey: settings.search.tavilyKey !== '' },
    style: settings.style,
    styleText,
    notifications: settings.notifications,
    docker: settings.docker,
    about: `Gareel ${app.getVersion()} · ${osVersion()}`
  }
}

export function decrypt(key: string): string {
  if (!key) return ''
  try {
    return safeStorage.decryptString(Buffer.from(key, 'base64'))
  } catch {
    throw new Error('The saved key can no longer be read. Enter it again under Models.')
  }
}
