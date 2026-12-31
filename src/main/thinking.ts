import { APICallError, wrapLanguageModel } from 'ai'

// How much a model thinks before it answers, and a key that helps a provider find what it read before. Both are
// extras: a service that refuses one gets the request again without it, so any service and any model keeps working.

type Model = ReturnType<typeof wrapLanguageModel>
type Request = Parameters<Model['doStream']>[0]

export const LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type Level = (typeof LEVELS)[number]
// For a service that does not say what its models take.
const COMMON: Level[] = ['low', 'medium', 'high']

// What a service says about a model in its list, whichever service it is. undefined: it does not say.
// nested: it takes the level as reasoning.effort, as OpenRouter does.
export type Reported = { levels?: Level[]; nested?: boolean }
export function reportedLevels(model: any): Reported {
  const known = (levels: unknown[]): Level[] => LEVELS.filter((level) => levels.includes(level))
  // Anthropic. Older models have no levels but do think, and then the level becomes a number of tokens.
  const { effort, thinking } = model.capabilities ?? {}
  if (effort?.supported) return { levels: LEVELS.filter((level) => effort[level]?.supported) }
  if (thinking) return { levels: thinking.types?.enabled?.supported ? COMMON : [] }
  // ChatGPT.
  const listed = model.supported_reasoning_levels
  if (Array.isArray(listed)) return { levels: known(listed.map((item) => item?.effort ?? item)) }
  // OpenRouter. There, null means every level.
  const { reasoning, supported_parameters: takes } = model
  if (reasoning && typeof reasoning === 'object') {
    const efforts = reasoning.supported_efforts
    const levels = Array.isArray(efforts) ? known(efforts) : efforts === null ? (['none', ...COMMON] as Level[]) : []
    return { levels: levels.filter((level) => level !== 'none' || !reasoning.mandatory), nested: true }
  }
  if (Array.isArray(takes) && !takes.some((name) => /^reasoning(_effort)?$/.test(name))) return { levels: [] }
  return {}
}

// What a model turned out to refuse, until Gareel closes.
export type Refused = { levels: Set<Level>; key?: boolean }
export const levelsOf = (reported: Reported, refused: Refused): Level[] => (reported.levels ?? COMMON).filter((level) => !refused.levels.has(level))

type Extras = {
  level?: Level
  nested?: boolean
  // The chat's id, so a provider sends its requests to the place that still knows the chat. Providers that find it by themselves need none.
  cacheKey?: string
  // openai: OpenAI's own API. custom: a service with a compatible one.
  options?: 'openai' | 'custom'
}

function withExtras(params: Request, { level, nested, cacheKey, options }: Extras): Request {
  const added: Record<string, any> = {}
  if (cacheKey && options) added[options === 'openai' ? 'promptCacheKey' : 'prompt_cache_key'] = cacheKey
  if (level && nested) added.reasoning = { effort: level }
  // Else the library drops the level for a model it does not know yet.
  if (level && options === 'openai') added.forceReasoning = true
  return {
    ...params,
    ...(level && !nested ? { reasoning: level } : {}),
    ...(options ? { providerOptions: { ...params.providerOptions, [options]: { ...params.providerOptions?.[options], ...added } } } : {})
  }
}

// What a service said when it refused a request, or undefined for another kind of failure.
function refusal(error: any): string | undefined {
  const call = [error, error?.cause].find((item) => APICallError.isInstance(item))
  return call && [400, 404, 422].includes(call.statusCode ?? 0) ? `${call.message} ${call.responseBody ?? ''}` : undefined
}

export function withThinking(model: Model, extras: Extras, refused: Refused): Model {
  const send = async <T>(params: Request, call: (params: Request) => PromiseLike<T>): Promise<T> => {
    const attempt = async (now: Extras): Promise<T> => {
      try {
        return await call(withExtras(params, now))
      } catch (error) {
        const said = refusal(error)
        if (said === undefined || !(now.level || now.cacheKey)) throw error
        // Not every service names what it refuses. Then the key goes first, as the user did not ask for that.
        const level = now.level && (!now.cacheKey || (/reason|effort|think/i.test(said) && !/cache/i.test(said)))
        const answer = await attempt(level ? { ...now, level: undefined } : { ...now, cacheKey: undefined }).catch(() => {
          throw error // Something else was wrong.
        })
        // A refusal that names the level is about that level only.
        if (level) for (const item of new RegExp(`\\b${now.level}\\b`).test(said) ? [now.level!] : LEVELS) refused.levels.add(item)
        else refused.key = true
        return answer
      }
    }
    // A small job, such as naming a chat, asks for the provider's own choice itself.
    const level = params.reasoning || !extras.level || refused.levels.has(extras.level) ? undefined : extras.level
    return attempt({ ...extras, level, cacheKey: extras.options && !refused.key ? extras.cacheKey : undefined })
  }
  return wrapLanguageModel({
    model,
    middleware: {
      wrapStream: ({ params, model: inner }) => send(params, (seen) => inner.doStream(seen)),
      wrapGenerate: ({ params, model: inner }) => send(params, (seen) => inner.doGenerate(seen))
    }
  })
}
