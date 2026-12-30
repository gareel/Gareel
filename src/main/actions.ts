import { asSchema, tool, type ToolSet } from 'ai'
import { z } from 'zod'

// Connectors can bring a lot of actions, and listing them all in full costs tokens in every message.
// Above a few, the model gets only their names, and two tools: one to look an action up, one to use it.
// The AI SDK's own toolSearch() adds what it finds to the tool list during a reply and forgets it at the
// next one. A chat keeps its tool list (see pinned.ts), so here the list stays the same.

const MAX_LISTED = 10
const MAX_FOUND = 5
export const USE_ACTION = 'use_connector_action'

type Approval = Record<string, () => 'user-approval' | 'not-applicable'>
type Use = { action: string; input: Record<string, unknown> }

const wordsOf = (text: string): string[] =>
  text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

// The action with exactly this name, or else the ones that share most words with the query. A word in the name counts double.
export function findActions(actions: ToolSet, query: string): string[] {
  if (Object.hasOwn(actions, query.trim())) return [query.trim()]
  const asked = new Set(wordsOf(query))
  return Object.entries(actions)
    .map(([name, item]) => {
      const inName = wordsOf(name)
      const inText = wordsOf(typeof item.description === 'string' ? item.description : '')
      return { name, score: [...asked].reduce((sum, word) => sum + (inName.includes(word) ? 2 : 0) + (inText.includes(word) ? 1 : 0), 0) }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_FOUND)
    .map((item) => item.name)
}

// names: for the model's instructions, '' when the actions are listed in full.
export function shortList(actions: ToolSet, approval: Approval): { tools: ToolSet; approval: object; names: string } {
  const all = Object.keys(actions).sort()
  if (all.length <= MAX_LISTED) return { tools: actions, approval, names: '' }
  // What is wrong with a call that cannot work, such as one made without looking the action up. It is not worth asking the user about.
  const problemWith = async ({ action, input }: Use): Promise<string | undefined> => {
    if (!Object.hasOwn(actions, action)) return `There is no action ${action}. Your instructions list the names of all actions.`
    const schema = await asSchema(actions[action].inputSchema).jsonSchema
    const missing = schema.required?.filter((name) => input[name] === undefined) ?? []
    if (missing.length) return `Missing from the input: ${missing.join(', ')}. The action takes: ${JSON.stringify(schema)}`
    return undefined
  }
  const tools: ToolSet = {
    find_connector_action: tool({
      description:
        'Look up actions of the connectors before you use them: what they do and what input they take. Give the exact name of an action, or a few words to search for.',
      inputSchema: z.object({ query: z.string().min(1).max(200) }),
      execute: async ({ query }) => {
        const found = findActions(actions, query)
        if (!found.length) return 'Nothing matches. Your instructions list the names of all actions.'
        const details = found.map(async (name) => ({
          action: name,
          description: actions[name].description,
          input: await asSchema(actions[name].inputSchema).jsonSchema
        }))
        return JSON.stringify(await Promise.all(details))
      }
    }),
    [USE_ACTION]: tool({
      description: 'Use an action of a connector. Look it up with find_connector_action first, unless you already did in this chat.',
      inputSchema: z.object({
        action: z.string().describe('The exact name of the action'),
        input: z.record(z.string(), z.unknown()).describe('The input of the action, as its description says')
      }),
      execute: async (use, options) => {
        const problem = await problemWith(use)
        if (problem) throw new Error(problem)
        return actions[use.action].execute!(use.input, options)
      },
      // The same for every action: it turns an MCP result into what the model reads.
      toModelOutput: actions[all[0]].toModelOutput as any
    })
  }
  return {
    tools,
    approval: { [USE_ACTION]: async (use: Use) => ((await problemWith(use)) ? 'not-applicable' : approval[use.action]()) },
    names: all.join(', ')
  }
}
