import type { ServerResponse } from 'node:http'
import { experimental_createSteering as createSteering, UI_MESSAGE_STREAM_HEADERS, type UIMessageChunk } from 'ai'
import { errorOf } from './error'

// Replies being written. A reply belongs to the main process, not to the window: it goes on when the user opens
// another chat, and several chats can work at once. A window that opens the chat gets the reply from its start.

export type Run = {
  chatId: string
  // The chat as it was when the reply began: what the reply so far is added to.
  messages: any[]
  signal: AbortSignal
  // Its chat was deleted: nothing more may be saved.
  dropped: boolean
  // Adds messages to the reply while it is written. Made with the run, so one sent before the model starts is not lost.
  steering: ReturnType<typeof createSteering>
  // What the user sent that way.
  heard: string[]
  // Called when the reply ends, however it ends.
  after: (() => unknown)[]
}
type ActiveRun = Run & { stop: AbortController; finished: boolean; done: Promise<void>; frames: string[]; followers: Set<ServerResponse> }

// How long a finished reply can still be followed, for a window that asked just before it ended.
const KEEP_MS = 30_000

const runs = new Map<string, ActiveRun>()
// Goes up when the chat list has something new to show, so the window knows when to ask for it.
let version = 0
export const chatsVersion = (): number => version
export const chatsChanged = (): void => void version++

const active = (chatId: string): ActiveRun | undefined => {
  const run = runs.get(chatId)
  return run && !run.finished ? run : undefined
}
export const isRunning = (chatId: string): boolean => active(chatId) !== undefined
export const runningCount = (): number => [...runs.values()].filter((run) => !run.finished).length
export const runMessages = (chatId: string): any[] | undefined => active(chatId)?.messages

// One reply at a time per chat. One that was just stopped is waited for.
export async function readyForRun(chatId: string): Promise<void> {
  const run = active(chatId)
  if (run?.signal.aborted) await run.done
  if (isRunning(chatId)) throw new Error('This chat is still working on a reply.')
}

export function startRun(
  chatId: string,
  messages: any[],
  reply: (run: Run) => Promise<ReadableStream<UIMessageChunk>>,
  ended: (run: Run, error: string | undefined) => void
): void {
  const stop = new AbortController()
  const run: ActiveRun = {
    chatId,
    messages,
    signal: stop.signal,
    stop,
    dropped: false,
    steering: createSteering(),
    heard: [],
    after: [],
    finished: false,
    done: Promise.resolve(),
    frames: [],
    followers: new Set()
  }
  const send = (frame: string): void => {
    run.frames.push(frame)
    for (const follower of run.followers) follower.write(frame)
  }
  const sendChunk = (chunk: UIMessageChunk): void => send(`data: ${JSON.stringify(chunk)}\n\n`)

  runs.set(chatId, run)
  chatsChanged()
  run.done = (async () => {
    let error: string | undefined
    try {
      const reader = (await reply(run)).getReader()
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        if (next.value.type === 'error') error = next.value.errorText
        sendChunk(next.value)
      }
    } catch (caught) {
      // Stopping is not a failure.
      if (!run.signal.aborted) {
        error = errorOf(caught)
        sendChunk({ type: 'error', errorText: error })
      }
    }
    for (const clean of run.after) await (async () => clean())().catch(() => {})
    try {
      ended(run, error)
    } catch (caught) {
      sendChunk({ type: 'error', errorText: `The reply could not be saved: ${errorOf(caught)}` })
    }
    run.finished = true
    chatsChanged()
    send('data: [DONE]\n\n')
    for (const follower of run.followers) follower.end()
    run.followers.clear()
    setTimeout(() => runs.get(chatId) === run && runs.delete(chatId), KEEP_MS).unref()
  })()
}

// Sends the reply so far, and then the rest as it comes. Closing the window's request ends the following, not the reply.
export function followRun(chatId: string, res: ServerResponse): void {
  const run = runs.get(chatId)
  if (!run) return void res.writeHead(204).end()
  res.writeHead(200, UI_MESSAGE_STREAM_HEADERS)
  if (run.frames.length) res.write(run.frames.join(''))
  if (run.finished) return void res.end()
  run.followers.add(res)
  res.on('close', () => run.followers.delete(res))
}

// A message from the user while the reply is written. The agent reads it before its next step, and it then shows in
// the reply under this id. One that comes too late never shows there; the window sees that and sends it itself.
export function steerRun(chatId: string, id: string, text: string): boolean {
  const run = active(chatId)
  if (!run || run.signal.aborted) return false
  run.heard.push(text)
  void run.steering.steer(text, { id })
  return true
}

export const stopRun = (chatId: string): void => active(chatId)?.stop.abort()

export function dropRun(chatId: string): void {
  const run = active(chatId)
  if (!run) return
  run.dropped = true
  run.stop.abort()
}

// Waits, briefly, until a stopped reply does nothing more.
export const endOfRun = (chatId: string): Promise<unknown> => Promise.race([runs.get(chatId)?.done, new Promise((resolve) => setTimeout(resolve, 5000))])

// Before quitting: stops every reply and waits, briefly, until each is saved.
export async function stopAllRuns(): Promise<void> {
  const working = [...runs.values()].filter((run) => !run.finished)
  for (const run of working) run.stop.abort()
  await Promise.race([Promise.all(working.map((run) => run.done)), new Promise((resolve) => setTimeout(resolve, 3000))])
}
