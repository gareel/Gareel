import { CheckIcon, ChevronRightIcon, CreditCardIcon, DownloadIcon, EllipsisIcon, KeyRoundIcon, LaptopIcon, PlugIcon, PlusIcon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { useEffect, useMemo, useState } from 'react'
import { siAnthropic, siOllama } from 'simple-icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ChatGPTAccount, ChatGPTLogo, ContinueWithChatGPT, UsingYourPlan } from './ChatGPT'
import { activeProvider, call, isReachable, type Provider, type Settings } from './api'
import { cn } from '@/lib/utils'
import { LONG, shortlist, type Model } from './shortlist'
import { OpenRouterLogo, SignInWithOpenRouter, UsingFreeModel } from './OpenRouter'
import { Screen, ScreenSections, ScreenTitle } from './Screen'
import { services } from './start'
import { useModels } from './useModels'
import { errorOf } from './text'

type Props = {
  open: boolean
  settings: Settings | null
  onSaved: (settings: Settings) => void
}

const AnthropicLogo = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={siAnthropic.path} />
  </svg>
)
const OllamaLogo = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={siOllama.path} />
  </svg>
)
// OpenAI's logo is the one of ChatGPT.
const logos: Record<string, React.ComponentType> = { Anthropic: AnthropicLogo, OpenAI: ChatGPTLogo, OpenRouter: OpenRouterLogo }
const serviceIcon = (name: string) => logos[name] ?? PlugIcon
// By its address and not its name, which the user can change.
export function iconOf({ type, baseURL }: Provider): React.ComponentType {
  if (type === 'chatgpt') return ChatGPTLogo
  if (type === 'ollama') return OllamaLogo
  return serviceIcon(services.find((service) => service.type === type && (type === 'anthropic' || hostOf(service.baseURL) === hostOf(baseURL)))?.name ?? '')
}

const sections = [
  { value: 'plans', label: 'Subscriptions', icon: CreditCardIcon },
  { value: 'keys', label: 'API keys', icon: KeyRoundIcon },
  { value: 'local', label: 'Local models', icon: LaptopIcon }
] as const

