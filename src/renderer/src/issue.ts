// Feedback becomes an issue on GitHub: a link opens its own "new issue" page, filled in.
// The user reads it there and submits it under their own name; Gareel sends nothing.

// Windows does not open a longer link.
const MAX_LINK = 2081

// The first line is the title, cut at a word if it is long; then the whole text goes below it.
// null when the text does not fit in a link.
export function feedbackLink(text: string, about: string): string | null {
  const [first, ...rest] = text.trim().split('\n')
  const short = first.length <= 80
  const title = short ? first.trim() : `${first.slice(0, 80).replace(/\s+\S*$/, '')}…`
  const body = [short ? rest.join('\n').trim() : text.trim(), about].filter(Boolean).join('\n\n')
  const link = `https://github.com/gareel/Gareel/issues/new?${new URLSearchParams({ title, body })}`
  return link.length <= MAX_LINK ? link : null
}
