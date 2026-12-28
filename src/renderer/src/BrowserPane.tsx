import { useEffect, useRef, useState } from 'react'
import { Tip } from '@/components/tip'
import { ArrowLeftIcon, ArrowRightIcon, MousePointerClickIcon, RotateCwIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { call } from './api'

// The Browser tab of the control pane. The page itself is a native view the main process lays over
// the empty slot below the toolbar; this component only draws the toolbar and reports where the
// slot is, or that something covers it, such as a dialog or a menu.

export type BrowserState = { open: boolean; url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; agent: string }

// Polls the pane's state, so it opens when the agent opens a page and shows what the agent does.
export function useBrowserState(): [BrowserState | null, (state: BrowserState) => void] {
  const [state, setState] = useState<BrowserState | null>(null)
  useEffect(() => {
    let stopped = false
    const poll = async () => {
      try {
        const next = await call<BrowserState>('/browser')
        if (!stopped) setState(next)
      } catch {
        // The next poll tries again.
      }
    }
    void poll()
    const timer = setInterval(poll, 700)
    return () => ((stopped = true), clearInterval(timer))
  }, [])
  return [state, setState]
}

const OVERLAYS = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-radix-popper-content-wrapper]'
const overlaps = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

export function BrowserPane({ state, onState }: { state: BrowserState; onState: (state: BrowserState) => void }) {
  const slot = useRef<HTMLDivElement>(null)
  const [address, setAddress] = useState(state.url)
  const [editing, setEditing] = useState(false)
  // With no page yet, the slot shows its hint instead of a blank page.
  const hasPage = useRef(false)
  hasPage.current = state.url !== '' && state.url !== 'about:blank'

  useEffect(() => {
    if (!editing) setAddress(state.url === 'about:blank' ? '' : state.url)
  }, [state.url, editing])

  // Tells the main process where the slot is whenever it moves, resizes, or gets covered.
  useEffect(() => {
    let last = ''
    const report = () => {
      const element = slot.current
      if (!element) return
      const box = element.getBoundingClientRect()
      const covered = [...document.querySelectorAll(OVERLAYS)].some((overlay) => overlaps(overlay.getBoundingClientRect(), box))
      // While the line beside the pane is dragged, the page steps aside: the native view would catch the mouse and end the drag.
      const dragging = document.querySelector('[data-separator="active"]') !== null
      const place = {
        visible: hasPage.current && box.width > 0 && box.height > 0 && !covered && !dragging,
        bounds: { x: box.left, y: box.top, width: box.width, height: box.height }
      }
      const key = JSON.stringify(place)
      if (key !== last) {
        last = key
        void call<BrowserState>('/browser/place', place).then(onState)
      }
    }
    const resize = new ResizeObserver(report)
    if (slot.current) resize.observe(slot.current)
    const mutations = new MutationObserver(report)
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'data-state', 'data-separator'] })
    window.addEventListener('resize', report)
    const timer = setInterval(report, 500)
    report()
    return () => {
      resize.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', report)
      clearInterval(timer)
      void call('/browser/place', { visible: false })
    }
  }, [onState])

  const command = (action: string, url?: string) => void call<BrowserState>('/browser/command', { action, url }).then(onState)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b p-1.5">
        <Tip label="Back">
          <span className="inline-flex">
            <Button variant="ghost" size="icon-sm" aria-label="Back" disabled={!state.canGoBack} onClick={() => command('back')}>
              <ArrowLeftIcon />
            </Button>
          </span>
        </Tip>
        <Tip label="Forward">
          <span className="inline-flex">
            <Button variant="ghost" size="icon-sm" aria-label="Forward" disabled={!state.canGoForward} onClick={() => command('forward')}>
              <ArrowRightIcon />
            </Button>
          </span>
        </Tip>
        <Tip label={state.loading ? 'Stop' : 'Reload'}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={state.loading ? 'Stop' : 'Reload'}

            onClick={() => command(state.loading ? 'stop' : 'reload')}
          >
            {state.loading ? <XIcon /> : <RotateCwIcon />}
          </Button>
        </Tip>
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (address.trim()) command('go', address)
            ;(document.activeElement as HTMLElement | null)?.blur()
          }}
        >
          <Input
            aria-label="Address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onFocus={(event) => (setEditing(true), event.target.select())}
            onBlur={() => setEditing(false)}
            placeholder="Search or type an address"
            className="h-8 font-mono text-xs"
          />
        </form>
      </div>
      {state.agent && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-primary/10 px-3 py-1.5 text-xs" role="status">
          <MousePointerClickIcon className="size-3.5 text-primary" />
          <span className="truncate">{state.agent}</span>
        </div>
      )}
      <div ref={slot} className="relative min-h-0 flex-1 bg-white">
        {(!state.url || state.url === 'about:blank') && (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-neutral-500">
            Pages open here, for you and the assistant. Sign-ins here stay in this browser only.
          </p>
        )}
      </div>
    </div>
  )
}
