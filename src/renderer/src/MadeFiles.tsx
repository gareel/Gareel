import { getToolName, isToolUIPart, type UIMessage } from 'ai'
import { DownloadIcon, ExternalLinkIcon, FileSpreadsheetIcon, FileTextIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { call } from './api'
import { errorOf } from './text'

// Files the agent made in Chat, below its answer: open one, or save it where the user wants it.

const WRITES = ['write', 'edit', 'edit_cells', 'write_document']

// A file made in more than one step shows once.
export function madeIn(parts: UIMessage['parts']): string[] {
  const paths = parts.flatMap((part) => {
    if (!isToolUIPart(part) || part.state !== 'output-available') return []
    const { saved } = part.output as { saved?: string[] }
    return WRITES.includes(getToolName(part)) ? [(part.input as { path: string }).path] : (saved ?? [])
  })
  return [...new Set(paths.map((path) => path.replaceAll('\\', '/').replace(/^(\.\/|attached\/)/, '')))]
}

const sizeText = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

export function MadeFile({ chatId, path }: { chatId: string; path: string }) {
  const [info, setInfo] = useState<{ size: number; image?: string } | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    void call<{ size: number; image?: string }>(`/chats/${chatId}/file`, { path }).then(setInfo, (caught) => setError(errorOf(caught)))
  }, [chatId, path])
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 2000)
    return () => clearTimeout(timer)
  }, [saved])
  const run = (what: 'open' | 'save') => {
    setError('')
    void call<{ saved?: boolean }>(`/chats/${chatId}/file/${what}`, { path }).then(
      (result) => setSaved(!!result.saved),
      (caught) => setError(errorOf(caught))
    )
  }
  const name = path.split('/').pop()
  const Icon = /\.(xlsx|xlsm|csv)$/i.test(path) ? FileSpreadsheetIcon : FileTextIcon
  return (
    <div className="w-full max-w-md overflow-hidden rounded-lg border">
      {info?.image && <img src={info.image} alt={name} className="max-h-80 w-full border-b bg-white object-contain" />}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 p-2 text-sm">
        <Icon className="ml-1 size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-28 flex-1 [overflow-wrap:anywhere]">
          {name} {info && <span className="text-xs whitespace-nowrap text-muted-foreground">{sizeText(info.size)}</span>}
        </span>
        {info && (
          <span className="flex gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => run('open')}>
              <ExternalLinkIcon />
              Open
            </Button>
            <Button variant="outline" size="sm" className="min-w-24" onClick={() => run('save')}>
              <DownloadIcon />
              {saved ? 'Saved' : 'Save as'}
            </Button>
          </span>
        )}
      </div>
      {error && <p className="px-3 pb-2 text-xs text-destructive">{error}</p>}
    </div>
  )
}
