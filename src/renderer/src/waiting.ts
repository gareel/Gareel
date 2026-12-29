import { useEffect, useRef, useState } from 'react'
import type { UIMessage } from 'ai'
import { call } from './api'

// Messages the user sends while a reply is written. The agent reads each one before its next step; it then shows in the
// reply, under the same id. One that came too late is sent as the next message, or goes back in the input box after a
// stop or an error. While the reply waits for an approval, they wait too.

type Waiting = { id: string; text: string }

// Kept here as well, so they are still there when the user opens another chat and comes back.
const kept = new Map<string, Waiting[]>()

export function useWaiting(chat: {
  id: string
  messages: UIMessage[]
  busy: boolean
  // The reply was stopped or failed.
  broken: () => boolean
  send: (text: string) => void
  putBack: (text: string) => void
}) {
  const { id, messages, busy } = chat
  const [list, setList] = useState<Waiting[]>(() => kept.get(id) ?? [])
  useEffect(() => void kept.set(id, list), [id, list])
  const arrived = new Set(messages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'steering-message' ? [part.id] : []))))
  const waiting = list.filter((item) => !arrived.has(item.id))
  const ids = waiting.map((item) => item.id).join()

  // Again until it is taken: a reply that goes on after an approval needs a moment to start.
  const taken = useRef(new Set<string>())
  useEffect(() => {
    if (!busy) return taken.current.clear()
    const pass = () => {
      for (const item of waiting.filter((one) => !taken.current.has(one.id)))
        void call<{ sent: boolean }>(`/chat/${id}/steer`, item)
          .then(({ sent }) => void (sent && taken.current.add(item.id)))
          .catch(() => {})
    }
    pass()
    const timer = setInterval(pass, 1000)
    return () => clearInterval(timer)
  }, [busy, ids])

  const wasBusy = useRef(false)
  useEffect(() => {
    if (busy) return void (wasBusy.current = true)
    if (!waiting.length || messages.at(-1)?.parts.some((part) => 'state' in part && part.state?.startsWith('approval-'))) return
    const text = waiting.map((item) => item.text).join('\n\n')
    setList([])
    if (wasBusy.current && !chat.broken()) chat.send(text)
    else chat.putBack(text)
  }, [busy, ids, messages])

  return {
    waiting,
    add: (text: string) => setList([...waiting, { id: crypto.randomUUID(), text }]),
    // All of them, to send along with a new message.
    take: () => {
      setList([])
      return waiting.map((item) => item.text)
    }
  }
}
