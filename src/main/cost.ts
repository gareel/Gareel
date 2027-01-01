import { wrapLanguageModel } from 'ai'
import prices from './prices.json'

// What a chat costs, for models with a known price. An estimate: the provider's own count decides.

type Model = Extract<Parameters<typeof wrapLanguageModel>[0]['model'], { specificationVersion: 'v4' }>
type Usage = Awaited<ReturnType<Model['doGenerate']>>['usage']
type Rates = { input: number; output: number; read: number; write: number } // dollars per million tokens
type Price = Rates & { above?: (Rates & { size: number })[] } // largest first

export const priceOf = (provider: 'anthropic' | 'openai', model: string): Price | undefined => (prices[provider] as Record<string, Price>)[model]

export function costOf(price: Price, { inputTokens, outputTokens }: Usage): number {
  const total = inputTokens.total ?? 0
  const read = inputTokens.cacheRead ?? 0
  const write = inputTokens.cacheWrite ?? 0
  const rates = price.above?.find(({ size }) => total > size) ?? price
  return ((total - read - write) * rates.input + read * rates.read + write * rates.write + (outputTokens.total ?? 0) * rates.output) / 1e6
}

// Adds up every request to the model: the steps of a reply, and also its helpers, checks and summaries.
export const withCost = (model: Model, price: Price, cost: { dollars: number }) =>
  wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate()
        cost.dollars += costOf(price, result.usage)
        return result
      },
      wrapStream: async ({ doStream }) => {
        const { stream, ...rest } = await doStream()
        const counted = stream.pipeThrough(
          new TransformStream({
            transform(part, controller) {
              if (part.type === 'finish') cost.dollars += costOf(price, part.usage)
              controller.enqueue(part)
            }
          })
        )
        return { stream: counted, ...rest }
      }
    }
  })
