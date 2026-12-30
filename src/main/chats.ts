import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { sentMeanwhile } from './check'
import { writeSafely } from './save'
import { worktreeOf } from './worktrees'

// One JSON file per chat, so the user can read, copy or delete them by hand.
export type Chat = {
  id: string
  title: string
  folder: string | null
  allowEdits?: boolean
  // Works on its own: also commands run without asking, unless a check finds them risky (see review.ts).
  alone?: boolean
  // Plan first: nothing changes until the user approves a plan.
  plan?: boolean
  undone?: string[]
  updatedAt: number
  // Why the last reply failed, for a chat that was not open when it did.
  error?: string
  messages: any[]
}
// Where a chat belongs. In its own copy of a project, its folder is the copy, on this branch.
type Place = { project: string | null; branch?: string }
export function placeOf(folder: string | null): Place {
  const copy = worktreeOf(folder)
  return copy ? { project: copy.project, branch: copy.branch } : { project: folder }
}
export type ChatSummary = Pick<Chat, 'id' | 'title' | 'folder' | 'updatedAt'> & Place & { waiting: boolean }

const chatsDir = (): string => join(app.getPath('userData'), 'chats')

export function chatFile(id: string): string {
  if (!/^[\w-]+$/.test(id)) throw new Error('Invalid chat id')
  mkdirSync(chatsDir(), { recursive: true })
  return join(chatsDir(), `${id}.json`)
}

export const loadChat = (id: string): Chat => JSON.parse(readFileSync(chatFile(id), 'utf8'))

// A file that cannot be read, such as one damaged by a crash or edited by hand, is left out and left alone:
// it must not keep the other chats from showing.
function readable(id: string): Chat | undefined {
  try {
    const chat = loadChat(id)
    return Array.isArray(chat?.messages) ? chat : undefined
  } catch (error) {
    console.warn(`Could not read chat ${id}:`, error)
    return undefined
  }
}

function allChats(): Chat[] {
  if (!existsSync(chatsDir())) return []
  return readdirSync(chatsDir())
    .filter((name) => /^[\w-]+\.json$/.test(name))
    .flatMap((name) => readable(name.slice(0, -5)) ?? [])
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

// Waiting: the reply asked for an approval that has not been given.
const isWaiting = (chat: Chat): boolean => (chat.messages.at(-1)?.parts ?? []).some((part: any) => part.state === 'approval-requested')

export const listChats = (): ChatSummary[] =>
  allChats().map((chat) => ({
    id: chat.id,
    title: chat.title || 'New chat',
    folder: chat.folder,
    ...placeOf(chat.folder),
    updatedAt: chat.updatedAt,
    waiting: isWaiting(chat)
  }))

// Changes what is given and keeps the rest. A title, once set, stays: a rewound first message keeps the chat recognisable.
export function saveChat(
  id: string,
  change: Partial<Pick<Chat, 'title' | 'folder' | 'allowEdits' | 'alone' | 'plan' | 'undone' | 'messages' | 'error'>>
): void {
  const old = existsSync(chatFile(id)) ? readable(id) : undefined
  const messages = change.messages ?? old?.messages
  // Only settings, for a chat that has not started: nothing to keep yet.
  if (!messages) return
  const firstText = messages[0]?.parts?.find((part: any) => part.type === 'text')?.text ?? 'New chat'
  const chat: Chat = {
    folder: null,
    allowEdits: false,
    undone: [],
    ...old,
    ...change,
    id,
    // An emptied chat has no title, and gets one again from its next message.
    title: change.title ?? (old?.title || firstText.slice(0, 80)),
    updatedAt: Date.now(),
    messages
  }
  writeSafely(chatFile(id), JSON.stringify(chat, null, 2))
}

// Not for a new chat, or one that was emptied.
export const hasTitle = (id: string): boolean => existsSync(chatFile(id)) && !!readable(id)?.title

// A new name for a chat that still exists. Its place in the list, by last activity, stays.
export function renameChat(id: string, title: string): void {
  const chat = existsSync(chatFile(id)) ? readable(id) : undefined
  if (chat) writeSafely(chatFile(id), JSON.stringify({ ...chat, title }, null, 2))
}

const textOf = (message: any): string =>
  (message.parts ?? [])
    .map((part: any) => (part.type === 'text' ? part.text : sentMeanwhile(part)))
    .filter(Boolean)
    .join('\n')
const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

// For the user's own search: the chats that have every word in their title and one message together, newest first.
export type ChatHit = Pick<Chat, 'id' | 'title' | 'updatedAt'> & Place & { snippet: string }
export function findChats(query: string): ChatHit[] {
  const words = wordsOf(query)
  const hits: ChatHit[] = []
  for (const { id, title, folder, updatedAt, messages } of allChats()) {
    const has = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word))
    const text = has(title) ? '' : messages.map(textOf).find((item) => has(`${title}\n${item}`))
    if (text === undefined) continue
    const at = Math.min(...words.map((word) => text.toLowerCase().indexOf(word)).filter((index) => index >= 0))
    const snippet = text ? (at > 30 ? '…' : '') + text.slice(Math.max(0, at - 30), at + 120).replace(/\s+/g, ' ') : ''
    hits.push({ id, title: title || 'New chat', ...placeOf(folder), updatedAt, snippet })
    if (hits.length === 30) break
  }
  return hits
}

