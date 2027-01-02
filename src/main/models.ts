import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { defaultSettingsMiddleware, wrapLanguageModel } from 'ai'
import { chatgptChat, chatgptModels } from './chatgpt'
import { priceOf, withCost } from './cost'
import { ollamaChat, ollamaModels } from './ollama'
import { isOpenRouter, withLimits } from './openrouter-limits'
import { ASSUMED_WINDOW, withRoom, type Limit } from './room'
import { activeProvider, decrypt, loadSettings, type Provider, type ProviderInput, type Settings } from './settings'
import { levelsOf, reportedLevels, withThinking, type Level, type Refused, type Reported } from './thinking'
import { withSight, type Sight } from './vision'

// Fixed, so an ANTHROPIC_BASE_URL in the environment cannot send the key somewhere else.
const anthropicURL = 'https://api.anthropic.com'

// The models a key can use, asked from the provider itself. Uses the key being typed, or the saved one.
// Context window sizes the providers reported, by provider and model. 0 means unknown.
const windows = new Map<string, number>()
// Whether each model can see images, as reported or found out.
const sights = new Map<string, Sight>()
// Models that were reported as unable to use tools.
const toolless = new Set<string>()
// How much each model can be told to think, as reported, and what it refused.
const thinks = new Map<string, Reported>()
const refusals = new Map<string, Refused>()

// OpenAI-compatible servers name this field differently, and many leave it out.
const windowOf = (model: any): number =>
  Number(model.context_length ?? model.context_window ?? model.max_context_length ?? model.max_model_len ?? model.max_input_tokens) || 0

// The window size of the model in use, asking the provider once per model.
async function contextWindow(provider: Provider): Promise<number> {
  const key = keyOf(provider)
  if (!windows.has(key)) await listModels({ id: provider.id }).catch(() => undefined)
  if (!windows.has(key)) windows.set(key, 0)
  return windows.get(key) ?? 0
}

// How much fits in each model, and what was shortened in each chat to make it fit.
const limits = new Map<string, Limit>()
const shortened = new Map<string, Map<string, number>>()
function kept<T>(map: Map<string, T>, key: string, start: T): T {
  if (!map.has(key)) map.set(key, start)
  return map.get(key)!
}

const keyOf = ({ type, baseURL, model }: Provider): string => `${type}:${baseURL}:${model}`

// The levels of thinking to choose from for a provider's model in use.
export async function thinkingLevels(id: string): Promise<Level[]> {
  const provider = loadSettings().providers.find((item) => item.id === id)
  if (!provider?.model) return []
  await contextWindow(provider)
  const key = keyOf(provider)
  return levelsOf(thinks.get(key) ?? {}, kept(refusals, key, { levels: new Set() }))
}

