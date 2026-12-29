import { useEffect, useState } from 'react'
import { Command, CommandDialog, CommandEmpty, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { call, type ChatSummary } from './api'

type Hit = Pick<ChatSummary, 'id' | 'title' | 'folder' | 'updatedAt'> & { snippet: string }

// Finds a chat by the words in its title and messages. Without words it lists the latest chats.
type Props = { open: boolean; onOpenChange: (open: boolean) => void; onPick: (id: string) => void; age: (updatedAt: number) => string }
export function ChatSearch({ open, onOpenChange, onPick, age }: Props) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState('')
  useEffect(() => {
    if (!open) return void (setQuery(''), setHits(null))
    let current = true
    const timer = setTimeout(
      () =>
        call<Hit[]>('/chats/search', { query }).then(
          (found) => current && (setHits(found), setPicked(found[0]?.id ?? ''), setError('')),
          (caught) => current && setError(caught instanceof Error ? caught.message : String(caught))
        ),
      query ? 150 : 0
    )
    return () => ((current = false), clearTimeout(timer))
  }, [open, query])

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search chats" description="Find a chat by its title or messages" className="sm:max-w-lg">
      {/* The main process searches, so the list shows what it found as it is. */}
      <Command shouldFilter={false} value={picked} onValueChange={setPicked}>
        <CommandInput value={query} onValueChange={setQuery} placeholder="Search chats" />
        <CommandList className="mt-1 max-h-80">
          {error && <p className="px-2 py-1.5 text-sm text-destructive">{error}</p>}
          {hits && !error && <CommandEmpty>{query ? 'No chats found.' : 'No chats yet.'}</CommandEmpty>}
          {hits?.map((hit) => (
            <CommandItem key={hit.id} value={hit.id} onSelect={() => (onOpenChange(false), onPick(hit.id))}>
              <div className="min-w-0 flex-1">
                <p className="truncate">{hit.title}</p>
                {hit.snippet && <p className="truncate text-xs text-muted-foreground">{hit.snippet}</p>}
              </div>
              <CommandShortcut className="max-w-32 truncate tracking-normal">
                {hit.folder ? `${hit.folder.split(/[\\/]/).filter(Boolean).pop()} · ` : ''}
                {age(hit.updatedAt)}
              </CommandShortcut>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
