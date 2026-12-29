import { useEffect, useRef, useState } from 'react'
import { apiHeaders, apiUrl, call } from './api'
import { makeTerminal } from './terminal'

// The Console tab of the control pane: the user's own terminal, in the project folder. The shell itself runs in the
// main process and goes on while this is not shown.
export function ConsoleTab({ folder, onEnd }: { folder: string | null; onEnd: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const opened = useRef(false)
  const ended = useRef(onEnd)
  ended.current = onEnd

  useEffect(() => {
    setError('')
    const element = box.current!
    const { terminal, fit } = makeTerminal(element, { cursorBlink: true })
    const leave = new AbortController()
    const resize = new ResizeObserver(() => fit.fit())
    const size = () => ({ folder, cols: terminal.cols, rows: terminal.rows })

    // One request at a time, so what is typed arrives in order.
    let typed = ''
    let sending = false
    const send = async () => {
      if (sending) return
      sending = true
      while (typed) {
        const text = typed
        typed = ''
        await call('/console/write', { folder, text }).catch(() => {})
      }
      sending = false
    }
    terminal.onData((text) => {
      typed += text
      void send()
    })
    // As in Windows Terminal: Ctrl+C copies when text is selected, and Ctrl+V pastes. The browser does both.
    terminal.attachCustomKeyEventHandler((event) => {
      const key = event.ctrlKey && !event.altKey ? event.key.toLowerCase() : ''
      return !(key === 'v' || (key === 'c' && terminal.hasSelection()))
    })

    const follow = async () => {
      try {
        const response = await fetch(`${apiUrl}/console`, {
          method: 'POST',
          headers: { ...apiHeaders, 'content-type': 'application/json' },
          body: JSON.stringify(size()),
          signal: leave.signal
        })
        if (!response.ok) throw new Error((await response.json()).error)
        const buildNumber = Number(response.headers.get('x-windows-build'))
        if (buildNumber) terminal.options.windowsPty = { backend: 'conpty', buildNumber }
        terminal.onResize(() => void call('/console/size', size()).catch(() => {}))
        const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
        for (let next = await reader.read(); !next.done; next = await reader.read()) terminal.write(next.value)
        ended.current()
      } catch (caught) {
        if (!leave.signal.aborted) setError(caught instanceof Error ? caught.message : String(caught))
      }
    }

    // The mono font has to be loaded before xterm.js measures its characters.
    void document.fonts.ready.then(() => {
      if (leave.signal.aborted) return
      terminal.open(element)
      fit.fit()
      resize.observe(element)
      // Only when it is opened, not when the chat goes to another project: the user is in the message box then.
      // After the click that opened it, which puts the focus on the tab.
      if (!opened.current) setTimeout(() => terminal.focus())
      opened.current = true
      void follow()
    })
    return () => {
      leave.abort()
      resize.disconnect()
      terminal.dispose()
    }
  }, [folder])

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background p-2 text-foreground">
      {error && (
        <p role="alert" className="mb-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div ref={box} role="group" aria-label="Console" className="min-h-0 flex-1 overflow-hidden bg-background" />
    </div>
  )
}