// Uses what is being typed in the provider form, or else what is saved for that provider.
type Model = { id: string; name: string; noTools?: boolean }
export async function listModels(input: ProviderInput): Promise<Model[]> {
  const saved = loadSettings().providers.find((provider) => provider.id === input.id)
  const type = saved?.type ?? input.type
  if (type === 'ollama')
    return (await ollamaModels()).map((model) => {
      windows.set(`ollama::${model.id}`, model.window)
      sights.set(`ollama::${model.id}`, { sees: model.sees })
      // Ollama knows on and off, and Gareel leaves it off until the user turns it on.
      thinks.set(`ollama::${model.id}`, { levels: model.thinks ? ['none', 'high'] : [] })
      return { id: model.id, name: model.id, noTools: !model.tools || undefined }
    })
  if (type === 'chatgpt')
    return (await chatgptModels(saved?.id ?? '')).map((model) => {
      const key = `chatgpt::${model.slug}`
      windows.set(key, windowOf(model))
      thinks.set(key, reportedLevels(model))
      if (Array.isArray(model.input_modalities)) sights.set(key, { sees: model.input_modalities.includes('image') })
      return { id: model.slug, name: model.display_name ?? model.slug }
    })
  const apiKey = input.apiKey || decrypt(saved?.key ?? '')
  if (!apiKey) throw new Error('Enter an API key first.')
  const anthropic = type === 'anthropic'
  const baseURL = anthropic ? '' : (input.baseURL ?? saved?.baseURL ?? '').trim()
  if (!anthropic && !baseURL) throw new Error('Enter the endpoint URL first.')
  // Anthropic gives at most 1000 models at once, far more than it has.
  const response = await fetch(anthropic ? `${anthropicURL}/v1/models?limit=1000` : `${baseURL.replace(/\/+$/, '')}/models`, {
    headers: anthropic ? { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' } : { Authorization: `Bearer ${apiKey}` }
  }).catch(() => {
    throw new Error(`Could not reach ${baseURL || 'Anthropic'}.`)
  })
  if (response.status === 401) throw new Error('The provider rejected this key.')
  if (!response.ok) throw new Error(`The provider answered ${response.status} to the model list request.`)
  const models = ((await response.json()).data ?? []).map((model: any) => {
    const key = `${type}:${baseURL}:${model.id}`
    windows.set(key, windowOf(model))
    thinks.set(key, reportedLevels(model))
    const takes = model.architecture?.input_modalities // OpenRouter
    const sees = anthropic ? model.capabilities?.image_input?.supported : Array.isArray(takes) ? takes.includes('image') : undefined
    if (sees !== undefined) sights.set(key, { sees })
    // OpenRouter lists what each model takes. Others do not say.
    const noTools = Array.isArray(model.supported_parameters) && !model.supported_parameters.includes('tools')
    if (noTools) toolless.add(key)
    else toolless.delete(key)
    return { id: model.id, name: anthropic ? model.display_name : model.id, noTools: noTools || undefined }
  })
  // Anthropic lists the newest first.
  return anthropic ? models : models.sort((x: Model, y: Model) => x.id.localeCompare(y.id))
}

// OpenAI's own API. Its newest models only think and use tools together at its newer address, which other services
// often lack. There OpenAI would keep each answer for a month, unless told not to.
const isOpenAI = (baseURL: string): boolean => /^https:\/\/api\.openai\.com(\/|$)/i.test(baseURL)
const openaiChat = (baseURL: string, apiKey: string, model: string) =>
  wrapLanguageModel({
    model: createOpenAI({ baseURL, apiKey }).responses(model),
    // OpenAI gives summaries of the thinking only to organizations it has verified, and refuses the others.
    middleware: defaultSettingsMiddleware({ settings: { providerOptions: { openai: { store: false, reasoningSummary: null } } } })
  })

const compatibleChat = (baseURL: string, apiKey: string, model: string) =>
  createOpenAICompatible({ name: 'custom', baseURL, apiKey, includeUsage: true }).chatModel(model)

// The model in use, with what is known about it, for one chat. other: another model of the same provider.
export async function modelFor(settings: Settings, chatId: string, other?: string) {
  const active = activeProvider(settings)
  const provider = active && other ? { ...active, model: other } : active
  const complete = provider && provider.model && (provider.type === 'ollama' || (provider.key && (provider.type !== 'compatible' || provider.baseURL)))
  if (!complete) throw new Error('Set up a model in Models first.')
  const { baseURL, model, key } = provider

  // Asked each time: Ollama can be closed, and models come and go there.
  if (provider.type === 'ollama' && !(await listModels({ id: provider.id })).some((item) => item.id === model))
    throw new Error(`Ollama no longer has the model ${model}. Choose another one below the message box.`)
  const window = await contextWindow(provider)
  const modelKey = keyOf(provider)
  if (toolless.has(modelKey))
    throw new Error(`${model} cannot use tools, which the agent needs. Choose another model ${other ? 'for helpers in Models' : 'below the message box'}.`)
  const limit = kept(limits, modelKey, { tokens: window || ASSUMED_WINDOW })
  const anthropic = provider.type === 'anthropic'
  const openai = provider.type === 'compatible' && isOpenAI(baseURL)
  const base = anthropic
    ? createAnthropic({ apiKey: decrypt(key), baseURL: `${anthropicURL}/v1` })(model)
    : provider.type === 'ollama'
      ? ollamaChat(model, window)
      : provider.type === 'chatgpt'
        ? chatgptChat(provider.id, model)
        : openai
          ? openaiChat(baseURL, decrypt(key), model)
          : isOpenRouter(baseURL)
            ? withLimits(compatibleChat(baseURL, decrypt(key), model), model)
            : compatibleChat(baseURL, decrypt(key), model)
  // Only with an API key: a plan and local models cost nothing extra, and other services do not say what they charge.
  const price = anthropic ? priceOf('anthropic', model) : openai ? priceOf('openai', model) : undefined
  const cost = price && { dollars: 0 }
  const options = provider.type === 'chatgpt' || openai ? 'openai' : provider.type === 'compatible' ? 'custom' : undefined
  const refused = kept(refusals, modelKey, { levels: new Set<Level>() })
  const languageModel = withRoom(
    withSight(
      withThinking(
        cost ? withCost(base, price, cost) : base,
        { level: provider.thinking?.[model], nested: thinks.get(modelKey)?.nested, cacheKey: chatId, options },
        refused
      ),
      kept(sights, modelKey, {}),
      anthropic
    ),
    limit,
    kept(shortened, `${chatId}:${modelKey}`, new Map())
  )
  return { provider, window, limit, languageModel, cost }
}

// Newer Claude models refuse earlier thinking once the system prompt or tools differ from when it was written.
// Chats keep theirs fixed (see pinned.ts), but some changes are planned: compaction, a tool added during a chat,
// and chats from before that. The API is told to skip the thinking those make invalid instead of failing the
// request. Only these models check, and only they accept the setting.
// Summarized thinking gives the chat a readable account of the model's reasoning to show while it works.
const preservedThinking = /^claude-(fable|mythos)-5-[12]$|^claude-(opus|sonnet)-5-[56]$|^claude-haiku-5-5$/
// Anthropic caches only when asked: one top-level setting, and the API moves the cache point along as the chat grows.
// Each step then reads the conversation so far from the cache, at a tenth of the price. Other providers cache by themselves.
export const thinkingOptions = (provider: Provider) =>
  provider.type === 'anthropic'
    ? {
        anthropic: {
          cacheControl: { type: 'ephemeral' as const },
          ...(preservedThinking.test(provider.model)
            ? { thinking: { type: 'adaptive' as const, display: 'summarized' as const, blockBinding: { prefixMismatchBehavior: 'drop_block' as const } } }
            : {})
        }
      }
    : undefined
