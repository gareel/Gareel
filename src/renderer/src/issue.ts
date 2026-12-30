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

// What to report of a crash: the error and where in Gareel's code it came from, without the folders on this computer.
export function crashReport(error: unknown): string {
  const [message, ...where] = (error instanceof Error ? (error.stack ?? String(error)) : String(error)).split(/\n\s+at /)
  const files = (text: string) => text.replace(/\b(file|https?):\/\/[^\s)]*\//g, '')
  return ['Gareel crashed', files(message).slice(0, 200), where.slice(0, 5).map(files).join('\n').slice(0, 400)].filter(Boolean).join('\n\n')
}