// Earlier chats, by words: each hit is a message that has every word, with its chat and a snippet.
// Plain text matching over the saved files, so it needs no index and finds exact names and terms.
export function searchChats(query: string, except: string): string {
  const words = wordsOf(query)
  if (!words.length) throw new Error('Give one or more words to search for.')
  const hits: string[] = []
  for (const chat of allChats()) {
    if (chat.id === except) continue
    for (const message of chat.messages) {
      const text = textOf(message)
      const lower = text.toLowerCase()
      if (!words.every((word) => lower.includes(word))) continue
      const at = lower.indexOf(words[0])
      const snippet = text
        .slice(Math.max(0, at - 150), at + 250)
        .replace(/\s+/g, ' ')
        .trim()
      const date = new Date(chat.updatedAt).toISOString().slice(0, 10)
      hits.push(`"${chat.title}" (${date}${chat.folder ? `, folder ${chat.folder}` : ''}), ${message.role}: …${snippet}…`)
      if (hits.length >= 10) return hits.join('\n\n') + '\n\nMore matches left out; search with more specific words.'
    }
  }
  return hits.length ? hits.join('\n\n') : 'No earlier chat has all of these words.'
}

// A tool call a stopped or interrupted reply left without a result. Models refuse a history with one,
// so it gets a result that says what happened. The last message is left alone while it is the assistant's:
// that reply is about to continue with its approved calls.
export function closeOpenCalls(messages: any[]): any[] {
  const reasons: Record<string, string> = {
    'input-available': 'Stopped before this finished. It may have been carried out in part.',
    'approval-requested': 'Not carried out: the user went on without approving it.',
    'approval-responded': 'Stopped before this finished. It may have been carried out in part.'
  }
  return messages.map((message, index) => {
    if (message.role !== 'assistant' || index === messages.length - 1) return message
    if (!(message.parts ?? []).some((part: any) => part.toolCallId && reasons[part.state])) return message
    return {
      ...message,
      parts: message.parts.map((part: any) => {
        if (!part.toolCallId || !reasons[part.state]) return part
        const { approval: _, ...call } = part
        return { ...call, state: 'output-error', errorText: reasons[part.state] }
      })
    }
  })
}

// A readable copy for pasting into a message: the text, and one line per tool call.
export function chatAsText(chat: Chat): string {
  const lines = [`# ${chat.title}`, chat.folder ? `Folder: ${chat.folder}` : 'No folder']
  for (const message of chat.messages) {
    lines.push('', message.role === 'user' ? '## You' : '## Assistant')
    for (const part of message.parts ?? []) {
      if (part.type === 'text') lines.push(part.text)
      if (sentMeanwhile(part)) lines.push('', '## You', sentMeanwhile(part), '', '## Assistant')
      if (part.type.startsWith('tool-')) {
        const states: Record<string, string> = { 'output-available': 'ok', 'output-denied': 'declined', 'approval-requested': 'waiting for approval' }
        const result = part.errorText ? `error: ${part.errorText}` : (states[part.state] ?? part.state)
        lines.push(`[${part.type.slice(5)} ${JSON.stringify(part.input)} -> ${result}]`)
      }
    }
  }
  return lines.join('\n')
}
