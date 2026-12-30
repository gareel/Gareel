import { BellIcon, MessageSquareTextIcon, PaletteIcon, RefreshCwIcon, SearchIcon, SquareTerminalIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Screen, ScreenHeader, ScreenSections, ScreenTitle } from './Screen'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tip } from '@/components/tip'
import { call, type Appearance, type ResponseStyle, type Settings, type Update } from './api'
import { errorOf } from './text'

const modes = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
] as const

// The swatch shows the accent as it looks in the current mode.
const Swatch = ({ colour, children }: { colour: string; children: string }) => (
  <span className="flex items-center gap-2">
    <span className={`size-3 rounded-full ${colour}`} />
    {children}
  </span>
)
const accents = [
  { value: 'amber', label: <Swatch colour="bg-[oklch(0.78_0.15_72)]">Amber</Swatch> },
  { value: 'blue', label: <Swatch colour="bg-[oklch(0.64_0.16_252)]">Blue</Swatch> }
] as const

const places = [
  { value: 'computer', label: 'On this computer', hint: 'Runs as you' },
  { value: 'docker', label: 'In Docker', hint: 'Sees only the project. Needs Docker.' }
] as const

const sections = [
  { value: 'appearance', label: 'Appearance', icon: PaletteIcon },
  { value: 'responses', label: 'Responses', icon: MessageSquareTextIcon },
  { value: 'commands', label: 'Commands', icon: SquareTerminalIcon },
  { value: 'notifications', label: 'Notifications', icon: BellIcon },
  { value: 'search', label: 'Web search', icon: SearchIcon },
  { value: 'updates', label: 'Updates', icon: RefreshCwIcon }
] as const

type Props = {
  open: boolean
  appearance: Appearance
  onChange: (change: Partial<Appearance>) => void
  settings: Settings | null
  onSaved: (settings: Settings) => void
  update: Update | null
}

const updateText = ({ state, next }: Update): string =>
  ({
    off: 'Runs from source',
    store: 'The Microsoft Store updates Gareel',
    latest: 'Up to date',
    checking: 'Checking...',
    downloading: `Downloading ${next}...`,
    ready: `${next} is ready`,
    failed: 'Could not check'
  })[state]

// How the agent writes: added to its instructions, and to running chats at their next message.
const styles = [
  { value: 'concise', label: 'Concise' },
  { value: 'normal', label: 'Normal' },
  { value: 'detailed', label: 'Detailed' }
] as const
const styleModes = [
  { mode: 'chat', label: 'Chat' },
  { mode: 'work', label: 'Code' }
] as const

// Web search services. Both work without a key, up to a free limit.
const searchServices = [
  { value: 'exa', label: 'Exa', keyPage: 'https://dashboard.exa.ai/api-keys' },
  { value: 'tavily', label: 'Tavily', keyPage: 'https://app.tavily.com' }
] as const

// One setting: its name on the left, its control on the right. Rows are divided by a line.
const Rows = ({ children }: { children: React.ReactNode }) => <section className="divide-y border-y">{children}</section>
const Row = ({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) => (
  <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5">
    <Tip label={hint} side="right">
      <Label htmlFor={htmlFor}>{label}</Label>
    </Tip>
    <div className="flex min-w-0 items-center gap-3 text-sm text-muted-foreground">{children}</div>
  </div>
)

type Option<T extends string> = { value: T; label: React.ReactNode; hint?: string }

function ChoiceRow<T extends string>(props: { label: string; options: readonly Option<T>[]; value: T; onChange: (value: T) => void }) {
  const { label, options, value, onChange } = props
  return (
    <Row label={label}>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger aria-label={label} className="min-w-40 text-foreground">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="end" className="p-1">
          {options.map((option) => (
            <Tip key={option.value} label={option.hint} side="left" delay={500}>
              <SelectItem value={option.value}>{option.label}</SelectItem>
            </Tip>
          ))}
        </SelectContent>
      </Select>
    </Row>
  )
}

type DockerState = 'linux' | 'windows' | 'stopped' | 'missing'
const dockerText: Record<DockerState, string> = {
  linux: 'Ready',
  windows: 'Set to Windows containers. Switch to Linux containers.',
  stopped: 'Not running',
  missing: 'Not found'
}

// Where the agent's commands run: on the computer itself, or in Docker for users who have it.
function Commands({ docker, onSave }: { docker: Settings['docker']; onSave: (docker: Partial<Settings['docker']>) => void }) {
  const [image, setImage] = useState(docker.image)
  const [state, setState] = useState<DockerState | null>(null)
  const check = () => {
    setState(null)
    call<{ state: DockerState }>('/docker').then(
      (found) => setState(found.state),
      () => setState('stopped')
    )
  }
  useEffect(() => {
    if (docker.on) check()
  }, [docker.on])
  useEffect(() => setImage(docker.image), [docker.image])

  return (
    <Rows>
      <ChoiceRow label="Run commands" options={places} value={docker.on ? 'docker' : 'computer'} onChange={(place) => onSave({ on: place === 'docker' })} />
      {docker.on && (
        <>
          <Row label="Docker">
            <span role="status" className={state && state !== 'linux' ? 'text-destructive' : undefined}>
              {state ? dockerText[state] : 'Checking...'}
            </span>
            {state === 'missing' && (
              <a href="https://docs.docker.com/get-started/get-docker/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                Install
              </a>
            )}
            {state && state !== 'linux' && (
              <Button variant="outline" size="sm" onClick={check}>
                Check again
              </Button>
            )}
          </Row>
          <Row label="Image" htmlFor="dockerImage" hint="The programs a command can use. Docker downloads it the first time.">
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                onSave({ image })
              }}
            >
              {image.trim() !== docker.image && <Button type="submit">Save</Button>}
              <Input id="dockerImage" value={image} onChange={(event) => setImage(event.target.value)} spellCheck={false} className="w-56 text-foreground" />
            </form>
          </Row>
        </>
      )}
    </Rows>
  )
}