const LOADING = 'Loading models...'
const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// The providers the user set up, each with its models and which of them the chat's model menu shows first.
// Models on this computer have their own section, without a key. Add API key and Edit open the provider form in a pop-up.
export function ModelsScreen({ open, settings, onSaved }: Props) {
  // 'start': nothing is connected yet, so the page asks which way the user wants to go.
  const [section, setSection] = useState<(typeof sections)[number]['value'] | 'start'>('keys')
  const [service, setService] = useState(services[0].name)
  const keys = settings?.providers.filter((provider) => provider.type !== 'ollama' && provider.type !== 'chatgpt') ?? []
  const plans = settings?.providers.filter((provider) => provider.type === 'chatgpt') ?? []
  // null: no form. 'new': adding. Otherwise the id of the provider being edited.
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // What the user just signed in to. Kept while the pop-up closes, so its text stays.
  const [welcome, setWelcome] = useState<{ to: 'chatgpt' | 'openrouter'; open: boolean }>({ to: 'chatgpt', open: false })
  const [error, setError] = useState('')
  // Counts saved forms: a new key can list other models, so the lists are asked again.
  const [saves, setSaves] = useState(0)

  // Opens at the section of the model in use.
  useEffect(() => {
    const type = activeProvider(settings)?.type
    if (open) setSection(!settings?.providers.length ? 'start' : type === 'ollama' ? 'local' : type === 'chatgpt' ? 'plans' : 'keys')
    setEditing(null)
    setAdding(false)
    setError('')
  }, [open, settings === null])

  const editedAccount = plans.find((provider) => provider.id === editing)
  const signedIn = (next: Settings) => (onSaved(next), setWelcome({ to: 'chatgpt', open: true }))
  const signedInToOpenRouter = (next: Settings) => (onSaved(next), setEditing(null), setWelcome({ to: 'openrouter', open: true }))
  const add = (name: string) => (setService(name), setEditing('new'), setError(''))
  async function remove(id: string) {
    try {
      const next = await call<Settings>('/providers/delete', { id })
      onSaved(next)
      setEditing(null)
      if (!next.providers.length) setSection('start')
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  return (
    <>
      <Screen open={open}>
        <div className="flex items-center justify-between gap-2">
          <ScreenTitle>{section === 'start' ? 'Connect a model' : 'Models'}</ScreenTitle>
          {section === 'keys' && (
            <Button onClick={() => add(services[0].name)}>
              <PlusIcon />
              Add API key
            </Button>
          )}
          {section === 'local' && (
            <Button onClick={() => (setAdding(true), setError(''))}>
              <PlusIcon />
              Add model
            </Button>
          )}
        </div>
        {section === 'start' ? (
          <StartGuide onService={add} onLocal={() => setSection('local')} onSignedIn={signedIn} onOpenRouter={signedInToOpenRouter} />
        ) : (
          <ScreenSections sections={sections} value={section} onChange={(next) => (setSection(next), setError(''))}>
            {section === 'keys' && keys.length === 0 && <p className="text-sm text-muted-foreground">No API keys yet.</p>}
            {(section === 'plans' || (section === 'keys' && keys.length > 0)) && (
              <div className="divide-y overflow-hidden rounded-md border">
                {section === 'plans' && plans.length === 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-2 pl-4 text-sm">
                    <span className="mr-auto">Use your ChatGPT plan</span>
                    <ContinueWithChatGPT onSaved={signedIn} onError={setError} />
                  </div>
                )}
                {(section === 'plans' ? plans : keys).map((provider) => (
                  <ProviderModels
                    key={`${provider.id} ${saves}`}
                    provider={provider}
                    active={provider.id === settings?.active}
                    onSaved={onSaved}
                    onEdit={() => (setEditing(provider.id), setError(''))}
                    onRemove={() => void remove(provider.id)}
                  />
                ))}
              </div>
            )}
            {section === 'local' && settings && <LocalModels settings={settings} onSaved={onSaved} onRemove={remove} adding={adding} onAdding={setAdding} />}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </ScreenSections>
        )}
        <Dialog open={editing !== null} onOpenChange={(next) => !next && setEditing(null)}>
          <DialogContent>
            {editedAccount && (
              <ChatGPTAccount
                provider={editedAccount}
                onSaved={(next) => {
                  onSaved(next)
                  setSaves(saves + 1)
                  setEditing(null)
                }}
              />
            )}
            {editing !== null && !editedAccount && (
              <ProviderForm
                key={editing}
                provider={keys.find((provider) => provider.id === editing)}
                service={service}
                onSaved={(next) => {
                  onSaved(next)
                  setSaves(saves + 1)
                  setEditing(null)
                }}
                onOpenRouter={signedInToOpenRouter}
                onCancel={() => setEditing(null)}
              />
            )}
          </DialogContent>
        </Dialog>
      </Screen>
      {/* Apart from the page: after a first sign-in the chat opens. */}
      <Dialog open={welcome.open} onOpenChange={(open) => setWelcome({ ...welcome, open })}>
        <DialogContent>
          {welcome.to === 'chatgpt' ? (
            <UsingYourPlan onClose={() => setWelcome({ ...welcome, open: false })} />
          ) : (
            <UsingFreeModel onClose={() => setWelcome({ ...welcome, open: false })} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

// The first screen of a new user: which model to work with. Once one is connected, the chat opens.
type StartProps = {
  onService: (name: string) => void
  onLocal: () => void
  onSignedIn: (settings: Settings) => void
  onOpenRouter: (settings: Settings) => void
}
function StartGuide({ onService, onLocal, onSignedIn, onOpenRouter }: StartProps) {
  const [error, setError] = useState('')
  const [freeError, setFreeError] = useState('')
  const problem = (text: string) =>
    text && (
      <p role="alert" className="text-sm text-destructive">
        {text}
      </p>
    )
  const choice = (name: string, Icon: React.ComponentType, onClick: () => void, tip?: string) => (
    <Tip key={name} label={tip}>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium outline-none hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset [&_svg]:size-4"
      >
        <Icon />
        {name}
        <ChevronRightIcon className="ml-auto text-muted-foreground" />
      </button>
    </Tip>
  )
  return (
    <div className="grid max-w-xl gap-6">
      <p className="text-sm text-muted-foreground">
        Gareel needs an AI model to work with. Use the ChatGPT plan you have, try a free model, pay a provider for what you use, or run a model on this
        computer.
      </p>
      <section className="grid justify-items-start gap-3">
        <h2 className="text-base font-semibold">Use my ChatGPT plan</h2>
        <ContinueWithChatGPT onSaved={onSignedIn} onError={setError} />
        {problem(error)}
      </section>
      <section className="grid justify-items-start gap-3">
        <h2 className="text-base font-semibold">Try a free model</h2>
        <SignInWithOpenRouter onSaved={onOpenRouter} onError={setFreeError} />
        {problem(freeError)}
      </section>
      <section className="grid gap-3">
        <h2 className="text-base font-semibold">Use an API key</h2>
        <div className="divide-y overflow-hidden rounded-md border">
          {services.map(({ name, keys }) =>
            choice(name, serviceIcon(name), () => onService(name), keys ? undefined : 'Any service with an OpenAI-compatible API')
          )}
        </div>
      </section>
      <section className="grid gap-3">
        <h2 className="text-base font-semibold">Run a model on my computer</h2>
        <div className="overflow-hidden rounded-md border">{choice('Ollama', OllamaLogo, onLocal)}</div>
      </section>
    </div>
  )
}

// Ollama, as found on this computer. Connect puts its models in the chat's model menu.
type LocalProps = {
  settings: Settings
  onSaved: (settings: Settings) => void
  onRemove: (id: string) => void
  adding: boolean
  onAdding: (adding: boolean) => void
}
function LocalModels({ settings, onSaved, onRemove, adding, onAdding }: LocalProps) {
  const provider = settings.providers.find((item) => item.type === 'ollama')
  const [models, setModels] = useState<Model[] | null>(null)
  const [problem, setProblem] = useState('')
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let current = true
    call<Model[]>('/models', { type: 'ollama' }).then(
      (list) => current && (setModels(list), setProblem('')),
      (caught) => current && setProblem(errorOf(caught))
    )
    return () => {
      current = false
    }
  }, [tries])
  // Downloads are followed while there are any. When one is ready, the lists are asked again.
  const [downloads, setDownloads] = useState<Download[]>([])
  const running = downloads.filter((item) => !item.error).length
  const refresh = () => void call<Settings>('/settings').then((saved) => (onSaved(saved), setTries((count) => count + 1)))
  const show = (next: Download[]) => {
    if (downloads.some((item) => !next.some((other) => other.model === item.model))) refresh()
    setDownloads(next)
  }
  useEffect(() => void call<Download[]>('/ollama/downloads').then(setDownloads), [])
  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => void call<Download[]>('/ollama/downloads').then(show), 1000)
    return () => clearTimeout(timer)
  }, [downloads])
  const usable = models?.filter((model) => !model.noTools) ?? []
  const text = problem || (!models ? LOADING : usable.length ? `${usable.length} model${usable.length === 1 ? '' : 's'}` : 'No models that can use tools yet.')

  async function connect() {
    try {
      onSaved(await call<Settings>('/providers', { type: 'ollama', model: usable[0].id }))
    } catch (caught) {
      setProblem(errorOf(caught))
    }
  }

  return (
    <div className="divide-y overflow-hidden rounded-md border">
      {provider && usable.length > 0 ? (
        <ProviderModels provider={provider} active={provider.id === settings.active} onSaved={onSaved} onRemove={() => onRemove(provider.id)} again={tries} />
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-2 pl-4 text-sm [&_svg]:size-4">
          <OllamaLogo />
          <span className="-ml-2 font-medium">Ollama</span>
          <span role="status" className="min-w-0 text-muted-foreground">
            {text}
          </span>
          <span className="ml-auto flex gap-1">
            {problem.includes('not installed') && (
              <Button size="sm" variant="ghost" asChild>
                <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
                  Get Ollama
                </a>
              </Button>
            )}
            {(problem || (models && !usable.length)) && (
              <Button size="sm" variant="ghost" onClick={() => (setModels(null), setProblem(''), setTries(tries + 1))}>
                Try again
              </Button>
            )}
            {provider && <ProviderMenu provider={provider} onRemove={() => onRemove(provider.id)} />}
            {!provider && usable.length > 0 && (
              <Button size="sm" onClick={() => void connect()}>
                Connect
              </Button>
            )}
          </span>
        </div>
      )}
      {downloads.map((item) => (
        <div key={item.model} className="flex items-center gap-4 py-2 pr-2 pl-4 text-sm">
          <div className="grid min-w-0 flex-1 gap-2">
            <div className="flex flex-wrap justify-between gap-x-4">
              <span className="truncate">{item.model}</span>
              <span className={cn('tabular-nums', item.error ? 'text-destructive' : 'text-muted-foreground')}>
                {item.error ?? (item.done < item.total || !item.total ? `${gigabytes(item.done)} of ${gigabytes(item.total)} GB` : 'Almost ready...')}
              </span>
            </div>
            {!item.error && <Progress value={item.total ? (100 * item.done) / item.total : 0} aria-label={`Downloading ${item.model}`} />}
          </div>
          {item.error && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void call<Download[]>('/ollama/download', { model: item.model }).then(setDownloads, () => undefined)}
            >
              Try again
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => void call<Download[]>('/ollama/cancel', { model: item.model }).then(setDownloads)}>
            {item.error ? 'Dismiss' : 'Cancel'}
          </Button>
        </div>
      ))}
      <Dialog open={adding} onOpenChange={onAdding}>
        <DialogContent className="sm:max-w-lg">
          <AddModel
            have={[...(models ?? []).map((model) => model.id), ...downloads.map((item) => item.model)]}
            onAdded={(next) => (setDownloads(next), next.length || refresh(), onAdding(false))}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}

