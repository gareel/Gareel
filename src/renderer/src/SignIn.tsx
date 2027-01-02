import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { call, type Settings } from './api'
import { errorOf } from './text'

// Opens the browser to sign in to a model provider, and waits for it. path: the provider's own route.
type Props = {
  path: string
  input?: object
  className?: string
  onSaved: (settings: Settings) => void
  onError: (text: string) => void
  children: React.ReactNode
}
export function SignInButton({ path, input = {}, className, onSaved, onError, children }: Props) {
  const [waiting, setWaiting] = useState(false)
  // Leaving the page ends the wait. Only then: another button's sign-in can have taken over from this one.
  const busy = useRef(false)
  useEffect(() => () => void (busy.current && call('/sign-in/cancel', {})), [])
  async function signIn() {
    setWaiting((busy.current = true))
    onError('')
    try {
      onSaved(await call<Settings>(path, input))
    } catch (caught) {
      const text = errorOf(caught)
      if (!text.includes('was cancelled')) onError(text)
    } finally {
      setWaiting((busy.current = false))
    }
  }
  if (waiting)
    return (
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <span role="status">Finish in your browser...</span>
        <Button type="button" size="sm" variant="ghost" onClick={() => void call('/sign-in/cancel', {})}>
          Cancel
        </Button>
      </span>
    )
  return (
    <Button type="button" onClick={() => void signIn()} className={className}>
      {children}
    </Button>
  )
}