// Everything that is not models, connectors, skills or memory, one section at a time, picked in a nav on the left
// (on top on a narrow window). Appearance and the search service apply at once; a search key saves with its own button.
export function SettingsScreen({ open, appearance, onChange, settings, onSaved, update }: Props) {
  const [section, setSection] = useState<(typeof sections)[number]['value']>('appearance')
  const [searchKey, setSearchKey] = useState('')
  const [error, setError] = useState('')
  const service = settings?.search.provider ?? 'exa'
  const { label, keyPage } = searchServices.find(({ value }) => value === service)!
  const hasKey = { exa: settings?.search.hasExaKey === true, tavily: settings?.search.hasTavilyKey === true }
  const hasSearchKey = hasKey[service]

  useEffect(() => {
    if (open) (setSearchKey(''), setError(''))
  }, [open, section])

  async function saveSetting(change: {
    searchProvider?: 'exa' | 'tavily'
    searchKey?: string
    removeSearchKey?: boolean
    style?: { mode: 'chat' | 'work'; style: ResponseStyle }
    notifications?: boolean
    docker?: Partial<Settings['docker']>
  }) {
    try {
      onSaved(await call<Settings>('/settings', change))
      setSearchKey('')
      setError('')
    } catch (caught) {
      setError(errorOf(caught))
    }
  }

  return (
    <Screen open={open}>
      <ScreenHeader>
        <ScreenTitle>Settings</ScreenTitle>
      </ScreenHeader>
      <ScreenSections sections={sections} value={section} onChange={setSection}>
        {section === 'appearance' && (
          <Rows>
            <ChoiceRow label="Mode" options={modes} value={appearance.mode} onChange={(mode) => onChange({ mode })} />
            <ChoiceRow label="Accent" options={accents} value={appearance.accent} onChange={(accent) => onChange({ accent })} />
          </Rows>
        )}
        {section === 'responses' && settings && (
          <Rows>
            {styleModes.map(({ mode, label }) => (
              <ChoiceRow
                key={mode}
                label={`Style in ${label}`}
                options={styles.map((style) => ({ ...style, hint: settings.styleText[style.value] }))}
                value={settings.style[mode]}
                onChange={(style) => void saveSetting({ style: { mode, style } })}
              />
            ))}
          </Rows>
        )}
        {section === 'commands' && settings && <Commands docker={settings.docker} onSave={(docker) => void saveSetting({ docker })} />}
        {section === 'notifications' && settings && (
          <Rows>
            <Row label="When a chat is done or needs you" htmlFor="notifications">
              <Switch id="notifications" checked={settings.notifications} onCheckedChange={(notifications) => void saveSetting({ notifications })} />
            </Row>
          </Rows>
        )}
        {section === 'search' && (
          <Rows>
            <ChoiceRow
              label="Search with"
              options={searchServices}
              value={service}
              onChange={(searchProvider) => (setSearchKey(''), void saveSetting({ searchProvider }))}
            />
            <Row label={`${label} key`} htmlFor="searchKey">
              {!hasSearchKey && (
                <a href={keyPage} target="_blank" rel="noreferrer" className="shrink-0 underline underline-offset-2">
                  Get a key
                </a>
              )}
              <form
                className="flex min-w-0 gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveSetting({ searchKey })
                }}
              >
                {searchKey ? (
                  <Button type="submit">Save</Button>
                ) : (
                  hasSearchKey && (
                    <Button type="button" variant="outline" onClick={() => saveSetting({ removeSearchKey: true })}>
                      Remove
                    </Button>
                  )
                )}
                <Input
                  id="searchKey"
                  type="password"
                  value={searchKey}
                  onChange={(event) => setSearchKey(event.target.value)}
                  placeholder={hasSearchKey ? 'Saved' : 'Optional'}
                  className="w-56 text-foreground"
                />
              </form>
            </Row>
          </Rows>
        )}
        {section === 'updates' && update && (
          <Rows>
            <Row label={`Gareel ${update.current}`}>
              <span aria-live="polite">{updateText(update)}</span>
              {update.state === 'ready' ? (
                <Button onClick={() => void call('/update/restart', {})}>Restart to update</Button>
              ) : (
                update.state !== 'off' &&
                update.state !== 'store' && (
                  <Button variant="outline" disabled={update.state !== 'latest' && update.state !== 'failed'} onClick={() => void call('/update/check', {})}>
                    Check now
                  </Button>
                )
              )}
            </Row>
          </Rows>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </ScreenSections>
    </Screen>
  )
}
