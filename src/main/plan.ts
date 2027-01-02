import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { USE_ACTION } from './actions'

// Plan first: the agent looks around, proposes a plan, and changes nothing until the user approves it.
// The tools that change something stay listed, since a chat keeps its tool list (see pinned.ts), but refuse to run.

export const PLAN_TOOL = 'propose_plan'

export const planGuidance = `Plan mode is on. Only look: read files, search, and read the web. Tools that change files, run commands, use connectors or act on web pages are refused.
Find out what you need, ask the user when something important is unclear, and then call ${PLAN_TOOL} with your plan. Do not write the plan as an ordinary answer. For a question that needs no changes, just answer it.`

export const planTool = tool({
  description:
    'Show the user your plan and wait for their approval. Use it in plan mode, once you know enough. After approval plan mode is over and you carry out the plan.',
  inputSchema: z.object({
    plan: z
      .string()
      .min(1)
      .max(20_000)
      .describe('The plan in Markdown: what will change, in which files, the steps in order, and how you will check the result. Short and concrete.')
  }),
  execute: async () => 'The user approved this plan. Plan mode is over and all your tools work again. Carry out the plan now.'
})

const CHANGES = [
  'write',
  'edit',
  'edit_cells',
  'write_document',
  'run_command',
  'stop_process',
  'remember',
  'save_skill',
  'browser_click',
  'browser_type',
  'browser_press',
  USE_ACTION
]
const isChange = (name: string): boolean => CHANGES.includes(name) || name.includes('__')
const refusal = `Plan mode is on, so nothing can be changed yet. Show your plan with ${PLAN_TOOL} and wait for the user's approval.`

// Refused by the tool itself, so it does not depend on the model keeping to its instructions.
export function lookOnly(tools: ToolSet): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, item]) => {
      const run = item.execute as ((input: any, options: any) => unknown) | undefined
      if (isChange(name)) return [name, { ...item, execute: async () => Promise.reject(new Error(refusal)) }]
      // Python may calculate, but not save files.
      if (name === 'run_python')
        return [
          name,
          {
            ...item,
            execute: async (input: { save?: string[] }, options: unknown) => (input.save?.length ? Promise.reject(new Error(refusal)) : run!(input, options))
          }
        ]
      return [name, item]
    })
  ) as ToolSet
}

// A refused tool does not ask the user first.
export const lookOnlyApproval = (tools: ToolSet): Record<string, 'not-applicable'> =>
  Object.fromEntries(
    Object.keys(tools)
      .filter((name) => isChange(name) || name === 'run_python')
      .map((name) => [name, 'not-applicable' as const])
  )
