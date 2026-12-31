import { useEffect, useState } from 'react'
import { structuredPatch } from 'diff'
import { ChevronRightIcon, FileIcon, GitBranchIcon, Undo2Icon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { call } from './api'
import { errorOf } from './text'

// The Changes tab of the control pane: every file this chat changed, as one diff from before its first change to now.
// Undo puts a file back by undoing this chat's changes to it, latest first, as the Undo buttons in the chat do.
// In a Git repository it also lists the other files that differ from the last commit, such as what a command changed,
// commits the files the user ticks, and pushes them.

type FileChange = {
  file: string
  status: 'new' | 'deleted' | 'changed'
  before: string | null
  now: string | null
  binary: boolean
  steps: { toolCallId: string; files: string[] }[]
}

type GitFile = { file: string; path: string; status: 'new' | 'changed' | 'deleted' | 'conflict' }
// unsent: commits the remote does not have yet, or null when it does not have the branch.
type GitPush = { remote: string; unsent: number | null; pullRequest: string | null }
type GitState = { branch: string; files: GitFile[]; more: number; push: GitPush | null; merge: { into: string; commits: number } | null }

const sameFile = (a: string, b: string): boolean => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase()
const MAX_LINES = 2000
const baseName = (file: string): string => file.split(/[\\/]/).pop() ?? file

// Inside the project folder, the path from it; elsewhere, the full path.
function relativeTo(folder: string | null, file: string): string | null {
  if (!folder) return null
  const base = folder.replaceAll('\\', '/').replace(/\/+$/, '') + '/'
  const path = file.replaceAll('\\', '/')
  return path.toLowerCase().startsWith(base.toLowerCase()) ? path.slice(base.length) : null
}

export function ChangesTab({
  chatId,
  folder,
  onUndo,
  onOpen
}: {
  chatId: string
  folder: string | null
  onUndo: (toolCallIds: string[]) => Promise<void>
  onOpen: (path: string) => void
}) {
  const [changes, setChanges] = useState<FileChange[] | null>(null)
  const [error, setError] = useState('')
  const [undoing, setUndoing] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  // Asked again every moment, so changes the agent makes, and edits made since, show up by themselves.
  useEffect(() => {
    let stopped = false
    const load = () =>
      call<FileChange[]>(`/chats/${chatId}/changes`, {}).then(
        (next) => !stopped && setChanges(next),
        () => !stopped && setChanges([])
      )
    void load()
    const timer = setInterval(load, 1500)
    return () => ((stopped = true), clearInterval(timer))
  }, [chatId, tick])

  // Git state of the project, or null without a repository. Asked again once the last answer is in: a large project takes a while.
  const [git, setGit] = useState<GitState | null>(null)
  useEffect(() => {
    if (!folder) return setGit(null)
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      const next = await call<GitState | null>('/git/state', { folder }).catch(() => null)
      if (stopped) return
      setGit(next)
      timer = setTimeout(load, 2500)
    }
    void load()
    return () => ((stopped = true), clearTimeout(timer))
  }, [folder, tick])

  // Files of this chat are ticked to begin with; others, which may be the user's own work, are not.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  useEffect(() => setTicked({}), [chatId, folder])

  async function undoFile(change: FileChange) {
    setUndoing(change.file)
    setError('')
    try {
      await onUndo(change.steps.map((step) => step.toolCallId))
    } catch (caught) {
      setError(errorOf(caught))
    } finally {
      setUndoing(null)
      setTick((n) => n + 1)
    }
  }

  if (!changes) return null
  const inGit = (change: FileChange): GitFile | undefined => git?.files.find((item) => sameFile(item.file, change.file))
  const others = git?.files.filter((item) => !changes.some((change) => sameFile(item.file, change.file))) ?? []
  const isTicked = (item: GitFile): boolean => ticked[item.path] ?? !others.includes(item)
  const pickOf = (item: GitFile) => ({ checked: isTicked(item), onCheck: (checked: boolean) => setTicked((known) => ({ ...known, [item.path]: checked })) })
  const picked = git?.files.filter(isTicked).map((item) => item.path) ?? []

  const nothing = changes.length === 0 && others.length === 0
  const canPush = !!git?.push && (git.push.unsent !== 0 || !!git.push.pullRequest)
  const canMerge = !!git?.merge?.commits

  return (
    <div className="min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable]">
      {git && folder && (git.files.length > 0 || canPush || canMerge) && (
        <CommitBar key={folder} folder={folder} git={git} paths={picked} onDone={() => (setTicked({}), setTick((n) => n + 1))} />
      )}
      {nothing && <p className="p-6 text-center text-sm text-muted-foreground">No changes in this chat yet. Files the agent creates or edits show here.</p>}
      {error && <p className="border-b px-3 py-2 text-xs text-destructive">{error}</p>}
      {others.length > 0 && changes.length > 0 && <SectionTitle>Changed by this chat</SectionTitle>}
      {changes.map((change) => (
        <FileDiff
          key={change.file}
          change={change}
          startOpen={changes.length <= 20}
          pick={((item) => item && pickOf(item))(inGit(change))}
          path={relativeTo(folder, change.file)}
          undoing={undoing === change.file}
          onUndo={() => void undoFile(change)}
          onOpen={onOpen}
        />
      ))}
      {others.length > 0 && (
        <>
          <SectionTitle>Other changes since the last commit</SectionTitle>
          <p className="border-b px-3 pb-2 text-xs text-muted-foreground">
            Made by you, by another chat, or by a command that Undo could not follow. Undo does not cover these.
          </p>
          {others.map((item) => (
            <GitDiff key={item.path} folder={folder!} item={item} pick={pickOf(item)} onOpen={onOpen} />
          ))}
          {!!git?.more && <p className="px-3 py-2 text-xs text-muted-foreground">{git.more.toLocaleString()} more files not shown.</p>}
        </>
      )}
    </div>
  )
}

