import { EventEmitter } from 'node:events'
import type { ServerResponse } from 'node:http'
import type { UIMessageChunk } from 'ai'
import { expect, test } from 'vitest'
import { dropRun, followRun, isRunning, readyForRun, runMessages, startRun, steerRun, stopAllRuns, stopRun, type Run } from '../src/main/runs'

// A window following a reply: what it was sent, and whether it was told the reply ended.
class Window extends EventEmitter {
  status = 0
  text = ''
  ended = false
  writeHead(status: number) {
    this.status = status
    return this
  }
  write(text: string) {
    this.text += text
  }
  end() {
    this.ended = true
  }
}
const follow = (chatId: string): Window => {
  const window = new Window()
  followRun(chatId, window as unknown as ServerResponse)
  return window
}

// A reply the test writes itself. It ends when stopped, as the agent's does.
function begin(chatId: string) {
  let controller!: ReadableStreamDefaultController<UIMessageChunk>
  let run!: Run
  const stream = new ReadableStream<UIMessageChunk>({ start: (given) => void (controller = given) })
  const result = { cleaned: false, error: undefined as string | undefined, ended: false }
  startRun(
    chatId,
    [{ id: 'q' }],
    async (given) => {
      run = given
      run.signal.addEventListener('abort', () => controller.close())
      run.after.push(() => void (result.cleaned = true))
      return stream
    },
    (_, error) => Object.assign(result, { ended: true, error })
  )
  return { result, run: () => run, say: (delta: string) => controller.enqueue({ type: 'text-delta', id: '1', delta }), end: () => controller.close() }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

test('a reply goes on when its window leaves, and a window that comes back gets all of it once', async () => {
  const reply = begin('a')
  const first = follow('a')
  reply.say('one ')
  await tick()
  first.emit('close')
  reply.say('two ')
  await tick()
  expect(first.text).not.toContain('two')
  expect(runMessages('a')).toEqual([{ id: 'q' }])
  const second = follow('a')
  reply.say('three')
  reply.end()
  await tick()
  expect(second.text.match(/one |two |three/g)).toEqual(['one ', 'two ', 'three'])
  expect(second.text).toContain('[DONE]')
  expect(second.ended).toBe(true)
  expect(reply.result).toEqual({ cleaned: true, ended: true, error: undefined })
  expect(isRunning('a')).toBe(false)
  // Asked just before it ended: still there for a moment.
  expect(follow('a').text).toContain('three')
})

test('chats run side by side, with one reply at a time each', async () => {
  const one = begin('b1')
  const two = begin('b2')
  await tick()
  await expect(readyForRun('b1')).rejects.toThrow('still working')
  one.end()
  await tick()
  expect([isRunning('b1'), isRunning('b2')]).toEqual([false, true])
  await readyForRun('b1')
  two.end()
})

test('stop ends the reply without an error, and a message sent right after waits for that', async () => {
  const reply = begin('c')
  await tick()
  stopRun('c')
  await readyForRun('c')
  expect(reply.result).toEqual({ cleaned: true, ended: true, error: undefined })
})

test('a message can be sent to a reply being written, and to no other', async () => {
  const reply = begin('g')
  await tick()
  expect(steerRun('g', 'm1', 'Use blue')).toBe(true)
  expect(reply.run().heard).toEqual(['Use blue'])
  stopRun('g')
  expect(steerRun('g', 'm2', 'Too late')).toBe(false)
  expect(steerRun('none', 'm3', 'No reply')).toBe(false)
})

test('a failure before the reply starts reaches the window and the chat', async () => {
  let saved: string | undefined
  startRun(
    'd',
    [],
    () => Promise.reject(new Error('No model')),
    (_, error) => (saved = error)
  )
  const window = follow('d')
  await tick()
  expect(window.text).toContain('No model')
  expect(saved).toBe('No model')
})

test('deleting a chat stops its reply and marks it as not to be saved', async () => {
  const reply = begin('e')
  await tick()
  dropRun('e')
  await tick()
  expect(reply.run().dropped).toBe(true)
  expect(isRunning('e')).toBe(false)
})

test('quitting stops every reply and waits until they are saved', async () => {
  const replies = [begin('f1'), begin('f2')]
  await tick()
  await stopAllRuns()
  expect(replies.map((reply) => reply.result.ended)).toEqual([true, true])
})

test('no reply: nothing to follow', () => expect(follow('none').status).toBe(204))
