import { convertToModelMessages, generateText, type LanguageModel, type ToolSet } from 'ai'

// Compaction: when a chat nearly fills the model's context window, older messages are replaced
// by a summary, for the model only. The user still sees the whole chat.
// The summary is stored in a reply's metadata, so it is saved with the chat, copied by a branch
// and dropped by a rewind to before it.

export type Compaction = { summary: string; from: string } // from: id of the first message the model still sees

const FULL = 0.8 // share of the window at which to compact
const KEEP_TURNS = 2 // the latest user turns kept word for word

const compactionOf = (message: any): Compaction | undefined => message?.metadata?.compaction

// What the model sees: the latest summary, and the messages from where it ends.
export function visible(messages: any[]): { summary: string; messages: any[]; compaction?: Compaction } {
  const compaction = messages.map(compactionOf).filter(Boolean).at(-1)
  const start = compaction ? messages.findIndex((message) => message.id === compaction.from) : -1
  return start > 0 ? { summary: compaction!.summary, messages: messages.slice(start), compaction } : { summary: '', messages }
}

// Summarises all but the latest turns when the last request used most of the window.
// Returns nothing when there is no need, or nothing old enough to summarise.
// asked: the user asked for it, so also when there is room, and only the latest turn stays.
export async function compactIfFull(
  model: LanguageModel,
  messages: any[],
  summary: string,
  window: number,
  providerOptions?: Parameters<typeof generateText>[0]['providerOptions'],
  abortSignal?: AbortSignal,
  tools?: ToolSet, // How their results are shown to the model.
  asked = false
): Promise<Compaction | undefined> {
  const usage = messages.findLast((message) => message.metadata?.usage)?.metadata.usage
  if (!asked && (!usage?.context || usage.context / window < FULL)) return undefined
  const userStarts = messages.flatMap((message, index) => (message.role === 'user' ? [index] : []))
  const cut = userStarts.at(asked ? -1 : -KEEP_TURNS)
  if (!cut) return undefined
  const { text } = await generateText({
    model,
    providerOptions,
    abortSignal,
    system:
      'You summarise a conversation between a user and an assistant that works on their files, so the assistant can continue the work without the original messages.',
    messages: [
      ...(await convertToModelMessages(messages.slice(0, cut), { tools, ignoreIncompleteToolCalls: true })),
      {
        role: 'user',
        content: `${summary ? `An earlier summary, to merge in:\n${summary}\n\n` : ''}Summarise the conversation so far: the user's goals and preferences, decisions made, files read or changed and their current state, and what is still open. Keep exact names, paths and numbers. Be brief.`
      }
    ]
  })
  return { summary: text, from: messages[cut].id }
}