const SectionTitle = ({ children }: { children: string }) => <h3 className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">{children}</h3>

type Pick = { checked: boolean; onCheck: (checked: boolean) => void }

// Commits the ticked files and pushes the branch, with the user's own Git settings and sign-in. The pull request itself
// is made on GitHub's page. One button at a time: Push while there is something to send, then Create pull request.
function CommitBar({ folder, git, paths, onDone }: { folder: string; git: GitState; paths: string[]; onDone: () => void }) {
  const { branch, files, push, merge } = git
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<'commit' | 'push' | 'merge' | null>(null)
  const [error, setError] = useState('')
  async function run(what: 'commit' | 'push' | 'merge', body: object) {
    setBusy(what)
    setError('')
    try {
      await call(`/git/${what}`, { folder, ...body })
      if (what === 'commit') setMessage('')
      onDone()
    } catch (caught) {
      setError(errorOf(caught))
    } finally {
      setBusy(null)
    }
  }
  function commit(event: React.FormEvent) {
    event.preventDefault()
    if (!busy && paths.length && message.trim()) void run('commit', { paths, message })
  }
  return (
    <form onSubmit={commit} className="space-y-1.5 border-b p-2">
      {files.length > 0 && (
        <div className="flex items-center gap-1.5">
          <Input
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="What changed"
            aria-label="Commit message"
            className="h-8 min-w-0 flex-1 text-sm"
          />
          <Button type="submit" size="sm" disabled={!!busy || !paths.length || !message.trim()}>
            {busy === 'commit' ? 'Committing…' : 'Commit'}
          </Button>
        </div>
      )}
      <div className="flex min-h-7 items-center gap-1.5 pl-1 text-xs text-muted-foreground">
        <GitBranchIcon className="size-3.5 shrink-0" />
        <span className="truncate">{branch || 'No branch'}</span>
        {files.length > 0 && <span className="shrink-0">· {paths.length === 1 ? '1 file' : `${paths.length} files`} ticked</span>}
        <span className="flex-1" />
        {!!merge?.commits && (
          <Tip label={`Bring ${merge.commits} commit${merge.commits === 1 ? '' : 's'} of this copy into the project's own folder`}>
            <Button type="button" variant="outline" size="sm" className="text-foreground" disabled={!!busy} onClick={() => void run('merge', {})}>
              {busy === 'merge' ? 'Merging…' : <span className="max-w-40 truncate">Merge into {merge.into}</span>}
            </Button>
          </Tip>
        )}
        {push && push.unsent !== 0 ? (
          <Tip
            label={push.unsent === null ? `Send this branch to ${push.remote}` : `Send ${push.unsent} commit${push.unsent === 1 ? '' : 's'} to ${push.remote}`}
          >
            <Button type="button" variant="outline" size="sm" className="text-foreground" disabled={!!busy} onClick={() => void run('push', {})}>
              {busy === 'push' ? 'Pushing…' : 'Push'}
            </Button>
          </Tip>
        ) : (
          push?.pullRequest && (
            <Tip label="Opens GitHub in your browser">
              <Button asChild variant="outline" size="sm" className="text-foreground">
                <a href={push.pullRequest} target="_blank" rel="noreferrer">
                  Create pull request
                </a>
              </Button>
            </Tip>
          )
        )}
      </div>
      {error && <pre className="max-h-40 overflow-auto px-1 font-mono text-xs whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">{error}</pre>}
    </form>
  )
}

