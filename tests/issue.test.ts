import { expect, test } from 'vitest'
import { feedbackLink } from '../src/renderer/src/issue'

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
