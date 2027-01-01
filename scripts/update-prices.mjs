// Refreshes what Anthropic's and OpenAI's models cost, from models.dev (github.com/anomalyco/models.dev, MIT licence),
// and writes it to src/main/prices.json. Run it before a release: npm run update-prices
import { writeFileSync } from 'node:fs'

const out = new URL('../src/main/prices.json', import.meta.url)
const response = await fetch('https://models.dev/api.json')
if (!response.ok) throw new Error(`models.dev answered ${response.status}`)
const all = await response.json()

// Dollars per million tokens. above: the prices of a whole request with more input than that many tokens.
const pricesOf = ({ input, output, cache_read: read = input, cache_write: write = input }) => ({ input, output, read, write })
const prices = {}
for (const provider of ['anthropic', 'openai']) {
  const models = Object.values(all[provider].models).filter((model) => model.cost?.output && model.modalities.output.includes('text'))
  if (!models.length) throw new Error(`models.dev has no prices for ${provider}`)
  prices[provider] = Object.fromEntries(
    models
      .sort((x, y) => x.id.localeCompare(y.id))
      .map(({ id, cost }) => {
        const tiers = (cost.tiers ?? []).filter((item) => item.tier.type === 'context').sort((x, y) => y.tier.size - x.tier.size)
        return [id, { ...pricesOf(cost), ...(tiers.length && { above: tiers.map((item) => ({ size: item.tier.size, ...pricesOf(item) })) }) }]
      })
  )
  console.log(provider, models.length)
}
writeFileSync(out, JSON.stringify(prices, null, 1) + '\n')