type Download = { model: string; total: number; done: number; error?: string }
const gigabytes = (bytes: number): string => (bytes / 1e9).toFixed(1)

type Recommended = { computer: Record<string, string>; models: Suggestion[] }
type Suggestion = { model: string; size: number; good: string; fit: 'fast' | 'slow' | 'too large'; best: boolean }
const FITS = {
  fast: 'Fits on your graphics card',
  slow: 'Does not fit on your graphics card',
  'too large': 'Needs more memory than this computer has to spare'
}

// Downloads a recommended model, or one by its name. Closes once the download has begun; the list then shows how far it is.
function AddModel({ have, onAdded }: { have: string[]; onAdded: (downloads: Download[]) => void }) {
  const [recommended, setRecommended] = useState<Recommended | null>(null)
  useEffect(() => void call<Recommended>('/ollama/recommended').then(setRecommended, () => undefined), [])
  const [name, setName] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  async function add(model: string) {
    setAsking(true)
    setError('')
    try {
      onAdded(await call<Download[]>('/ollama/download', { model }))
    } catch (caught) {
      setError(errorOf(caught))
      setAsking(false)
    }
  }
  return (
    <form onSubmit={(event) => (event.preventDefault(), void add(name))} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Add model</DialogTitle>
      </DialogHeader>
      {recommended && (
        <dl className="flex flex-wrap gap-px overflow-hidden rounded-md border bg-border text-sm">
          {Object.entries(recommended.computer).map(([part, value]) => (
            <div key={part} className="grid grow gap-0.5 bg-popover px-4 py-2">
              <dt className="text-xs text-muted-foreground">{part}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {recommended && (
        <div className="grid gap-2">
          <h3 className="text-sm leading-none font-medium">Recommended</h3>
          <ul aria-label="Recommended models" className="divide-y overflow-hidden rounded-md border text-sm">
            {recommended.models.map(({ model, size, good, fit, best }) => (
              <li
                key={model}
                className={cn(
                  'grid grid-cols-[1fr_auto_4rem_1.75rem] items-center gap-x-3 py-2 pr-2 pl-4 sm:grid-cols-[6rem_1fr_auto_4rem_1.75rem] sm:gap-x-4',
                  best && 'bg-accent/50',
                  fit === 'too large' && 'text-muted-foreground'
                )}
              >
                <div className="sm:contents">
                  <div className="font-medium">{model}</div>
                  <div className="text-muted-foreground">{good}</div>
                </div>
                <span className="text-right text-muted-foreground tabular-nums">{size.toFixed(1)} GB</span>
                <Tip label={FITS[fit]} side="left">
                  <span className={cn('justify-self-start', !best && 'text-muted-foreground', best && 'font-medium')}>
                    {best ? 'Best fit' : fit === 'fast' ? 'Fast' : fit === 'slow' ? 'Slow' : 'Too large'}
                  </span>
                </Tip>
                {have.includes(model) ? (
                  <CheckIcon aria-label="Added" className="size-4 justify-self-center text-muted-foreground" />
                ) : (
                  fit !== 'too large' && (
                    <Button type="button" size="icon-sm" variant="ghost" disabled={asking} aria-label={`Download ${model}`} onClick={() => void add(model)}>
                      <DownloadIcon />
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-2">
        <div className="flex items-center gap-1 text-sm leading-none">
          <Label htmlFor="modelName">Another model</Label>
          <span className="text-muted-foreground">
            (find on{' '}
            <a href="https://ollama.com/search?c=tools" target="_blank" rel="noreferrer" className="underline underline-offset-2">
              ollama.com
            </a>
            )
          </span>
        </div>
        <div className="relative">
          <Input
            id="modelName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name, such as gemma4:12b"
            className="h-10 pr-12 pl-4"
            autoFocus
          />
          <Button
            type="submit"
            size="icon-sm"
            variant="ghost"
            disabled={!name.trim() || asking}
            aria-label="Download"
            className="absolute top-1/2 right-2.5 -translate-y-1/2"
          >
            <DownloadIcon />
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

// What can be done with a provider, behind the three dots of its row.
type ProviderMenuProps = { provider: Provider; onEdit?: () => void; onReset?: () => void; onRemove: () => void }
const ProviderMenu = ({ provider, onEdit, onReset, onRemove }: ProviderMenuProps) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button size="icon-sm" variant="ghost" aria-label={`Options for ${provider.name}`}>
        <EllipsisIcon />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-auto">
      {onEdit && <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>}
      {onReset && <DropdownMenuItem onSelect={onReset}>Reset models</DropdownMenuItem>}
      <DropdownMenuItem variant="destructive" onSelect={onRemove}>
        {provider.type === 'chatgpt' ? 'Sign out' : 'Remove'}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
)

// again: changes when the models or the shortlist changed elsewhere.
type ProviderModelsProps = Omit<ProviderMenuProps, 'onReset'> & {
  active: boolean
  onSaved: (settings: Settings) => void
  again?: number
}

// A choice in a list cannot be empty.
const SAME = ' same'

// One provider, as a row that opens to a switch per model, for the shortlist in the chat's model menu.
function ProviderModels({ provider, active, onSaved, onEdit, onRemove, again }: ProviderModelsProps) {
  const Icon = iconOf(provider)
  const { models, note } = useModels(provider.id, again)
  // Kept here too, so quick clicks do not wait for each other. Undefined: the automatic shortlist.
  const [listed, setListed] = useState(provider.shortlist)
  useEffect(() => setListed(provider.shortlist), [again])
  const [resets, setResets] = useState(0)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const on = shortlist(models, { ...provider, shortlist: listed })
  // The ones that are on come first, as they were when the row opened: a model does not jump away when it is switched off.
  const sorted = useMemo(() => [...models].sort((x, y) => Number(on.includes(y.id)) - Number(on.includes(x.id))), [models, resets, open])
  const found = sorted.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(search.trim().toLowerCase()))
  // One that the provider no longer lists stays in sight.
  const gone =
    provider.helperModel && !models.some((model) => model.id === provider.helperModel) ? [{ id: provider.helperModel, name: provider.helperModel }] : []
  const helperModels = [...gone, ...sorted.filter((model) => !model.noTools || model.id === provider.helperModel)]
  const count = models.filter((model) => !model.noTools && on.includes(model.id)).length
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
  // null: the same as the chat's.
  async function chooseHelperModel(helperModel: string | null) {
    setError('')
    try {
      onSaved(await call<Settings>('/providers', { id: provider.id, helperModel }))
    } catch (caught) {
      setError(errorOf(caught))
    }
  }
  const row = (model: Model) =>
    model.noTools ? (
      <div key={model.id} className="flex justify-between gap-4 px-4 py-2 text-sm text-muted-foreground">
        <span className="truncate">{model.name}</span>
        <Tip label="The agent needs a model that can use tools">
          <span className="shrink-0">No tools</span>
        </Tip>
      </div>
    ) : (
      <Label key={model.id} className="cursor-pointer justify-between gap-4 px-4 py-2 font-normal hover:bg-accent/50">
        <span className="truncate">{model.name}</span>
        <Tip label="Show in the chat's model menu">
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
          <Tip label={provider.type === 'compatible' ? hostOf(provider.baseURL) : provider.account}>
            <span className="max-w-1/2 shrink-0 truncate font-medium">{provider.name}</span>
          </Tip>
          {active && <Badge variant="secondary">In use</Badge>}
          <span className="ml-auto truncate text-muted-foreground">{problem || `${count} model${count === 1 ? '' : 's'} enabled`}</span>
        </button>
        <ProviderMenu provider={provider} onEdit={onEdit} onReset={listed && (() => (void save(undefined), setResets(resets + 1)))} onRemove={onRemove} />
      </div>
      {error && <p className="px-4 pb-3 text-sm text-destructive">{error}</p>}
      {open && (
        <div className="border-t bg-muted/20 py-1">
          {/* Not for Ollama: a second model would need memory of its own. */}
          {provider.type !== 'ollama' && (
            <div className="mb-1 flex items-center justify-between gap-4 border-b py-1.5 pr-2 pl-4 text-sm">
              <Tip label="Helpers read and search for the agent. A cheaper model can often do that.">
                <Label htmlFor={`helpers-${provider.id}`} className="shrink-0 font-normal">
                  Model for helpers
                </Label>
              </Tip>
              <Select value={provider.helperModel ?? SAME} onValueChange={(model) => void chooseHelperModel(model === SAME ? null : model)}>
                <SelectTrigger id={`helpers-${provider.id}`} size="sm" className="min-w-0 border-0 bg-transparent dark:bg-transparent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value={SAME}>Same as chat</SelectItem>
                  {helperModels.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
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
  // The service a new key is for, to start with.
  service: string
  onSaved: (settings: Settings) => void
  onOpenRouter: (settings: Settings) => void
  onCancel: () => void
}

// Adds a provider, or edits one. The model list is asked from the provider once there is a key.
function ProviderForm({ provider, service: firstService, onSaved, onOpenRouter, onCancel }: FormProps) {
  const [service, setService] = useState(services.find((item) => item.name === firstService)!)
  const type = provider?.type ?? service.type
  // Only a service Gareel does not know needs its address and a name.
  const asksURL = provider ? type === 'compatible' : !service.keys
  const [name, setName] = useState(provider?.name ?? '')
  const [baseURL, setBaseURL] = useState(provider?.baseURL ?? service.baseURL)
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
  const usable = models.filter((item) => !item.noTools)
  const options = model && !usable.some((item) => item.id === model) ? [{ id: model, name: model }, ...usable] : usable

  // A key is never tried at another service than the one it was typed for.
  function changeService(next: string) {
    const chosen = services.find((item) => item.name === next)!
    setService(chosen)
    setBaseURL(chosen.baseURL)
    setApiKey('')
    setModel('')
  }

  // Afterwards the chat's menu picks the model, unless the provider has no list to pick from.
  const asksModel = !provider || (models.length === 0 && modelsNote !== '' && modelsNote !== LOADING)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    try {
      onSaved(
        await call<Settings>('/providers', {
          id: provider?.id,
          type,
          name: name || (service.keys && !provider ? service.name : ''),
          baseURL,
          model,
          apiKey: apiKey || undefined
        })
      )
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
          <Label htmlFor="service">Provider</Label>
          <Select value={service.name} onValueChange={changeService}>
            <SelectTrigger id="service" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {services.map(({ name }) => {
                const Icon = serviceIcon(name)
                return (
                  <SelectItem key={name} value={name}>
                    <Icon />
                    {name}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </div>
      )}
      {!provider && service.name === 'OpenRouter' && (
        <div className="grid justify-items-start gap-4">
          <SignInWithOpenRouter onSaved={onOpenRouter} onError={setError} />
          <p className="text-sm text-muted-foreground">Or use a key you have:</p>
        </div>
      )}
      {asksURL && (
        <div className="grid gap-2">
          <Label htmlFor="baseURL">Endpoint URL</Label>
          <Input id="baseURL" value={baseURL} onChange={(e) => setBaseURL(e.target.value)} placeholder="https://openrouter.ai/api/v1" />
        </div>
      )}
      {(provider || asksURL) && (
        <div className="grid gap-2">
          <Label htmlFor="name">Name (optional)</Label>
          <Input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={type === 'anthropic' ? 'Anthropic' : hostOf(baseURL) || 'My endpoint'}
          />
        </div>
      )}
      <div className="grid gap-2">
        <div className="flex justify-between gap-4">
          <Label htmlFor="apiKey">API key</Label>
          {!provider && service.keys && (
            <a
              href={service.keys}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Get a key
            </a>
          )}
        </div>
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
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!complete}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
