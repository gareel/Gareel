import type { Provider } from './api'

// noTools: the model cannot use tools, which the agent needs, so it cannot be chosen.
export type Model = { id: string; name: string; noTools?: boolean }
// More models than this is a long list: it gets a search box.
export const LONG = 10

// The models the chat's menu shows first; the others sit under "More models". The user picks them on the Models page.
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
