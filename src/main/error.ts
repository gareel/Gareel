import { RetryError } from 'ai'

// All that Node and Chromium say when an answer breaks off halfway.
const BROKEN_OFF = /^(terminated|net::ERR_(INCOMPLETE_CHUNKED_ENCODING|CONTENT_LENGTH_MISMATCH|EMPTY_RESPONSE|CONNECTION_(RESET|CLOSED|ABORTED)))$/

export const errorOf = (error: unknown): string => {
  // After several tries, what went wrong the last time.
  if (RetryError.isInstance(error) && error.lastError) return errorOf(error.lastError)
  const text = error instanceof Error ? error.message : String(error)
  return BROKEN_OFF.test(text) ? 'The connection was lost before the answer was complete.' : text
}
