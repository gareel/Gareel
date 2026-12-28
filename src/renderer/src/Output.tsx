import { useEffect, useRef, useState } from 'react'
import { XIcon } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Button } from '@/components/ui/button'
import { call } from './api'

type Output = { text: string; total: number; running: boolean; exitCode: number | null; command: string }

// xterm.js reads only hex and rgb colours; the theme's colours are oklch. A canvas turns any CSS colour into rgb.
function rgb(color: string): string {
  const context = document.createElement('canvas').getContext('2d')!
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

// The live output of a command Gareel runs, drawn the way a terminal draws it. Read-only: commands go through the assistant.
export function OutputView({ id, onClose }: { id: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ command: string; status: string } | null>(null)

  useEffect(() => {
    const element = box.current!
    const style = getComputedStyle(element)
    const terminal = new Terminal({
      convertEol: true,
      disableStdin: true,
      cursorInactiveStyle: 'none',
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono'),
      fontSize: 12,
      scrollback: 5000,
      theme: { background: rgb(style.backgroundColor), foreground: rgb(style.color), selectionBackground: 'rgba(128, 128, 128, 0.4)' }
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.write('\x1b[?25l') // no cursor: nothing is typed here
    const resize = new ResizeObserver(() => fit.fit())

    let live = true
    let from = 0
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const output = await call<Output>('/processes/output', { id, from })
        if (!live) return
        if (output.text) terminal.write(output.text)
        from = output.total
        setState({ command: output.command, status: output.running ? 'Running' : `Exited with code ${output.exitCode}` })
        if (output.running) timer = setTimeout(poll, 500)
      } catch (error) {
        if (live) setState({ command: '', status: error instanceof Error ? error.message : String(error) })
      }
    }

    // The mono font has to be loaded before xterm.js measures its characters.
    void document.fonts.ready.then(() => {
      if (!live) return
      terminal.open(element)
      fit.fit()
      resize.observe(element)
      void poll()
    })
    return () => {
      live = false
      clearTimeout(timer)
      resize.disconnect()
      terminal.dispose()
    }
  }, [id])

  return (
    <section aria-label="Command output" className="mb-2 overflow-hidden rounded-md border">
      <header className="flex items-center gap-2 border-b bg-muted/40 px-2 py-1 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono">{state?.command}</span>
        <span className="shrink-0 text-muted-foreground">{state?.status}</span>
        <Button variant="ghost" size="icon-xs" aria-label="Close output" onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <div ref={box} className="h-56 bg-background p-1 text-foreground" />
    </section>
  )
}
