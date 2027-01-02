import { tool } from 'ai'
import { expect, test } from 'vitest'
import { z } from 'zod'
import { lookOnly, lookOnlyApproval, PLAN_TOOL } from '../src/main/plan'

const names = [
  'read',
  'web_fetch',
  'browser_open',
  'write',
  'edit',
  'write_document',
  'run_command',
  'stop_process',
  'remember',
  'save_skill',
  'browser_click',
  'browser_type',
  'browser_press',
  'notion__create',
  'run_python',
  PLAN_TOOL
]

test('in plan mode only looking works, and refused tools do not ask first', async () => {
  const ran: string[] = []
  const tools = Object.fromEntries(names.map((name) => [name, tool({ inputSchema: z.any(), execute: async () => void ran.push(name) })]))
  const looking = lookOnly(tools)
  const run = (name: string, input: object = {}) =>
    (looking[name].execute as any)(input, {}).catch((error: Error) => expect(error.message).toContain('Plan mode'))
  for (const name of names) await run(name)
  await run('run_python', { save: ['a.txt'] })
  expect(ran).toEqual(['read', 'web_fetch', 'browser_open', 'run_python', PLAN_TOOL])
  const quiet = lookOnlyApproval(tools)
  expect(Object.keys(quiet)).toEqual(expect.arrayContaining(['write', 'run_command', 'notion__create', 'run_python']))
  expect(quiet[PLAN_TOOL]).toBeUndefined()
})
