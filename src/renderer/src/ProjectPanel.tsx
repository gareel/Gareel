import {
  ChevronRightIcon,
  ClipboardPasteIcon,
  CopyIcon,
  FileIcon,
  FilePlusIcon,
  FolderIcon,
  FolderPlusIcon,
  PaperclipIcon,
  PlusIcon,
  ScissorsIcon,
  Trash2Icon
} from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { call } from './api'

type Entry = { name: string; path: string; dir: boolean }

const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path

const SKILLS = '.agents/skills'
const isSkill = (path: string): boolean => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(path)

const newInstructions = `# Instructions for this project

What the agent should know about this folder: what it holds, how files are named, and how you want work done here.
`

const newSkill = `---
name: my-skill
description: What this skill does, and when the agent should use it.
---

Steps or rules for the agent to follow.
`

// The file being edited in the panel's pop-up: the folder's instructions or one of its skills. path null: a new skill.
type Editing = { path: string | null; title: string; text: string }

// The Work folder beside the chat, like an editor's file tree. Folders open one level at a time.
// Clicking a file opens it in the File tab of the control pane.
// While the folder has no instructions or skills, a faded placeholder offers to add them.
export function ProjectPanel({
  folder,
  openFile,
  onOpenFile,
  onAddToChat
}: {
  folder: string
  openFile: string | null
  onOpenFile: (path: string) => void
  onAddToChat: (file: File) => void
}) {
  const [state, setState] = useState<{ instructions: string | null; skills: boolean } | null>(null)
  const [version, setVersion] = useState(0)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [error, setError] = useState('')

  const refresh = useCallback(() => {
    setVersion((n) => n + 1)
    call<{ instructions: string | null; skills: boolean }>('/project/state', { folder }).then(setState, () => setState(null))
  }, [folder])
  useEffect(refresh, [refresh])
  // The folder is watched: when anything in it changes, the tree reloads within a second. Unfolded folders stay open.
  const seen = useRef<number | null>(null)
  useEffect(() => {
    seen.current = null
    const check = () =>
      call<{ version: number }>('/project/version', { folder }).then(
        ({ version }) => {
          if (seen.current !== null && version !== seen.current) refresh()
          seen.current = version
        },
        () => {}
      )
    check()
    const timer = setInterval(check, 1000)
    return () => clearInterval(timer)
  }, [folder, refresh])

  // A new file or folder at the top of the tree, named in a field in its place, as in an editor.
  const [creating, setCreating] = useState<{ dir: boolean } | null>(null)
  async function create(name: string) {
    if (!creating) return
    if (!name.trim()) return setCreating(null)
    try {
      await call('/project/create', { folder, path: name, dir: creating.dir })
      setCreating(null)
      setError('')
      refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const [clip, setClip] = useState<Clip | null>(null)
  useEffect(() => setClip(null), [folder])
  const fail = (caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught))
  const actions: Actions = {
    version,
    folder,
    clip,
    openFile,
    open: onOpenFile,
    setClip: (next) => (setError(''), setClip(next)),
    attach: async (entry) => {
      setError('')
      try {
        const { name, type, data } = await call<{ name: string; type: string; data: string }>('/project/for-chat', { folder, path: entry.path })
        onAddToChat(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }))
      } catch (caught) {
        fail(caught)
      }
    },
    paste: async (into) => {
      if (!clip) return
      setError('')
      try {
        await call('/project/paste', { folder, from: clip.path, into, cut: clip.cut })
        // A cut item is pasted once; a copy can be pasted again.
        if (clip.cut) setClip(null)
        refresh()
      } catch (caught) {
        fail(caught)
      }
    },
    remove: async (entry) => {
      setError('')
      try {
        await call('/project/delete', { folder, path: entry.path })
        if (clip?.path === entry.path) setClip(null)
        refresh()
      } catch (caught) {
        fail(caught)
      }
    }
  }

  async function save() {
    if (!editing) return
    let path = editing.path
    if (path === null) {
      const name =
        editing.text
          .match(/^name:\s*(.+)$/m)?.[1]
          .trim()
          .replace(/^["']|["']$/g, '') ?? ''
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return setError('The name: line needs lowercase letters, numbers and hyphens, for example meeting-notes.')
      if (!/^description:\s*\S/m.test(editing.text)) return setError('Add a description: line, so the agent knows when to use the skill.')
      path = `${SKILLS}/${name}/SKILL.md`
    }
    try {
      await call('/project/write', { folder, path, text: editing.text })
      setEditing(null)
      setError('')
      refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r md:flex">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1">
        <Tip label={folder} delay={500}>
          <span className="min-w-0 flex-1 truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{folderName(folder)}</span>
        </Tip>
        <Button variant="ghost" size="icon-sm" aria-label="New file" onClick={() => (setError(''), setCreating({ dir: false }))}>
          <FilePlusIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="New folder" onClick={() => (setError(''), setCreating({ dir: true }))}>
          <FolderPlusIcon />
        </Button>
      </div>
      {error && !editing && <p className="px-3 pb-1 text-xs text-destructive">{error}</p>}
      {/* A right-click below the rows acts on the project folder itself. */}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="min-h-0 flex-1 overflow-y-auto pb-2 [scrollbar-gutter:stable] text-sm">
            {creating && (
              <NameField
                key={String(creating.dir)}
                dir={creating.dir}
                onDone={(name) => void create(name)}
                onCancel={() => (setCreating(null), setError(''))}
              />
            )}
            {state && !state.instructions && (
              <Ghost
                label="AGENTS.md"
                hint="What the agent should know about this folder"
                onClick={() => (setError(''), setEditing({ path: 'AGENTS.md', title: 'AGENTS.md', text: newInstructions }))}
              />
            )}
            {state && !state.skills && (
              <Ghost
                label={SKILLS}
                hint="Skills only for this project"
                folder
                onClick={() => (setError(''), setEditing({ path: null, title: 'New skill for this project', text: newSkill }))}
              />
            )}
            <TreeActions.Provider value={actions}>
              <Level path="" depth={0} />
            </TreeActions.Provider>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-44">
          <ContextMenuItem onSelect={() => (setError(''), setCreating({ dir: false }))}>
            <FilePlusIcon />
            New file
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => (setError(''), setCreating({ dir: true }))}>
            <FolderPlusIcon />
            New folder
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!clip} onSelect={() => actions.paste('')}>
            <ClipboardPasteIcon />
            Paste
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <Dialog open={editing !== null} onOpenChange={(next) => !next && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <DialogHeader>
              <DialogTitle>{editing?.title}</DialogTitle>
              <DialogDescription>
                {editing && (editing.path === null || isSkill(editing.path))
                  ? 'A skill only this project uses. The agent loads it when a task matches its description.'
                  : 'Instructions the agent reads in every chat in this folder. Other agents read this file too.'}
              </DialogDescription>
            </DialogHeader>
            <Textarea
              aria-label="Text"
              className="h-80 resize-none font-mono text-xs leading-relaxed"
              value={editing?.text ?? ''}
              onChange={(event) => editing && setEditing({ ...editing, text: event.target.value })}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  )
}

const row = 'flex w-full items-center gap-1.5 py-0.5 pr-2 text-left hover:bg-accent [&_svg]:size-3.5 [&_svg]:shrink-0'

// The name of a new file or folder. Enter makes it, Escape cancels; leaving the field makes it when a name was typed.
function NameField({ dir, onDone, onCancel }: { dir: boolean; onDone: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  // Enter, then the field losing focus as it goes: one answer only, until the name is changed after an error.
  const sent = useRef(false)
  const finish = () => {
    if (sent.current) return
    sent.current = true
    if (name.trim()) onDone(name)
    else onCancel()
  }
  return (
    <div className={cn(row, 'pl-[22px] hover:bg-transparent')}>
      {dir ? <FolderIcon className="text-muted-foreground" /> : <FileIcon className="text-muted-foreground" />}
      <input
        autoFocus
        aria-label={dir ? 'Folder name' : 'File name'}
        placeholder={dir ? 'Folder name' : 'File name, or folder/file'}
        className="h-6 min-w-0 flex-1 rounded-sm border border-ring bg-transparent px-1 text-sm outline-none"
        value={name}
        onChange={(event) => ((sent.current = false), setName(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish()
          if (event.key === 'Escape') onCancel()
        }}
        onBlur={finish}
      />
    </div>
  )
}

// A placeholder for a file the folder does not have yet: faded, with a + to add it.
function Ghost({ label, hint, folder, onClick }: { label: string; hint: string; folder?: boolean; onClick: () => void }) {
  return (
    <Tip label={hint} side="right">
      <button type="button" className={cn(row, 'pl-[22px] text-muted-foreground/60 italic hover:text-foreground')} onClick={onClick}>
        {folder ? <FolderIcon /> : <FileIcon />}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <PlusIcon />
      </button>
    </Tip>
  )
}

// What a right-click on a row can do. Shared through context, so every level of the tree reaches it.
type Clip = { path: string; cut: boolean }
type Actions = {
  version: number
  folder: string
  clip: Clip | null
  openFile: string | null
  open: (path: string) => void
  attach: (entry: Entry) => void
  setClip: (clip: Clip) => void
  paste: (into: string) => void
  remove: (entry: Entry) => void
}
const TreeActions = createContext<Actions | null>(null)
const useActions = (): Actions => useContext(TreeActions)!

// One folder's entries. A folder loads its own entries when unfolded, and again on refresh: unfolded folders stay open.
function Level({ path, depth }: { path: string; depth: number }) {
  const { version, folder } = useActions()
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    call<Entry[]>('/project/list', { folder, path }).then(setEntries, () => setFailed(true))
  }, [folder, path, version])
  if (failed)
    return (
      <p className="py-0.5 text-xs text-muted-foreground" style={{ paddingLeft: depth * 12 + 22 }}>
        Cannot open this folder
      </p>
    )
  if (!entries) return null
  return (
    <ul>
      {entries.map((entry) => (
        <Item key={entry.path} entry={entry} depth={depth} />
      ))}
    </ul>
  )
}

function Item({ entry, depth }: { entry: Entry; depth: number }) {
  const actions = useActions()
  const [open, setOpen] = useState(false)
  // Cut rows fade until pasted, as in Explorer.
  const cut = actions.clip?.cut && actions.clip.path === entry.path
  const button = entry.dir ? (
    <button type="button" className={cn(row, cut && 'opacity-50')} style={{ paddingLeft: depth * 12 + 8 }} aria-expanded={open} onClick={() => setOpen(!open)}>
      <ChevronRightIcon className={cn('text-muted-foreground transition-transform', open && 'rotate-90')} />
      <FolderIcon className="text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
    </button>
  ) : (
    // Clicking a file opens it in the control pane; its other actions are on the right mouse button.
    <button
      type="button"
      className={cn(row, cut && 'opacity-50', actions.openFile === entry.path && 'bg-accent')}
      style={{ paddingLeft: depth * 12 + 22 }}
      onClick={() => actions.open(entry.path)}
    >
      <FileIcon className="text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
    </button>
  )
  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
        <ContextMenuContent className="w-44">
          {!entry.dir && (
            <>
              <ContextMenuItem onSelect={() => actions.attach(entry)}>
                <PaperclipIcon />
                Add to chat
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem onSelect={() => actions.setClip({ path: entry.path, cut: true })}>
            <ScissorsIcon />
            Cut
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.setClip({ path: entry.path, cut: false })}>
            <CopyIcon />
            Copy
          </ContextMenuItem>
          {entry.dir && (
            <ContextMenuItem disabled={!actions.clip} onSelect={() => actions.paste(entry.path)}>
              <ClipboardPasteIcon />
              Paste
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={() => actions.remove(entry)}>
            <Trash2Icon />
            Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {entry.dir && open && <Level path={entry.path} depth={depth + 1} />}
    </li>
  )
}
