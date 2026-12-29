import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { call } from './api'
import { feedbackLink } from './issue'

type Props = {
  // The versions, for the last line of the issue.
  about: string
  open: boolean
  onOpenChange: (open: boolean) => void
  // From /feedback: the model writes this out, and the user checks it here.
  asked?: { chatId: string; note: string }
}

export function Feedback({ about, open, onOpenChange, asked }: Props) {
  // Kept when the window is closed, so a half-written text is still there.
  const [text, setText] = useState('')
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!asked) return
    let latest = true
    setText(asked.note)
    setError('')
    setWriting(true)
    call<{ text: string }>('/feedback', asked)
      .then(
        (draft) => latest && setText(draft.text),
        // Without a model that works, the user's own words are still good feedback.
        (caught) => latest && setError(`The AI could not write it out: ${caught instanceof Error ? caught.message : String(caught)}`)
      )
      .finally(() => latest && setWriting(false))
    return () => void (latest = false)
  }, [asked])
  const link = feedbackLink(text, about)
  function send() {
    if (!link) return
    window.open(link)
    setText('')
    setError('')
    onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Feedback</DialogTitle>
          <DialogDescription>Opens as a public issue on GitHub. You can read it and add a screenshot there before you submit it.</DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          aria-label="Feedback"
          placeholder="What happened, or what would be better?"
          className="max-h-60 min-h-28"
          readOnly={writing}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {writing && (
          <Shimmer as="p" className="text-sm" duration={1.5}>
            Writing it out…
          </Shimmer>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!link && <p className="text-sm text-destructive">Too long to take along. Shorten it, and add the rest on GitHub.</p>}
        <DialogFooter>
          <Button disabled={writing || !text.trim() || !link} onClick={send}>
            Continue on GitHub
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
