import { useEffect, useState } from 'react'
import { Trash2Icon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { call } from './api'

// What "Always allow" covers: exactly this command, or everything that starts with it.
export type Rule = { command: string; wide: boolean }

const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).pop() ?? folder

// The commands that run without asking in a project, to look over and take back.
type Props = { folder: string; docker: boolean; open: boolean; onOpenChange: (open: boolean) => void }
export function AllowedCommands({ folder, docker, open, onOpenChange }: Props) {
  const [rules, setRules] = useState<Rule[] | null>(null)
  const [error, setError] = useState('')
  const show = (request: Promise<Rule[]>) =>
    void request.then(
      (next) => (setRules(next), setError('')),
      (caught) => setError(caught instanceof Error ? caught.message : String(caught))
    )
  useEffect(() => {
    if (open) show(call<Rule[]>('/commands/rules', { folder }))
  }, [open, folder])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Allowed commands in {folderName(folder)}</DialogTitle>
          <DialogDescription>These run without asking{docker && ' in Docker'}, in every chat in this project.</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {rules?.length === 0 && <p className="text-sm text-muted-foreground">None yet. Choose Always allow when the agent asks to run a command.</p>}
        {!!rules?.length && (
          <ul className="max-h-72 space-y-1 overflow-auto">
            {rules.map((rule) => (
              <li key={`${rule.wide} ${rule.command}`} className="flex items-center gap-2 rounded-md border px-2 py-1">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs [overflow-wrap:anywhere]">{rule.command}</div>
                  <div className="text-xs text-muted-foreground">{rule.wide ? 'With anything after it' : 'Only exactly this'}</div>
                </div>
                <Tip label="Ask again for this command">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${rule.command}`}
                    onClick={() => show(call<Rule[]>('/commands/remove', { folder, ...rule }))}
                  >
                    <Trash2Icon />
                  </Button>
                </Tip>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
