import { useState } from 'react'
import { Trash2Icon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// The actions of a connector that run without asking, to look over and take back.
export function AllowedTools({ name, allowed, onRemove }: { name: string; allowed: string[]; onRemove: (tool: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button type="button" onClick={() => setOpen(true)} className="underline underline-offset-2 hover:text-foreground">
        {allowed.length} without asking
      </button>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Allowed actions of {name}</DialogTitle>
          <DialogDescription>These run without asking, in every chat.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 space-y-1 overflow-auto">
          {allowed.map((tool) => (
            <li key={tool} className="flex items-center gap-2 rounded-md border px-2 py-1">
              <span className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{tool}</span>
              <Tip label="Ask again for this action">
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${tool}`} onClick={() => onRemove(tool)}>
                  <Trash2Icon />
                </Button>
              </Tip>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
