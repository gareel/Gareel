import { lazy, Suspense, useEffect, useState } from 'react'
import { Tip } from '@/components/tip'
import { SquareTerminalIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { call } from './api'

// With the terminal, which is large, so it loads when it is first shown.
const OutputView = lazy(() => import('./Output').then((module) => ({ default: module.OutputView })))

type ProcessInfo = { id: string; command: string; folder: string; port?: number; running: boolean }

// Commands Gareel is running, such as servers, with a way to watch their output, open and stop them.
export function Processes({ onShowBrowser }: { onShowBrowser: () => void }) {
  const [processes, setProcesses] = useState<ProcessInfo[]>([])
  // The command whose output is shown; it stays open after the command ends, to read how it ended.
  const [viewing, setViewing] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const load = () =>
      call<ProcessInfo[]>('/processes')
        .then((list) => live && setProcesses(list.filter((item) => item.running)))
        .catch(() => {})
    load()
    const timer = setInterval(load, 2000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])

  if (!processes.length && !viewing) return null
  const stop = (id: string) => void call('/processes/stop', { id }).then(() => setProcesses((list) => list.filter((item) => item.id !== id)))
  const open = async (port: number) => {
    onShowBrowser()
    await call('/browser/place', { open: true })
    await call('/browser/command', { action: 'go', url: `http://localhost:${port}` })
  }

  return (
    <>
      <Suspense>{viewing && <OutputView key={viewing} id={viewing} onClose={() => setViewing(null)} />}</Suspense>
      {processes.length > 0 && (
        <ul aria-label="Running commands" className="mb-2 space-y-1">
          {processes.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-md border bg-muted/40 px-2 py-1 text-xs">
              <SquareTerminalIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <Tip label={`${item.command}\n${item.folder}`} delay={500}>
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left font-mono hover:underline"
                  aria-expanded={viewing === item.id}
                  onClick={() => setViewing(viewing === item.id ? null : item.id)}
                >
                  {item.command}
                </button>
              </Tip>
              {item.port && (
                <Button variant="ghost" size="xs" onClick={() => void open(item.port!)}>
                  localhost:{item.port}
                </Button>
              )}
              <Button variant="ghost" size="xs" onClick={() => stop(item.id)}>
                Stop
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
