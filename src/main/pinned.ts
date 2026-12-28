import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { asSchema, jsonSchema, tool, type ToolSet } from 'ai'
import { app } from 'electron'
import { writeSafely } from './save'

// A chat keeps the instructions and tool list it started with.
// Newer models reuse their earlier reasoning only while everything sent before it is unchanged,
// and an unchanged start is also what providers cache. So changes are added, never edited in:
// - a change to memory, skills, folder instructions, connectors or undone changes reaches the model
//   as a note at the start of the user's next message, and stays there;
// - a tool that appears during the chat goes at the end of the list; one that disappears stays
//   listed and answers that it is gone.
// The start is set again after compaction, which replaces the earlier history anyway.

// What can change during a chat: a heading per part, with its current text ('' for none).
export type Context = Record<string, string>

type ToolSpec = { name: string; description: string; schema: unknown }
type Note = { text: string; context: Context }
type Pinned = { from: string | null; system: string; context: Context; tools: ToolSpec[]; notes: Record<string, Note> }

function pinnedFile(chatId: string): string {
  if (!/^[\w-]+$/.test(chatId)) throw new Error('Invalid chat id')
  const dir = join(app.getPath('userData'), 'pinned')
  mkdirSync(dir, { recursive: true })
  return join(dir, `${chatId}.json`)
}

export const removePinned = (chatId: string): void => rmSync(pinnedFile(chatId), { force: true })

// A branch starts with the same history, so it keeps the same start.
export function copyPinned(fromChatId: string, toChatId: string): void {
  if (existsSync(pinnedFile(fromChatId)) && !existsSync(pinnedFile(toChatId))) copyFileSync(pinnedFile(fromChatId), pinnedFile(toChatId))
}

export const sections = (context: Context): string =>
  Object.entries(context)
    .filter(([, text]) => text)
    .map(([heading, text]) => `\n\n${heading}\n${text}`)
    .join('')

// One that cannot be read is made again, as for a new chat.
function readPinned(file: string): Pinned | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

async function specsOf(tools: ToolSet): Promise<ToolSpec[]> {
  return Promise.all(
    Object.entries(tools).map(async ([name, item]) => ({
      name,
      description: typeof item.description === 'string' ? item.description : '',
      schema: await asSchema(item.inputSchema).jsonSchema
    }))
  )
}

function changes(before: Context, now: Context): string {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((heading) => (before[heading] ?? '') !== (now[heading] ?? ''))
  if (!changed.length) return ''
  return ['Update from Gareel. This replaces what you were told before about:', ...changed.map((heading) => `${heading}\n${now[heading] || 'None.'}`)].join(
    '\n\n'
  )
}

// The tools as first listed, in the same order. Each runs the current tool of that name.
function fixedTools(specs: ToolSpec[], current: ToolSet, currentSpecs: ToolSpec[]): ToolSet {
  const same = (spec: ToolSpec): boolean => JSON.stringify(spec) === JSON.stringify(currentSpecs.find((item) => item.name === spec.name))
  const gone = (name: string) => async (): Promise<never> => {
    throw new Error(`The tool ${name} is not available any more.`)
  }
  return Object.fromEntries(
    specs.map((spec) => [
      spec.name,
      current[spec.name] && same(spec)
        ? current[spec.name]
        : tool({
            description: spec.description,
            inputSchema: jsonSchema(spec.schema as any),
            execute: (current[spec.name]?.execute as any) ?? gone(spec.name),
            toModelOutput: current[spec.name]?.toModelOutput as any
          })
    ])
  )
}

// messages: what the model sees, from the compaction point (from) on.
export async function pin(input: {
  chatId: string
  messages: any[]
  from: string | null
  system: (context: Context) => string
  context: Context
  tools: ToolSet
}): Promise<{ system: string; tools: ToolSet; messages: any[] }> {
  const { chatId, messages, from, context, tools } = input
  const file = pinnedFile(chatId)
  const currentSpecs = await specsOf(tools)
  let pinned = readPinned(file)
  if (!pinned || pinned.from !== from) pinned = { from, system: input.system(context), context, tools: currentSpecs, notes: {} }

  // Changes are noticed when the user sends a message. A reply that continues after an approval,
  // or a retry of the same message, gets exactly what was sent before.
  const last = messages.at(-1)
  if (last?.role === 'user' && !pinned.notes[last.id]) {
    const earlier = messages
      .slice(0, -1)
      .map((message) => pinned!.notes[message.id])
      .filter(Boolean)
      .at(-1)
    const text = changes(earlier?.context ?? pinned.context, context)
    if (text) pinned.notes[last.id] = { text, context }
    const listed = new Set(pinned.tools.map((spec) => spec.name))
    pinned.tools.push(...currentSpecs.filter((spec) => !listed.has(spec.name)))
  }
  writeSafely(file, JSON.stringify(pinned, null, 2))

  const notes = pinned.notes
  return {
    system: pinned.system,
    tools: fixedTools(pinned.tools, tools, currentSpecs),
    messages: messages.map((message) =>
      notes[message.id] && message.role === 'user' ? { ...message, parts: [{ type: 'text', text: notes[message.id].text }, ...message.parts] } : message
    )
  }
}