// A file changed outside this chat's own edits. Its lines are read when it is opened, since there can be many.
function GitDiff({ folder, item, pick, onOpen }: { folder: string; item: GitFile; pick: Pick; onOpen: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  const [content, setContent] = useState<{ before: string | null; now: string | null; binary: boolean } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    let stopped = false
    const load = () =>
      call<{ before: string | null; now: string | null; binary: boolean }>('/git/file', { folder, path: item.path }).then(
        (next) => !stopped && (setContent(next), setError('')),
        (caught) => !stopped && setError(errorOf(caught))
      )
    void load()
    const timer = setInterval(load, 4000)
    return () => ((stopped = true), clearInterval(timer))
  }, [open, folder, item.path])
  const status = { new: 'New', deleted: 'Deleted', conflict: 'Conflict', changed: null }[item.status]

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b">
      <div className="flex items-center gap-1.5 px-2 py-1.5 text-sm">
        <Checkbox checked={pick.checked} onCheckedChange={(checked) => pick.onCheck(checked === true)} aria-label={`Commit ${item.path}`} />
        <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          <FileIcon className="size-4 shrink-0 text-muted-foreground" />
          <Tip label={item.file} delay={500}>
            <span className="truncate">{item.path}</span>
          </Tip>
          {status && <span className="shrink-0 text-xs text-muted-foreground">{status}</span>}
        </CollapsibleTrigger>
        {item.status !== 'deleted' && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onOpen(item.path)}>
            Open
          </Button>
        )}
      </div>
      <CollapsibleContent>
        {error ? (
          <p className="px-3 pb-3 text-xs text-destructive">{error}</p>
        ) : content?.binary ? (
          <p className="px-3 pb-3 text-xs text-muted-foreground">This file is large or not plain text, so no line-by-line changes show.</p>
        ) : (
          content && <DiffLines hunks={structuredPatch('', '', content.before ?? '', content.now ?? '', '', '', { context: 3 }).hunks} />
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

function FileDiff({
  change,
  startOpen,
  pick,
  path,
  undoing,
  onUndo,
  onOpen
}: {
  change: FileChange
  startOpen: boolean
  // For a file that also differs from the last commit: whether to commit it.
  pick: Pick | undefined
  path: string | null
  undoing: boolean
  onUndo: () => void
  onOpen: (path: string) => void
}) {
  const [open, setOpen] = useState(startOpen)
  const patch = change.binary ? null : structuredPatch('', '', change.before ?? '', change.now ?? '', '', '', { context: 3 })
  const lines = patch?.hunks.flatMap((hunk) => hunk.lines) ?? []
  const added = lines.filter((line) => line.startsWith('+')).length
  const removed = lines.filter((line) => line.startsWith('-')).length
  const others = [...new Set(change.steps.flatMap((step) => step.files))].filter((file) => file !== change.file).map(baseName)
  const alsoBack = others.length > 5 ? `${others.slice(0, 5).join(', ')} and ${others.length - 5} more` : others.join(', ')
  const shown = path ?? change.file
  const status = { new: 'New', deleted: 'Deleted', changed: null }[change.status]

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b">
      {/* In a narrow pane the buttons go below, so the file name keeps room. */}
      <div className="flex flex-wrap items-center justify-end gap-x-1.5 px-2 py-1.5 text-sm">
        {pick && <Checkbox checked={pick.checked} onCheckedChange={(checked) => pick.onCheck(checked === true)} aria-label={`Commit ${path ?? change.file}`} />}
        <CollapsibleTrigger className="flex min-w-52 flex-1 items-center gap-1.5 text-left">
          <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          <FileIcon className="hidden size-4 shrink-0 text-muted-foreground @sm:block" />
          <Tip label={change.file} delay={500}>
            <span className="truncate">{shown}</span>
          </Tip>
          {status && <span className="shrink-0 text-xs text-muted-foreground">{status}</span>}
          {!change.binary && (
            <span className="shrink-0 font-mono text-xs tabular-nums">
              <span className="text-green-600 dark:text-green-400">+{added}</span> <span className="text-red-600 dark:text-red-400">−{removed}</span>
            </span>
          )}
        </CollapsibleTrigger>
        <div className="flex items-center gap-1.5">
          {path !== null && change.status !== 'deleted' && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onOpen(path)}>
              Open
            </Button>
          )}
          <Tip
            label={
              others.length
                ? `Put ${baseName(change.file)} back as it was before this chat. Also puts back ${alsoBack}, changed in the same step.`
                : `Put ${baseName(change.file)} back as it was before this chat`
            }
          >
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={undoing} onClick={onUndo}>
              <Undo2Icon />
              Undo
            </Button>
          </Tip>
        </div>
      </div>
      <CollapsibleContent>
        {change.binary ? (
          <p className="px-3 pb-3 text-xs text-muted-foreground">
            {change.status === 'deleted' ? 'Deleted.' : 'This file is large or not text, so no line-by-line changes show. Open it to see it.'}
          </p>
        ) : !lines.length ? (
          <p className="px-3 pb-3 text-xs text-muted-foreground">The text is the same. Something else in the file changed.</p>
        ) : (
          <DiffLines hunks={patch!.hunks} />
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

type Hunk = ReturnType<typeof structuredPatch>['hunks'][number]

// Lines with their old and new numbers, as in a code review. A gap between parts of the file shows as a thin row.
export function DiffLines({ hunks, max = MAX_LINES }: { hunks: Hunk[]; max?: number }) {
  let count = 0
  return (
    <div className="overflow-x-auto pb-2 font-mono text-xs leading-5">
      {hunks.map((hunk, index) => {
        let oldLine = hunk.oldStart
        let newLine = hunk.newStart
        return (
          <div key={index}>
            {index > 0 && <div className="h-5 bg-muted/50 px-3 text-muted-foreground">⋯</div>}
            {hunk.lines.map((line, lineIndex) => {
              if (line.startsWith('\\')) return null
              if (++count > max)
                return count === max + 1 ? (
                  <p key={lineIndex} className="px-3 py-1 font-sans text-muted-foreground">
                    More changes not shown.
                  </p>
                ) : null
              const sign = line[0]
              const left = sign === '+' ? '' : oldLine++
              const right = sign === '-' ? '' : newLine++
              return (
                <div key={lineIndex} className={cn('flex w-max min-w-full', sign === '+' && 'bg-green-500/15', sign === '-' && 'bg-red-500/15')}>
                  <span className="w-10 shrink-0 select-none pr-1 text-right text-muted-foreground/70">{left}</span>
                  <span className="w-10 shrink-0 select-none pr-1 text-right text-muted-foreground/70">{right}</span>
                  <span className="w-4 shrink-0 select-none text-center text-muted-foreground">{sign === ' ' ? '' : sign}</span>
                  <span className="whitespace-pre pr-3">{line.slice(1)}</span>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
