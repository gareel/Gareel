import { parse } from 'yaml'

// The fields at the top of a markdown file, between two --- lines. Every value comes back as one line of text.
// Many published skills hold text that is not valid YAML, such as a colon in the description; those are read line by line.
export function frontMatter(text: string): (key: string) => string {
  const block = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
  let fields: Record<string, unknown> | null = null
  try {
    fields = parse(block, { logLevel: 'error' })
  } catch {
    // Read line by line below.
  }
  return (key) => {
    const value = fields
      ? fields[key]
      : block
          .match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1]
          .trim()
          .replace(/^["']|["']$/g, '')
    return typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : ''
  }
}
