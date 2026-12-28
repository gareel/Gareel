import { useEffect, useRef, useState } from 'react'
import CodeMirror, { EditorView, type Extension } from '@uiw/react-codemirror'
import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { CodeIcon, EyeIcon, SaveIcon } from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { call } from './api'

// The File tab of the control pane: a file from the project panel, to read or edit.
// Text opens in an editor; Markdown and HTML show a preview first. Images show; PDF, Word and spreadsheets show their text.
// Unsaved edits stay per file while the app runs, so switching files loses nothing.

type OpenedFile =
  { kind: 'text'; text: string } | { kind: 'image'; type: string; data: string } | { kind: 'document'; text: string } | { kind: 'other'; reason: string }

const drafts = new Map<string, string>()
const previewable = (path: string): 'markdown' | 'html' | null => (/\.(md|markdown)$/i.test(path) ? 'markdown' : /\.html?$/i.test(path) ? 'html' : null)

// Follows the app's light or dark mode, which the page shows as a class on <html>.
function useDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return dark
}

// The editor takes the pane's own background and fills it.
const fit = EditorView.theme({ '&': { height: '100%', backgroundColor: 'transparent' }, '.cm-gutters': { backgroundColor: 'transparent', border: 'none' } })

export function FileTab({ folder, path }: { folder: string; path: string | null }) {
  const dark = useDark()
  const key = `${folder}\n${path}`
  const [opened, setOpened] = useState<OpenedFile | null>(null)
  const [saved, setSaved] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [view, setView] = useState<'preview' | 'edit'>('preview')
  const [language, setLanguage] = useState<Extension | null>(null)
  const dirty = opened?.kind === 'text' && text !== saved
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  // Loads the file, and again when something in the folder changes, unless it has unsaved edits.
  useEffect(() => {
    if (!path) return
    let stopped = false
    setOpened(null)
    setError('')
    setView(previewable(path) ? 'preview' : 'edit')
    const load = (first: boolean) =>
      call<OpenedFile>('/project/read', { folder, path }).then(
        (file) => {
          if (stopped || (!first && dirtyRef.current)) return
          setOpened(file)
          if (file.kind === 'text') {
            setSaved(file.text)
            setText(first ? (drafts.get(key) ?? file.text) : file.text)
          }
        },
        (caught) => !stopped && first && (setOpened(null), setError(caught instanceof Error ? caught.message : String(caught)))
      )
    void load(true)
    let seen: number | null = null
    const timer = setInterval(
      () =>
        call<{ version: number }>('/project/version', { folder }).then(
          ({ version }) => {
            if (seen !== null && version !== seen) void load(false)
            seen = version
          },
          () => {}
        ),
      1000
    )
    return () => ((stopped = true), clearInterval(timer))
  }, [folder, path, key])

  // The language for the editor's colours, from the file name; loaded only when needed.
  useEffect(() => {
    setLanguage(null)
    const description = path ? LanguageDescription.matchFilename(languages, path.split('/').pop() ?? path) : null
    let stopped = false
    description?.load().then((support) => !stopped && setLanguage(support))
    return () => void (stopped = true)
  }, [path])

  function change(next: string) {
    setText(next)
    if (next === saved) drafts.delete(key)
    else drafts.set(key, next)
  }

  async function save() {
    if (!path || !dirty) return
    try {
      await call('/project/save', { folder, path, text })
      setSaved(text)
      drafts.delete(key)
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  if (!path) return <p className="p-6 text-center text-sm text-muted-foreground">Click a file in the project panel to open it here.</p>

  const kind = previewable(path)
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          void save()
        }
      }}
    >
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1">
        <Tip label={path} delay={500}>
          <span className="min-w-0 flex-1 truncate text-sm">
            {path}
            {dirty && <span className="ml-1.5 text-primary">●</span>}
          </span>
        </Tip>
        {opened?.kind === 'text' && kind && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setView(view === 'preview' ? 'edit' : 'preview')}>
            {view === 'preview' ? <CodeIcon /> : <EyeIcon />}
            {view === 'preview' ? 'Edit' : 'Preview'}
          </Button>
        )}
        {opened?.kind === 'text' && (
          <Tip label="Save (Ctrl+S)">
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={!dirty} onClick={() => void save()}>
              <SaveIcon />
              Save
            </Button>
          </Tip>
        )}
      </div>
      {error && <p className="border-b px-3 py-2 text-xs text-destructive">{error}</p>}
      {opened?.kind === 'text' &&
        (kind && view === 'preview' ? (
          kind === 'markdown' ? (
            <div className="min-h-0 flex-1 overflow-auto p-4">
              <MessageResponse>{text}</MessageResponse>
            </div>
          ) : (
            // Scripts run, but the page cannot reach the app. Files it links to by a relative path do not load here.
            <iframe title={path} sandbox="allow-scripts" srcDoc={text} className="min-h-0 w-full flex-1 bg-white" />
          )
        ) : (
          <CodeMirror
            value={text}
            onChange={change}
            theme={dark ? 'dark' : 'light'}
            extensions={language ? [fit, language] : [fit]}
            height="100%"
            className="min-h-0 flex-1 overflow-hidden text-[13px]"
          />
        ))}
      {opened?.kind === 'image' && (
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-muted/40 p-4">
          <img src={`data:${opened.type};base64,${opened.data}`} alt={path} className="max-h-full max-w-full object-contain" />
        </div>
      )}
      {opened?.kind === 'document' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">The text of this file, to read. Open it in its own app to edit it.</p>
          <pre className="whitespace-pre-wrap break-words p-4 font-sans text-sm">{opened.text}</pre>
        </div>
      )}
      {opened?.kind === 'other' && <p className="p-6 text-center text-sm text-muted-foreground">{opened.reason}</p>}
    </div>
  )
}
