import {
  BellIcon,
  CheckIcon,
  MessageSquareTextIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  RefreshCwIcon,
  SearchIcon,
  SquareTerminalIcon,
  SunIcon
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Screen, ScreenHeader, ScreenSections, ScreenTitle } from './Screen'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { call, type Appearance, type ResponseStyle, type Settings, type Update } from './api'

const modes = [
  { value: 'system', label: 'System', icon: MonitorIcon },
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon }
] as const

// The swatch shows the accent as it looks in the current mode.
const accents = [
  { value: 'amber', label: 'Amber', swatch: 'bg-[oklch(0.78_0.15_72)]' },
  { value: 'blue', label: 'Blue', swatch: 'bg-[oklch(0.64_0.16_252)]' }
] as const

// The outline button sets its own dark-mode colours, so the chosen look needs both.
const chosen = 'border-primary bg-primary/10 hover:bg-primary/15 dark:border-primary dark:bg-primary/10 dark:hover:bg-primary/15'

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
    off: 'This copy runs from the source code, so it does not update itself.',
    latest: 'This is the newest version Gareel knows of. It checks by itself every few hours.',
    checking: 'Checking for a new version...',
    downloading: `Downloading version ${next}...`,
    ready: `Version ${next} is ready. It installs when you restart or quit Gareel.`,
    failed: 'Could not check for or download a new version. Gareel tries again later.'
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

type DockerState = 'linux' | 'windows' | 'stopped' | 'missing'

