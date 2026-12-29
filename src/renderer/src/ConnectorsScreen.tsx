import { PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Screen, ScreenFooter, ScreenHeader, ScreenTitle } from './Screen'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { AllowedTools } from './AllowedTools'
import { call } from './api'
import catalog from './connector-catalog.json'

type Connector = { id: string; name: string; url: string; command?: string; enabled: boolean; signedIn: boolean; hasToken: boolean; allowed: string[] }
type Suggestion = (typeof catalog.connectors)[number]
type Status = { tools?: number; needsSignIn?: boolean; error?: string; checking?: boolean; waiting?: boolean }

// The service's logo from the catalog, or its first letter when there is none.
function Logo({ name, icon }: { name: string; icon?: string }) {
  return icon ? (
    <img src={icon} alt="" className="size-8 shrink-0 rounded-md bg-white object-contain p-1" />
  ) : (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-sm font-medium text-muted-foreground">
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

const errorOf = (caught: unknown): string => (caught instanceof Error ? caught.message : String(caught))

// Connectors are MCP servers: remote ones by URL, local ones a program on this computer.
// The agent can use their tools in every chat; each use asks first, unless the user always allows it.
export function ConnectorsScreen({ open }: { open: boolean }) {
  const [list, setList] = useState<Connector[]>([])
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [transport, setTransport] = useState<'http' | 'sse'>('http')
  const [kind, setKind] = useState<'remote' | 'local'>('remote')
  const [command, setCommand] = useState('')
  const [env, setEnv] = useState('')
  const [needsKey, setNeedsKey] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function check(id: string) {
    setStatus((all) => ({ ...all, [id]: { ...all[id], checking: true } }))
    const result = await call<Status>('/connectors/check', { id }).catch((caught) => ({ error: errorOf(caught) }))
    setStatus((all) => ({ ...all, [id]: result }))
  }

  async function load(checkAll = false) {
    const connectors = await call<Connector[]>('/connectors')
    setList(connectors)
    if (checkAll) connectors.filter((item) => item.enabled).forEach((item) => void check(item.id))
  }

  useEffect(() => {
    if (!open) return
    setAdding(false)
    setError('')
    load(true).catch((caught) => setError(errorOf(caught)))
  }, [open])

  // A sign-in finishes in the browser; coming back to the window checks again.
  useEffect(() => {
    if (!open) return
    const back = () => {
      const waiting = Object.entries(status).filter(([, item]) => item.waiting)
      if (waiting.length) load().then(() => waiting.forEach(([id]) => void check(id)))
    }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [open, status])

  async function add(event: React.FormEvent) {
    event.preventDefault()
    try {
      const connectors = await call<Connector[]>('/connectors', kind === 'local' ? { name, command, env } : { name, url, transport, token: token || undefined })
      setList(connectors)
      setAdding(false)
      setError('')
      const added = connectors.at(-1)
      if (added) void check(added.id)
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  function openAdd(suggestion?: Suggestion) {
    setName(suggestion?.name ?? '')
    setUrl(suggestion?.url ?? '')
    setTransport((suggestion?.transport as 'http' | 'sse' | undefined) ?? 'http')
    setNeedsKey(!!suggestion)
    setKind('remote')
    setCommand('')
    setEnv('')
    setToken('')
    setError('')
    setAdding(true)
  }

  // A suggestion that needs a key opens the form with its key field; the others are added straight away.
  async function addSuggestion(suggestion: Suggestion) {
    if (suggestion.signIn === 'key') return openAdd(suggestion)
    setBusy(suggestion.id)
    setError('')
    try {
      const connectors = await call<Connector[]>('/connectors', { name: suggestion.name, url: suggestion.url, transport: suggestion.transport })
      setList(connectors)
      const added = connectors.at(-1)
      if (added) void (suggestion.signIn === 'browser' ? signIn(added.id) : check(added.id))
    } catch (caught) {
      setError(errorOf(caught))
    } finally {
      setBusy('')
    }
  }

  async function change(id: string, input: { enabled?: boolean; remove?: boolean; signOut?: boolean; askAgain?: string }) {
    try {
      setList(await call<Connector[]>('/connectors/change', { id, ...input }))
      if (input.enabled || input.signOut) void check(id)
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  async function signIn(id: string) {
    setError('')
    try {
      const { signedIn } = await call<{ signedIn: boolean }>('/connectors/sign-in', { id })
      if (signedIn) return void (await load(), check(id))
      setStatus((all) => ({ ...all, [id]: { ...all[id], waiting: true } }))
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  function note(item: Connector): React.ReactNode {
    const state = status[item.id]
    if (!item.enabled) return 'Off'
    if (!state || state.checking) return <Spinner className="size-3" />
    if (state.waiting) return 'Finish signing in in your browser, then come back here.'
    if (state.needsSignIn) return 'Needs you to sign in.'
    if (state.error) return <span className="text-destructive">{state.error}</span>
    return `${state.tools} ${state.tools === 1 ? 'tool' : 'tools'}`
  }

  // Suggestions not added yet, narrowed by the search box.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const suggestions = catalog.connectors.filter(
    (suggestion) =>
      !list.some((item) => item.url === suggestion.url) &&
      words.every((word) => `${suggestion.name} ${suggestion.description} ${suggestion.category}`.toLowerCase().includes(word))
  )

  return (
    <Screen open={open}>
      <ScreenHeader>
        <ScreenTitle>Connectors</ScreenTitle>
      </ScreenHeader>
      <Dialog open={adding} onOpenChange={(next) => (setAdding(next), setError(''))}>
        <DialogContent>
          <form onSubmit={add} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{needsKey ? `Add ${name}` : 'Add connector'}</DialogTitle>
            </DialogHeader>
            {!needsKey && (
              <Tabs value={kind} onValueChange={(value) => setKind(value as 'remote' | 'local')}>
                <TabsList className="w-full">
                  <TabsTrigger value="remote">Server address</TabsTrigger>
                  <TabsTrigger value="local">Program on this computer</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
            <div className="grid gap-2">
              <Label htmlFor="connector-name">Name</Label>
              <Input id="connector-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={kind === 'local' ? 'Files' : 'Linear'} />
            </div>
            {kind === 'local' ? (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="connector-command">Command</Label>
                  <Input
                    id="connector-command"
                    className="font-mono"
                    value={command}
                    onChange={(event) => setCommand(event.target.value)}
                    placeholder="npx -y @modelcontextprotocol/server-memory"
                  />
                  <p className="text-xs text-muted-foreground">The command from the connector's instructions. Use quotes around paths with spaces.</p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="connector-env">Settings (optional)</Label>
                  <Textarea
                    id="connector-env"
                    className="min-h-16 font-mono text-xs"
                    value={env}
                    onChange={(event) => setEnv(event.target.value)}
                    placeholder="API_KEY=..."
                  />
                  <p className="text-xs text-muted-foreground">One NAME=value per line, such as a key the program needs. Stored encrypted.</p>
                </div>
                <p className="flex gap-2 text-sm">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                  Gareel runs this program on your computer, with access to everything you can access. Only add programs you trust.
                </p>
              </>
            ) : (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="connector-url">Server address</Label>
                  <Input id="connector-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://mcp.example.com/mcp" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="connector-token">{needsKey ? 'Key' : 'Key (optional)'}</Label>
                  <Input id="connector-token" type="password" autoFocus={needsKey} value={token} onChange={(event) => setToken(event.target.value)} />
                  <p className="text-xs text-muted-foreground">
                    {needsKey
                      ? 'This service needs a key. Create one in its settings and paste it here.'
                      : 'Leave empty if the service has you sign in instead.'}
                  </p>
                </div>
              </>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => (setAdding(false), setError(''))}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || (kind === 'local' ? !command.trim() : !url.trim() || (needsKey && !token.trim()))}>
                Add
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {list.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No connectors yet.</p>
      ) : (
        <ul className="min-w-0 divide-y rounded-md border">
          {list.map((item) => (
            <li key={item.id} className="flex items-center gap-3 p-3">
              <Logo name={item.name} icon={item.url ? catalog.connectors.find((suggestion) => suggestion.url === item.url)?.icon : undefined} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <Tip label={item.command ?? item.url} delay={500}>
                  <p className="truncate font-mono text-xs text-muted-foreground">{item.command ?? item.url}</p>
                </Tip>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                  {note(item)}
                  {item.allowed.length > 0 && (
                    <>
                      ·
                      <AllowedTools name={item.name} allowed={item.allowed} onRemove={(tool) => change(item.id, { askAgain: tool })} />
                    </>
                  )}
                </div>
              </div>
              {item.enabled && status[item.id]?.needsSignIn && !status[item.id]?.waiting && (
                <Button size="sm" onClick={() => signIn(item.id)}>
                  Sign in
                </Button>
              )}
              {item.signedIn && (
                <Button size="sm" variant="ghost" onClick={() => change(item.id, { signOut: true })}>
                  Sign out
                </Button>
              )}
              <Tip label="Remove">
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${item.name}`} onClick={() => change(item.id, { remove: true })}>
                  <Trash2Icon />
                </Button>
              </Tip>
              <Switch aria-label={`Use ${item.name}`} checked={item.enabled} onCheckedChange={(enabled) => change(item.id, { enabled })} />
            </li>
          ))}
        </ul>
      )}
      {error && !adding && <p className="text-sm text-destructive">{error}</p>}
      <ScreenFooter>
        <Button onClick={() => openAdd()}>
          <PlusIcon />
          Add connector
        </Button>
      </ScreenFooter>
      <section className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xs tracking-wide text-muted-foreground uppercase">Suggested</h2>
          <Input
            aria-label="Search suggested connectors"
            placeholder="Search"
            className="h-8 max-w-48"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {suggestions.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{query ? 'No matches.' : 'You have added every suggestion.'}</p>
        ) : (
          <ul className="grid min-w-0 gap-x-8 sm:grid-cols-2">
            {suggestions.map((suggestion) => (
              <li key={suggestion.id} className="flex min-w-0 items-center gap-3 border-b py-3">
                <Logo name={suggestion.name} icon={suggestion.icon} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{suggestion.name}</p>
                  <Tip label={suggestion.description} delay={500}>
                    <p className="truncate text-xs text-muted-foreground">{suggestion.description}</p>
                  </Tip>
                </div>
                <Tip label="Add">
                  <Button
                    size="icon-sm"
                    aria-label={`Add ${suggestion.name}`}

                    disabled={busy === suggestion.id}
                    onClick={() => addSuggestion(suggestion)}
                  >
                    {busy === suggestion.id ? <Spinner /> : <PlusIcon />}
                  </Button>
                </Tip>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Screen>
  )
}
