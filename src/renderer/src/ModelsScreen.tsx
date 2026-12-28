import { PlugIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { useEffect, useState } from 'react'
import { siAnthropic } from 'simple-icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { call, isComplete, type Provider, type ProviderType, type Settings } from './api'
import { Screen, ScreenFooter, ScreenHeader, ScreenTitle } from './Screen'

type Props = {
  open: boolean
  settings: Settings | null
  onSaved: (settings: Settings) => void
}
type Model = { id: string; name: string }

export const AnthropicLogo = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={siAnthropic.path} />
  </svg>
)
export const types: Record<ProviderType, { name: string; Icon: React.ComponentType }> = {
  compatible: { name: 'OpenAI-compatible endpoint', Icon: PlugIcon },
  anthropic: { name: 'Anthropic', Icon: AnthropicLogo }
}

const errorOf = (caught: unknown): string => (caught instanceof Error ? caught.message : String(caught))
const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// The providers the user set up, one row each, and which one chats use.
// Add API key and Edit open the provider form in a pop-up.
export function ModelsScreen({ open, settings, onSaved }: Props) {
  const providers = settings?.providers ?? []
  // null: no form. 'new': adding. Otherwise the id of the provider being edited.
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState('')

  // With nothing set up yet, the form for a first provider is open straight away.
  useEffect(() => {
    if (open) setEditing(settings && settings.providers.length === 0 ? 'new' : null)
    setError('')
  }, [open])

  async function use(id: string) {
    try {
      onSaved(await call<Settings>('/settings', { active: id }))
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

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
      <ScreenHeader>
        <ScreenTitle>Models</ScreenTitle>
      </ScreenHeader>
      {providers.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No providers yet.</p>}
      {providers.length > 0 && (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead className="hidden sm:table-cell">Endpoint</TableHead>
                <TableHead className="hidden sm:table-cell">Key</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {providers.map((provider) => {
                const { Icon } = types[provider.type]
                const active = provider.id === settings?.active
                return (
                  <TableRow key={provider.id} data-state={editing === provider.id ? 'selected' : undefined}>
                    <TableCell>
                      <div className="flex items-center gap-2 [&_svg]:size-4 [&_svg]:shrink-0">
                        <Icon />
                        <span className="max-w-40 truncate font-medium">{provider.name}</span>
                        {active && <Badge variant="secondary">In use</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-48 truncate font-mono text-xs text-muted-foreground sm:table-cell">
                      {provider.type === 'anthropic' ? 'api.anthropic.com' : hostOf(provider.baseURL)}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {provider.hasKey ? 'Saved' : <span className="text-destructive">Missing</span>}
                    </TableCell>
                    <TableCell className="max-w-48 truncate font-mono text-xs">
                      {provider.model || <span className="font-sans text-destructive">None</span>}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {!active && (
                          <Tip label={isComplete(provider) ? undefined : 'Add a key and model first'}>
                            <span className="inline-flex">
                              <Button size="sm" variant="outline" disabled={!isComplete(provider)} onClick={() => use(provider.id)}>
                                Use
                              </Button>
                            </span>
                          </Tip>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => (setEditing(provider.id), setError(''))}>
                          Edit
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <ScreenFooter>
        <Button onClick={() => (setEditing('new'), setError(''))}>
          <PlusIcon />
          Add API key
        </Button>
      </ScreenFooter>
      <Dialog open={editing !== null} onOpenChange={(next) => !next && setEditing(null)}>
        <DialogContent>
          {editing !== null && (
            <ProviderForm
              key={editing}
              provider={providers.find((provider) => provider.id === editing)}
              onSaved={(next) => {
                onSaved(next)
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
      setModelsNote('Loading models...')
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
