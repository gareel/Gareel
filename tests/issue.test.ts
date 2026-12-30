import { expect, test } from 'vitest'
import { crashReport, feedbackLink } from '../src/renderer/src/issue'

const about = 'Gareel 0.1.0 · Windows 11 Home'
const read = (text: string) => {
  const link = new URL(feedbackLink(text, about)!)
  return [link.origin + link.pathname, link.searchParams.get('title'), link.searchParams.get('body')]
}

test('the first line is the title, the rest goes below it with the versions', () => {
  const page = 'https://github.com/gareel/Gareel/issues/new'
  expect(read(' The timer is confusing & slow? ')).toEqual([page, 'The timer is confusing & slow?', about])
  expect(read('Timer\nIt shows twice.\n\nIn Code.')).toEqual([page, 'Timer', `It shows twice.\n\nIn Code.\n\n${about}`])
})

test('a long first line is cut at a word, and stays whole below it', () => {
  const text = 'the running time is shown twice '.repeat(5).trim()
  const [, title, body] = read(text)
  expect(title).toBe('the running time is shown twice the running time is shown twice the running…')
  expect(body).toBe(`${text}\n\n${about}`)
})

test('a text that does not fit in a link gives none', () => expect(feedbackLink('word '.repeat(500), about)).toBeNull())

test('a crash report names the error and the place in the code, not the folders on the computer', () => {
  const error = new TypeError("Cannot read 'Icon'")
  error.stack = `${error}\n    at Menu (file:///C:/Users/Sam%20Doe/Gareel/app.asar/out/renderer/assets/index-a1.js:88:12)\n    at file:///C:/Users/Sam/index-a1.js:9:1`
  expect(crashReport(error)).toBe("Gareel crashed\n\nTypeError: Cannot read 'Icon'\n\nMenu (index-a1.js:88:12)\nindex-a1.js:9:1")
  expect(crashReport('odd')).toBe('Gareel crashed\n\nodd')
  error.stack = `Error: ${'é'.repeat(5000)}\n    at ${'x'.repeat(5000)}`
  expect(feedbackLink(crashReport(error), about)).not.toBeNull()
})
