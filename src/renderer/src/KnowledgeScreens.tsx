import { DownloadIcon, NotebookPenIcon, PencilIcon, PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { call } from './api'
import { Screen, ScreenFooter, ScreenHeader, ScreenSections, ScreenTitle } from './Screen'
import { suggestedSkills } from './suggested-skills'
import { errorOf } from './text'

type ScreenProps = { open: boolean }

const editor = 'h-72 resize-none font-mono text-xs leading-relaxed'

const memorySections = [{ value: 'notes', label: 'Notes', icon: NotebookPenIcon }] as const

// MEMORY.md: what the agent sees in every chat, one line per memory. The agent adds, changes and removes lines;
// so can the user, one line at a time or all at once. The size counts against the limit the agent works within.
type MemoryDialog = { kind: 'add' } | { kind: 'line'; index: number } | { kind: 'all' }

export function MemoryScreen({ open }: ScreenProps) {
  const [text, setText] = useState<string | null>(null)
  const [limit, setLimit] = useState(0)
  const [dialog, setDialog] = useState<MemoryDialog | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setText(null)
    call<{ text: string; limit: number }>('/memory').then(
      (memory) => (setText(memory.text), setLimit(memory.limit)),
      (caught) => setError(errorOf(caught))
    )
  }, [open])

  const entries = (text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)
  const asText = (lines: string[]): string => lines.map((line) => `- ${line}`).join('\n')

  async function save(next: string) {
    try {
      await call('/memory', { text: next })
      setText(next.trim() ? next.trimEnd() + '\n' : '')
      setDialog(null)
      setError('')
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  const openDialog = (next: MemoryDialog) => {
    setDraft(next.kind === 'all' ? (text ?? '') : next.kind === 'line' ? entries[next.index] : '')
    setError('')
    setDialog(next)
  }

  function submit() {
    const line = draft.replace(/\s+/g, ' ').trim()
    if (dialog?.kind === 'all') return void save(draft)
    if (dialog?.kind === 'line') return void save(asText(entries.map((each, i) => (i === dialog.index ? line : each))))
    void save(asText([...entries, line]))
  }

  return (
    <Screen open={open}>
      <ScreenHeader>
        <ScreenTitle>Memory</ScreenTitle>
      </ScreenHeader>
      {/* One section for now, laid out like Settings so more kinds of memory can join it. */}
      <ScreenSections sections={memorySections} value="notes" onChange={() => {}}>
        {text !== null && entries.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing remembered yet. The agent saves lasting facts and preferences as you chat.</p>
        )}
        {entries.length > 0 && (
          <ul className="divide-y rounded-md border">
            {entries.map((line, index) => (
              <li key={index} className="flex items-center gap-2 py-1 pl-3 pr-1 text-sm">
                <span className="min-w-0 flex-1 break-words">{line}</span>
                <Tip label="Edit">
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit: ${line}`} onClick={() => openDialog({ kind: 'line', index })}>
                    <PencilIcon />
                  </Button>
                </Tip>
                <Tip label="Forget">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Forget: ${line}`}
                    onClick={() => void save(asText(entries.filter((_, i) => i !== index)))}
                  >
                    <Trash2Icon />
                  </Button>
                </Tip>
              </li>
            ))}
          </ul>
        )}
        {text !== null && limit > 0 && (
          <p className="text-xs text-muted-foreground">
            {(text ?? '').length.toLocaleString()} of {limit.toLocaleString()} characters. When it is full, the agent combines or removes lines before adding.
          </p>
        )}
        {error && !dialog && <p className="text-sm text-destructive">{error}</p>}
        <ScreenFooter>
          <Button variant="outline" onClick={() => openDialog({ kind: 'all' })} disabled={text === null}>
            <PencilIcon />
            Edit all
          </Button>
          <Button onClick={() => openDialog({ kind: 'add' })} disabled={text === null}>
            <PlusIcon />
            Add memory
          </Button>
        </ScreenFooter>
      </ScreenSections>
      <Dialog open={dialog !== null} onOpenChange={(next) => !next && setDialog(null)}>
        <DialogContent className="sm:max-w-xl">
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <DialogHeader>
              <DialogTitle>{dialog?.kind === 'add' ? 'Add memory' : 'Edit memory'}</DialogTitle>
              <DialogDescription>
                {dialog?.kind === 'all' ? 'One entry per line. Remove a line to forget it.' : 'One fact or preference the agent should keep in mind.'}
              </DialogDescription>
            </DialogHeader>
            {dialog?.kind === 'all' ? (
              <Textarea aria-label="Memory" className={editor} value={draft} onChange={(event) => setDraft(event.target.value)} />
            ) : (
              <Input aria-label="Memory" autoFocus value={draft} placeholder="I prefer British spelling" onChange={(event) => setDraft(event.target.value)} />
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={dialog?.kind !== 'all' && !draft.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Screen>
  )
}

type SkillSummary = { folder: string; name: string; description: string }

export const newSkill = `---
name: my-skill
description: What this skill does, and when the agent should use it.
---

Steps or rules for the agent to follow.
`

// The user's own skills as a list; a skill opens in a pop-up editor. folder undefined means a new skill.
export function SkillsScreen({ open }: ScreenProps) {
  const [skills, setSkills] = useState<SkillSummary[] | null>(null)
  const [editing, setEditing] = useState<{ folder?: string; text: string } | null>(null)
  const [error, setError] = useState('')
  // A link opens that skill to read; an empty text asks for one.
  const [adding, setAdding] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setEditing(null)
    setAdding(null)
    setError('')
    call<SkillSummary[]>('/skills').then(setSkills, (caught) => setError(errorOf(caught)))
  }, [open])

  async function edit(folder: string) {
    setError('')
    try {
      setEditing({ folder, text: (await call<{ text: string }>(`/skills/${encodeURIComponent(folder)}`)).text })
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  async function save() {
    if (!editing) return
    try {
      setSkills(await call<SkillSummary[]>('/skills', editing))
      setEditing(null)
      setError('')
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  async function remove() {
    if (!editing?.folder) return
    try {
      setSkills(await call<SkillSummary[]>('/skills/delete', { folder: editing.folder }))
      setEditing(null)
      setError('')
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  const suggestions = skills ? suggestedSkills.filter((suggestion) => !skills.some((skill) => skill.folder === suggestion.folder)) : []

  return (
    <Screen open={open}>
      <ScreenHeader>
        <ScreenTitle>Skills</ScreenTitle>
      </ScreenHeader>
      {skills?.length === 0 && suggestions.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No skills yet.</p>}
      {skills && skills.length > 0 && (
        <ul className="divide-y rounded-md border">
          {skills.map((skill) => (
            <li key={skill.folder}>
              <button
                type="button"
                onClick={() => edit(skill.folder)}
                className="block w-full px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              >
                <span className="block text-sm font-medium">{skill.name}</span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{skill.description || 'No description'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && !editing && <p className="text-sm text-destructive">{error}</p>}
      <ScreenFooter>
        <Button variant="outline" onClick={() => setAdding('')}>
          <DownloadIcon />
          Add from GitHub
        </Button>
        <Button onClick={() => (setEditing({ text: newSkill }), setError(''))}>
          <PlusIcon />
          New skill
        </Button>
      </ScreenFooter>
      {suggestions.length > 0 && (
        <section className="grid gap-3">
          <h2 className="text-xs tracking-wide text-muted-foreground uppercase">Suggested</h2>
          <ul aria-label="Suggested skills" className="grid min-w-0 gap-x-8 sm:grid-cols-2">
            {suggestions.map(({ folder, name, description, icon: Icon, source }) => (
              <li key={folder} className="flex min-w-0 items-center gap-3 border-b py-3">
                <Icon className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{name}</p>
                  <Tip label={description} delay={500}>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{description}</p>
                  </Tip>
                </div>
                <Tip label="Read and add">
                  <Button size="icon-sm" aria-label={`Add ${name}`} onClick={() => setAdding(source)}>
                    <PlusIcon />
                  </Button>
                </Tip>
              </li>
            ))}
          </ul>
        </section>
      )}
      <AddFromGitHub from={adding} onClose={() => setAdding(null)} onAdded={(next) => (setSkills(next), setAdding(null))} />
      <Dialog open={editing !== null} onOpenChange={(next) => !next && (setEditing(null), setError(''))}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.folder ?? 'New skill'}</DialogTitle>
            <DialogDescription>The name and description go in every chat. The rest is loaded when a task matches.</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="SKILL.md"
            className={editor}
            value={editing?.text ?? ''}
            onChange={(event) => editing && setEditing({ ...editing, text: event.target.value })}
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="sm:justify-between">
            {editing?.folder ? (
              <Tip label="Moves the skill to the Recycle Bin">
                <Button variant="ghost" className="text-destructive" onClick={remove}>
                  <Trash2Icon />
                  Delete
                </Button>
              </Tip>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" onClick={() => (setEditing(null), setError(''))}>
                Cancel
              </Button>
              <Button onClick={save}>Save</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Screen>
  )
}

type Preview = {
  id: string
  name: string
  description: string
  folder: string
  text: string
  files: string[]
  scripts: boolean
  packages: boolean
  license: string
  exists: boolean
  source: string
}

// A skill from GitHub: the user gives a repository or folder, reads the skill, then adds it.
// A repository with several skills lists them to pick from. from: a suggested skill opens right away.
function AddFromGitHub({ from, onClose, onAdded }: { from: string | null; onClose: () => void; onAdded: (skills: SkillSummary[]) => void }) {
  const [source, setSource] = useState('')
  const [suggested, setSuggested] = useState(false)
  // What was asked for last: an earlier, slower answer is dropped.
  const asked = useRef('')
  const [choices, setChoices] = useState<{ name: string; source: string }[] | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    asked.current = from ?? ''
    if (from === null) return
    setSource(from)
    setSuggested(from !== '')
    setBusy(false)
    setChoices(null)
    setPreview(null)
    setError('')
    if (from) void look(from)
  }, [from])

  async function look(link: string) {
    asked.current = link
    setBusy(true)
    setError('')
    try {
      const result = await call<Preview | { choices: { name: string; source: string }[] }>('/skills/preview', { source: link })
      if (asked.current !== link) return
      if ('choices' in result) setChoices(result.choices)
      else setPreview(result)
    } catch (caught) {
      if (asked.current === link) setError(errorOf(caught))
    } finally {
      if (asked.current === link) setBusy(false)
    }
  }

  async function add() {
    if (!preview) return
    setBusy(true)
    try {
      onAdded(await call<SkillSummary[]>('/skills/install', { id: preview.id }))
    } catch (caught) {
      setError(errorOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={from !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto [scrollbar-gutter:stable] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{preview ? preview.name : 'Add a skill from GitHub'}</DialogTitle>
          <Tip label={preview?.description} delay={500}>
            <DialogDescription className="line-clamp-2 break-words">
              {preview ? preview.description : 'Nobody reviews published skills. You read the skill before it is added.'}
            </DialogDescription>
          </Tip>
        </DialogHeader>

        {suggested && !preview && !error && <Spinner className="mx-auto my-6" />}

        {!preview && (!suggested || error) && (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              setChoices(null)
              void look(source)
            }}
          >
            <Input
              autoFocus
              aria-label="GitHub repository or link"
              placeholder="owner/repo or a link to a skill folder"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
            <Button type="submit" disabled={busy || !source.trim()}>
              {busy && <Spinner />}
              Look
            </Button>
          </form>
        )}

        {!preview && choices && (
          <div className="grid gap-1">
            <p className="text-sm text-muted-foreground">This repository has {choices.length} skills. Pick one.</p>
            <ul className="max-h-72 divide-y overflow-auto rounded-md border">
              {choices.map((choice) => (
                <li key={choice.source}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => look(choice.source)}
                    className="block w-full px-3 py-2 text-left font-mono text-xs hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                  >
                    {choice.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {preview && (
          <div className="grid min-w-0 gap-3">
            <a href={preview.source} target="_blank" rel="noreferrer" className="truncate text-xs text-muted-foreground underline underline-offset-2">
              {preview.source}
            </a>
            {(preview.scripts || preview.packages) && (
              <div role="alert" className="flex gap-2 text-sm">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                <div className="grid gap-1">
                  {preview.scripts && <p>This skill contains scripts. They can harm your computer. Add it only if you trust the maker.</p>}
                  {preview.packages && <p>It has a node_modules folder. Skills do not need one, and attackers have used it to hide harmful programs.</p>}
                </div>
              </div>
            )}
            <pre
              aria-label="SKILL.md"
              className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed"
            >
              {preview.text}
            </pre>
            {preview.license && <p className="text-xs text-muted-foreground">Licence: {preview.license}</p>}
            {preview.files.length > 1 && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">{preview.files.length} files</summary>
                <ul className="mt-1 max-h-40 overflow-auto font-mono">
                  {preview.files.map((file) => (
                    <li key={file} className="truncate">
                      {file}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {preview.exists && <p className="text-sm text-destructive">You already have a skill named {preview.folder}.</p>}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {preview && (
          <DialogFooter>
            {!suggested && (
              <Button variant="outline" className="sm:mr-auto" onClick={() => (setPreview(null), setError(''))}>
                Back
              </Button>
            )}
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={add} disabled={busy || preview.exists}>
              {busy && <Spinner />}
              Add skill
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
