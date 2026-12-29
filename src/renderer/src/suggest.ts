// What to suggest while the user types: files after @, commands and skills after / at the start of the message.

export type Command = 'clear' | 'compact' | 'plan' | 'feedback'
export const COMMANDS: { name: Command; note: string }[] = [
  { name: 'compact', note: 'Summarise the chat for the model, to make room' },
  { name: 'plan', note: 'Plan before changing anything; again to stop' },
  { name: 'feedback', note: 'Tell us about a problem or idea in Gareel; the AI writes it out' },
  { name: 'clear', note: 'Empty this chat; the messages go to the Recycle Bin' }
]

// A message that is a command. /plan and /feedback take text after them: the task to plan, and what to tell.
export function commandIn(message: string): { name: Command; text: string } | null {
  const found = message.trim().match(/^\/(?:(clear|compact)|(plan|feedback)(?:\s+([\s\S]+))?)$/)
  return found ? { name: (found[1] ?? found[2]) as Command, text: found[3] ?? '' } : null
}

export type Asked = { kind: 'file' | 'skill'; query: string; start: number }

export function askedFor(text: string, caret: number): Asked | null {
  const before = text.slice(0, caret)
  const skill = before.match(/^\/([\w-]*)$/)
  if (skill) return { kind: 'skill', query: skill[1], start: 0 }
  const file = before.match(/(?:^|[\s(])@([^\s@]*)$/)
  return file ? { kind: 'file', query: file[1], start: caret - file[1].length - 1 } : null
}

// A name that starts with the words comes first, then a name that has them, then a path that has them; short ones first.
export function best<T>(items: T[], textOf: (item: T) => string, query: string, limit = 8): T[] {
  const wanted = query.toLowerCase()
  const score = (item: T): number => {
    const path = textOf(item).toLowerCase()
    const at = path.slice(path.lastIndexOf('/') + 1).indexOf(wanted)
    return at === 0 ? 0 : at > 0 ? 1 : path.includes(wanted) ? 2 : 3
  }
  return items
    .map((item) => ({ item, score: score(item), length: textOf(item).length }))
    .filter((one) => one.score < 3)
    .sort((a, b) => a.score - b.score || a.length - b.length)
    .slice(0, limit)
    .map((one) => one.item)
}

// A path with spaces gets quotes, so its end is clear.
export const mention = (path: string): string => (/\s/.test(path) ? `@"${path}"` : `@${path}`)
