import { Component, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { call, type Settings } from './api'
import { crashReport, feedbackLink } from './issue'

// Without this, an error while drawing the window leaves it empty. React only offers it as a class.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; error?: unknown }> {
  state: { failed: boolean; error?: unknown } = { failed: false }
  static getDerivedStateFromError = (error: unknown) => ({ failed: true, error })
  render = () => (this.state.failed ? <ErrorScreen error={this.state.error} /> : this.props.children)
}

function ErrorScreen({ error }: { error: unknown }) {
  const [about, setAbout] = useState('')
  useEffect(() => {
    call<Settings>('/settings').then(
      (settings) => setAbout(settings.about),
      () => undefined
    )
  }, [])
  const report = crashReport(error)
  return (
    <main className="flex h-screen flex-col">
      {/* The window has no title bar of its own to move it by. */}
      <div className="h-[44px] shrink-0 [-webkit-app-region:drag]" />
      <div role="alert" className="m-auto grid w-full max-w-md gap-4 p-6">
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">Gareel could not show this window. Your chats are still saved.</p>
        <pre className="max-h-40 overflow-auto rounded-md border p-3 text-xs whitespace-pre-wrap select-text">{report.split('\n\n')[1]}</pre>
        <div className="flex flex-wrap gap-2">
          <Button autoFocus onClick={() => location.reload()}>
            Reload
          </Button>
          <Button variant="outline" asChild>
            <a href={feedbackLink(report, about) ?? 'https://github.com/gareel/Gareel/issues/new'} target="_blank" rel="noreferrer">
              Report a problem
            </a>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Reporting opens a public issue on GitHub with this error. You can read it there before you submit it.</p>
      </div>
    </main>
  )
}
