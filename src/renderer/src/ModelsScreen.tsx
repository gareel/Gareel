import { ChevronRightIcon, PlugIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { useEffect, useMemo, useState } from 'react'
import { siAnthropic } from 'simple-icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { call, isReachable, type Provider, type ProviderType, type Settings } from './api'
import { cn } from '@/lib/utils'
import { LONG, shortlist, type Model } from './shortlist'
import { Screen, ScreenTitle } from './Screen'
import { useModels } from './useModels'

type Props = {
  open: boolean
  settings: Settings | null
  onSaved: (settings: Settings) => void
}

export const AnthropicLogo = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={siAnthropic.path} />
  </svg>
)
export const types: Record<ProviderType, { name: string; Icon: React.ComponentType }> = {
  compatible: { name: 'OpenAI-compatible endpoint', Icon: PlugIcon },
  anthropic: { name: 'Anthropic', Icon: AnthropicLogo }
}

const LOADING = 'Loading models...'
const errorOf = (caught: unknown): string => (caught instanceof Error ? caught.message : String(caught))
const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// The providers the user set up, each with its models and which of them the chat's model menu shows first.
// Add API key and Edit open the provider form in a pop-up.
export function ModelsScreen({ open, settings, onSaved }: Props) {
  const providers = settings?.providers ?? []
  // null: no form. 'new': adding. Otherwise the id of the provider being edited.
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState('')
  // Counts saved forms: a new key can list other models, so the lists are asked again.
  const [saves, setSaves] = useState(0)

  // With nothing set up yet, the form for a first provider is open straight away.
  useEffect(() => {
    if (open) setEditing(settings && settings.providers.length === 0 ? 'new' : null)
    setError('')
  }, [open])

  async function remove(id: string) {
    try {
      onSaved(await call<Settings>('/providers/delete', { id }))
      setEditing(null)
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  return (
    <Screen open={open}>
      <div className="flex items-center justify-between gap-2">
        <ScreenTitle>Models</ScreenTitle>
        <Button onClick={() => (setEditing('new'), setError(''))}>
          <PlusIcon />
          Add API key
        </Button>
      </div>
      {providers.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No providers yet.</p>}
      {providers.length > 0 && (
        <div className="divide-y overflow-hidden rounded-md border">
          {providers.map((provider) => (
            <ProviderModels
              key={`${provider.id} ${saves}`}
              provider={provider}
              active={provider.id === settings?.active}
              onSaved={onSaved}
              onEdit={() => (setEditing(provider.id), setError(''))}
            />
          ))}
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Dialog open={editing !== null} onOpenChange={(next) => !next && setEditing(null)}>
        <DialogContent>
          {editing !== null && (
            <ProviderForm
              key={editing}
              provider={providers.find((provider) => provider.id === editing)}
              onSaved={(next) => {
                onSaved(next)
                setSaves(saves + 1)
                setEditing(null)
              }}
              onCancel={() => setEditing(null)}
              onDelete={editing !== 'new' ? () => remove(editing) : undefined}
            />
          )}
        </DialogContent>
      </Dialog>
    </Screen>
  )
}

type ProviderModelsProps = { provider: Provider; active: boolean; onSaved: (settings: Settings) => void; onEdit: () => void }

// One provider, as a row that opens to a switch per model, for the shortlist in the chat's model menu.
function ProviderModels({ provider, active, onSaved, onEdit }: ProviderModelsProps) {
  const { Icon } = types[provider.type]
  const { models, note } = useModels(provider.id)
  // Kept here too, so quick clicks do not wait for each other. Undefined: the automatic shortlist.
  const [listed, setListed] = useState(provider.shortlist)
  const [resets, setResets] = useState(0)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const on = shortlist(models, { ...provider, shortlist: listed })
  // The ones that are on come first, as they were when the row opened: a model does not jump away when it is switched off.
  const sorted = useMemo(() => [...models].sort((x, y) => Number(on.includes(y.id)) - Number(on.includes(x.id))), [models, resets, open])
  const found = sorted.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(search.trim().toLowerCase()))
  const count = models.filter((model) => on.includes(model.id)).length
  const problem = isReachable(provider) ? note : 'The API key is missing.'

  async function save(next: string[] | undefined) {
    setListed(next)
    setError('')
    try {
      onSaved(await call<Settings>('/providers', { id: provider.id, shortlist: next ?? null }))
    } catch (caught) {
      setListed(provider.shortlist)
      setError(errorOf(caught))
    }
  }
  const row = (model: Model) => (
    <Label key={model.id} className="cursor-pointer justify-between gap-4 px-4 py-2 font-normal hover:bg-accent/50">
      <span className="truncate">{model.name}</span>
      <Tip label="Show first in the chat's model menu">
        <span className="inline-flex">
          <Switch checked={on.includes(model.id)} onCheckedChange={(next) => save(next ? [...on, model.id] : on.filter((id) => id !== model.id))} />
        </span>
      </Tip>
    </Label>
  )

  return (
    <section aria-label={provider.name}>
      <div className="flex items-center gap-1 pr-2">
        <button
          type="button"
          aria-expanded={open}
          disabled={models.length === 0}
          onClick={() => (setOpen(!open), setSearch(''))}
          className="flex min-w-0 flex-1 items-center gap-2 px-4 py-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset [&_svg]:size-4 [&_svg]:shrink-0"
        >
          <ChevronRightIcon className={cn('text-muted-foreground transition-transform', open && 'rotate-90', models.length === 0 && 'invisible')} />
          <Icon />
          <Tip label={provider.type === 'compatible' ? hostOf(provider.baseURL) : undefined}>
            <span className="max-w-1/2 shrink-0 truncate font-medium">{provider.name}</span>
          </Tip>
          {active && <Badge variant="secondary">In use</Badge>}
          <span className="ml-auto truncate text-muted-foreground">{problem || `${count} of ${models.length} models`}</span>
        </button>
        {open && listed && (
          <Tip label="Back to the automatic choice">
            <Button size="sm" variant="ghost" onClick={() => (void save(undefined), setResets(resets + 1))}>
              Reset
            </Button>
          </Tip>
        )}
        <Button size="sm" variant="ghost" onClick={onEdit}>
          Edit
        </Button>
      </div>
      {error && <p className="px-4 pb-3 text-sm text-destructive">{error}</p>}
      {open && (
        <div className="border-t bg-muted/20 py-1">
          {models.length > LONG && (
            <div className="px-4 py-2">
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search models" aria-label="Search models" />
            </div>
          )}
          {found.map(row)}
          {found.length === 0 && <p className="px-4 py-2 text-sm text-muted-foreground">No models found.</p>}
        </div>
      )}
    </section>
  )
}

type FormProps = {
  provider: Provider | undefined
  onSaved: (settings: Settings) => void
  onCancel: () => void
  onDelete?: () => void
}

// Adds a provider, or edits one. The model list is asked from the provider once there is a key.
function ProviderForm({ provider, onSaved, onCancel, onDelete }: FormProps) {
  const [type, setType] = useState<ProviderType>(provider?.type ?? 'compatible')
  const [name, setName] = useState(provider?.name ?? '')
  const [baseURL, setBaseURL] = useState(provider?.baseURL ?? '')
  const [model, setModel] = useState(provider?.model ?? '')
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState<Model[]>([])
  const [modelsNote, setModelsNote] = useState('')
  const [error, setError] = useState('')
  const hasKey = provider?.hasKey === true

  // Ask the provider which models this key can use, shortly after the user stops typing.
  useEffect(() => {
    setModels([])
    setModelsNote('')
    if (!(apiKey || hasKey) || (type === 'compatible' && !baseURL.trim())) return
    let current = true
    const timer = setTimeout(() => {
      setModelsNote(LOADING)
      call<Model[]>('/models', { id: provider?.id, type, baseURL, apiKey: apiKey || undefined })
        .then((list) => {
          if (!current) return
          setModels(list)
          setModelsNote(list.length ? '' : 'The provider returned no models. Type the model name.')
        })
        .catch((caught) => current && setModelsNote(`${errorOf(caught)} Type the model name to continue without the list.`))
    }, 500)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [type, baseURL, apiKey, hasKey])

  const complete = model.trim() !== '' && (apiKey !== '' || hasKey) && (type === 'anthropic' || baseURL.trim() !== '')
  // A saved model that the list does not contain stays selectable.
  const options = model && !models.some((item) => item.id === model) ? [{ id: model, name: model }, ...models] : models

  // Afterwards the chat's menu picks the model, unless the provider has no list to pick from.
  const asksModel = !provider || (models.length === 0 && modelsNote !== '' && modelsNote !== LOADING)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    try {
      onSaved(await call<Settings>('/providers', { id: provider?.id, type, name, baseURL, model, apiKey: apiKey || undefined }))
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{provider ? `Edit ${provider.name}` : 'Add API key'}</DialogTitle>
      </DialogHeader>
      {!provider && (
        <div className="grid gap-2">
          <Label htmlFor="type">Type</Label>
          <Select value={type} onValueChange={(value) => setType(value as ProviderType)}>
            <SelectTrigger id="type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(types).map(([id, { name, Icon }]) => (
                <SelectItem key={id} value={id}>
                  <Icon />
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {type === 'compatible' && (
        <div className="grid gap-2">
          <Label htmlFor="baseURL">Endpoint URL</Label>
          <Input id="baseURL" value={baseURL} onChange={(e) => setBaseURL(e.target.value)} placeholder="https://openrouter.ai/api/v1" />
        </div>
      )}
      <div className="grid gap-2">
        <Label htmlFor="name">Name (optional)</Label>
        <Input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={type === 'anthropic' ? 'Anthropic' : hostOf(baseURL) || 'My endpoint'}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="apiKey">API key</Label>
        <Input
          id="apiKey"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={hasKey ? 'Saved. Leave empty to keep it.' : ''}
        />
      </div>
      {asksModel && (
        <div className="grid gap-2">
          <Label htmlFor="model">Model</Label>
          {models.length > 0 ? (
            <Select value={model} onValueChange={setModel}>
              <SelectTrigger id="model" className="w-full">
                <SelectValue placeholder="Choose a model" />
              </SelectTrigger>
              <SelectContent>
                {options.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input id="model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Enter a key to load the list" />
          )}
          {modelsNote && <p className="text-xs text-muted-foreground">{modelsNote}</p>}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter className="sm:justify-between">
        {onDelete ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2Icon />
            Remove
          </Button>
        ) : (
          <span />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={!complete}>
            Save
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}