// Where the agent's commands run: on the computer itself, or in Docker for users who have it.
function Commands({ docker, onSave, error }: { docker: Settings['docker']; onSave: (docker: Partial<Settings['docker']>) => void; error: string }) {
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
    <section className="grid gap-4">
      <div className="grid gap-2">
        <p className="text-sm font-medium">Where the agent runs commands</p>
        <div className="grid grid-cols-2 gap-2">
          {[false, true].map((on) => (
            <Button
              key={String(on)}
              variant="outline"
              aria-pressed={docker.on === on}
              onClick={() => onSave({ on })}
              className={cn('h-auto flex-col items-start gap-0.5 py-2 whitespace-normal', docker.on === on && chosen)}
            >
              <span>{on ? 'In Docker' : 'On this computer'}</span>
              <span className="text-left text-xs font-normal text-muted-foreground">{on ? 'Sees only the project. Needs Docker.' : 'Runs as you'}</span>
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          {docker.on
            ? 'Each command gets its own Linux container with only the project folder in it, and internet access. Files outside the project stay out of reach.'
            : 'Commands can reach everything you can.'}{' '}
          Either way, a new command waits for your approval.
        </p>
      </div>
      {docker.on && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm" role="status">
            {state === null && <span className="text-muted-foreground">Looking for Docker...</span>}
            {state === 'linux' && <span>Docker is ready.</span>}
            {state === 'windows' && (
              <span className="text-destructive">Docker is set to Windows containers. Switch to Linux containers in the Docker menu.</span>
            )}
            {state === 'stopped' && <span className="text-destructive">Docker is not running. Until you start it, commands do not run.</span>}
            {state === 'missing' && (
              <span className="text-destructive">
                Docker was not found, so commands do not run.{' '}
                <a href="https://docs.docker.com/get-started/get-docker/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  Install Docker
                </a>
                , then restart Gareel.
              </span>
            )}
            {state && state !== 'linux' && (
              <Button variant="outline" size="sm" onClick={check}>
                Check again
              </Button>
            )}
          </div>
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              onSave({ image })
            }}
          >
            <Label htmlFor="dockerImage">Image</Label>
            <div className="flex gap-2">
              <Input id="dockerImage" value={image} onChange={(event) => setImage(event.target.value)} spellCheck={false} />
              {image.trim() !== docker.image && <Button type="submit">Save</Button>}
            </div>
            <p className="text-xs text-muted-foreground">
              The programs a command can use. node:24 has Node, Python and Git. The first command downloads the image, about 400 MB for node:24.
            </p>
          </form>
        </>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </section>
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
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  return (
    <Screen open={open}>
      <ScreenHeader>
        <ScreenTitle>Settings</ScreenTitle>
      </ScreenHeader>
      <ScreenSections sections={sections} value={section} onChange={setSection}>
        {section === 'appearance' && (
          <section className="grid gap-5">
            <div className="space-y-2">
              <p className="text-sm font-medium">Mode</p>
              <div className="grid grid-cols-3 gap-2">
                {modes.map(({ value, label, icon: Icon }) => (
                  <Button
                    key={value}
                    variant="outline"
                    aria-pressed={appearance.mode === value}
                    onClick={() => onChange({ mode: value })}
                    className={cn(appearance.mode === value && chosen)}
                  >
                    <Icon />
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Accent</p>
              <div className="flex gap-2">
                {accents.map(({ value, label, swatch }) => (
                  <Button
                    key={value}
                    variant="outline"
                    aria-pressed={appearance.accent === value}
                    onClick={() => onChange({ accent: value })}
                    className={cn('flex-1 justify-start', appearance.accent === value && chosen)}
                  >
                    <span className={cn('size-4 rounded-sm', swatch)} />
                    {label}
                    {appearance.accent === value && <CheckIcon className="ml-auto" />}
                  </Button>
                ))}
              </div>
            </div>
          </section>
        )}
        {section === 'responses' && (
          <section className="grid gap-6">
            {styleModes.map(({ mode, label }) => {
              const current = settings?.style[mode] ?? 'normal'
              return (
                <div key={mode} className="grid gap-2">
                  <p className="text-sm font-medium">Response style in {label}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {styles.map(({ value, label }) => (
                      <Button
                        key={value}
                        variant="outline"
                        aria-pressed={current === value}
                        onClick={() => void saveSetting({ style: { mode, style: value } })}
                        className={cn(current === value && chosen)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {settings?.styleText[current] || 'No extra instructions: the model answers as it does by default.'}
                  </p>
                </div>
              )
            })}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </section>
        )}
        {section === 'commands' && settings && <Commands docker={settings.docker} onSave={(docker) => void saveSetting({ docker })} error={error} />}
        {section === 'notifications' && (
          <section className="grid gap-2">
            <p className="text-sm font-medium">When a chat is done or needs you</p>
            <div className="grid grid-cols-2 gap-2">
              {[true, false].map((value) => (
                <Button
                  key={String(value)}
                  variant="outline"
                  aria-pressed={settings?.notifications === value}
                  onClick={() => void saveSetting({ notifications: value })}
                  className={cn(settings?.notifications === value && chosen)}
                >
                  {value ? 'On' : 'Off'}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">Shows a notification while Gareel is not in front, with the chat's title but not the reply.</p>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </section>
        )}
        {section === 'search' && (
          <section className="grid gap-3">
            <div className="grid grid-cols-2 gap-2">
              {searchServices.map(({ value, label }) => (
                <Button
                  key={value}
                  variant="outline"
                  aria-pressed={service === value}
                  onClick={() => (setSearchKey(''), void saveSetting({ searchProvider: value }))}
                  className={cn('h-auto flex-col items-start gap-0.5 py-2', service === value && chosen)}
                >
                  <span>{label}</span>
                  <span className="text-xs font-normal text-muted-foreground">{hasKey[value] ? 'Key saved' : 'Free, no key needed'}</span>
                </Button>
              ))}
            </div>
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void saveSetting({ searchKey })
              }}
            >
              <Label htmlFor="searchKey">{label} key (optional)</Label>
              <div className="flex gap-2">
                <Input
                  id="searchKey"
                  type="password"
                  value={searchKey}
                  onChange={(event) => setSearchKey(event.target.value)}
                  placeholder={hasSearchKey ? 'Saved. Type a new key to replace it.' : 'Leave empty to search for free'}
                />
                {searchKey ? (
                  <Button type="submit">Save</Button>
                ) : (
                  hasSearchKey && (
                    <Button type="button" variant="outline" onClick={() => saveSetting({ removeSearchKey: true })}>
                      Remove
                    </Button>
                  )
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {hasSearchKey ? (
                  `Searches go to ${label}, with your key.`
                ) : (
                  <>
                    Searches go to {label}, for free up to a limit. For more searches,{' '}
                    <a href={keyPage} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                      get a free key from {label}
                    </a>
                    .
                  </>
                )}
              </p>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </form>
          </section>
        )}
        {section === 'updates' && update && (
          <section className="grid justify-items-start gap-2">
            <p className="text-sm font-medium">Gareel {update.current}</p>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {updateText(update)}
            </p>
            {update.state === 'ready' ? (
              <Button onClick={() => void call('/update/restart', {})}>Restart to update</Button>
            ) : (
              update.state !== 'off' && (
                <Button variant="outline" disabled={update.state !== 'latest' && update.state !== 'failed'} onClick={() => void call('/update/check', {})}>
                  Check now
                </Button>
              )
            )}
          </section>
        )}
      </ScreenSections>
    </Screen>
  )
}
