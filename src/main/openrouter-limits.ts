import { APICallError, wrapLanguageModel } from 'ai'

// What OpenRouter's limits mean for the user. It names them in its own terms, such as "free-models-per-day".
// https://openrouter.ai/docs/api/reference/limits

type Model = ReturnType<typeof wrapLanguageModel>

export const isOpenRouter = (baseURL: string): boolean => /^https:\/\/openrouter\.ai(\/|$)/i.test(baseURL)
const isFree = (model: string): boolean => /(:|\/)free$/.test(model)

// The chat shows a link to add credit with the texts that start with "Free limit reached." or "Not enough credit." (see ErrorNote).
export function limitOf(error: unknown, model: string): string | undefined {
  if (!APICallError.isInstance(error)) return undefined
  const said = `${error.message} ${error.responseBody ?? ''}`
  if (error.statusCode === 402) {
    // Passes by itself, or is a limit the user gave this key: OpenRouter's own text says which.
    if (/openrouter_(in_flight_budget|key_limit)/.test(said)) return undefined
    return `Not enough credit. Your OpenRouter balance is too low for this. Add credit${isFree(model) ? '.' : ', or choose a free model: its name ends in ":free".'}`
  }
  if (error.statusCode !== 429 || !isFree(model)) return undefined
  // Only with OpenRouter's own limits: a day has 50 or 1,000 requests, a minute 20.
  const allowed = Number(error.responseHeaders?.['x-ratelimit-limit'])
  if (/per-min/.test(said) || (allowed > 0 && allowed < 50)) return 'OpenRouter allows 20 free requests a minute. Wait a minute, then continue.'
  if (/per-day/.test(said) || allowed >= 50) {
    const reset = Number(error.responseHeaders?.['x-ratelimit-reset'])
    const time = reset > Date.now() ? new Date(reset).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : undefined
    return (
      `Free limit reached. OpenRouter allows ${allowed >= 50 ? allowed.toLocaleString('en') : 'a number of'} free requests a day. ` +
      `You can go on ${time ? `after ${time}` : 'tomorrow'}, or now with a paid or local model.` +
      (allowed >= 1000 ? '' : ' With 10 credits you get 1,000 free requests a day.')
    )
  }
  return undefined
}

// The company that runs the model has no room for it: common with free models. OpenRouter only says "Provider returned error".
// It stays an error of the same kind, so it is tried again first.
const busy = (error: unknown): unknown =>
  APICallError.isInstance(error) && error.statusCode === 429 && /provider returned error/i.test(error.message)
    ? new APICallError({
        ...error,
        message: 'This model is too busy right now. Try again in a moment, or choose another model below the message box.',
        cause: error
      })
    : error

// Waiting a few seconds does not help with the limits above, so those are not tried again.
export function withLimits(model: Model, id: string): Model {
  const explained = async <T>(call: () => PromiseLike<T>): Promise<T> => {
    try {
      return await call()
    } catch (error) {
      const meaning = limitOf(error, id)
      throw meaning ? new Error(meaning, { cause: error }) : busy(error)
    }
  }
  return wrapLanguageModel({
    model,
    middleware: { wrapGenerate: ({ doGenerate }) => explained(doGenerate), wrapStream: ({ doStream }) => explained(doStream) }
  })
}
