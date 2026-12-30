import type { Provider } from './api'

// noTools: the model cannot use tools, which the agent needs, so it cannot be chosen.
export type Model = { id: string; name: string; noTools?: boolean }
// More models than this is a long list: it gets a search box.
export const LONG = 10

// The menu shows this many at once, and the others under More models.
const FIRST = 5

// The first ones as they are listed. A model in use further down takes the last place, so it is always in sight.
export function split<T extends { id: string }>(models: T[], inUse?: string): { first: T[]; more: T[] } {
  const at = models.findIndex((model) => model.id === inUse)
  const first = at < FIRST ? models.slice(0, FIRST) : [...models.slice(0, FIRST - 1), models[at]]
  return { first, more: models.filter((model) => !first.includes(model)) }
}

// The models the chat's menu shows. The user switches them on and off on the Models page.
// Until then: the newest of each Claude family, as Anthropic lists the newest first. Elsewhere the whole list, or
// only the model in use when the list is long.
export function shortlist(models: Model[], provider: Pick<Provider, 'type' | 'model' | 'shortlist'>): string[] {
  if (provider.shortlist) return provider.shortlist
  if (provider.type !== 'anthropic') return models.length > LONG ? [provider.model] : models.map((model) => model.id)
  const family = (model: Model) =>
    model.name
      .replace(/[\d.]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  return models.filter((model, at) => models.findIndex((other) => family(other) === family(model)) === at).map((model) => model.id)
}
