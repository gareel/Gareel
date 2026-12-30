import type { UIMessage } from 'ai'
import { Tip } from '@/components/tip'
import {
  BookOpenIcon,
  BoxIcon,
  BrainIcon,
  CableIcon,
  ChevronRightIcon,
  CodeIcon,
  CopyIcon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  MessageSquareIcon,
  PanelRightIcon,
  PencilIcon,
  PlusIcon,
  MegaphoneIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  Trash2Icon
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger
} from '@/components/ui/sidebar'
import { activeProvider, call, isReady, startAccent, type Appearance, type ChatSummary, type Settings, type Update } from './api'
import { MemoryScreen, SkillsScreen } from './KnowledgeScreens'
import { ConnectorsScreen } from './ConnectorsScreen'
import { Chat } from './Chat'
import { ChatSearch } from './ChatSearch'
import { useBrowserState, type BrowserState } from './BrowserPane'
import { ControlPane, type PaneTab } from './ControlPane'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { useDefaultLayout } from 'react-resizable-panels'
import { useIsMobile } from '@/hooks/use-mobile'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Feedback } from './Feedback'
import { ModelsScreen } from './ModelsScreen'
import { SettingsScreen } from './SettingsScreen'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ProjectPanel } from './ProjectPanel'
import { folderName } from './text'

type OpenChat = {
  id: string
  folder: string | null
  // For a chat in its own copy of a project: that project, and the copy's branch.
  project?: string | null
  branch?: string
  allowEdits?: boolean
  alone?: boolean
  plan?: boolean
  undone?: string[]
  noCopy?: string[]
  running?: boolean
  error?: string
  messages: UIMessage[]
}

// A new chat has no folder: in Code it is chosen in the project menu above the question.
const emptyChat = (): OpenChat => ({
  id: crypto.randomUUID(),
  folder: null,
  messages: []
})

// Time since the chat's last activity, short: now, 5m, 3h, 2d, 30d, 1y.
function age(updatedAt: number, now: number): string {
  const minutes = Math.floor((now - updatedAt) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`
  if (minutes < 60 * 24 * 365) return `${Math.floor(minutes / (60 * 24))}d`
  return `${Math.floor(minutes / (60 * 24 * 365))}y`
}

// Chats without a folder first, then one group per folder, the most recently used first.
// The list from the server is already newest first, so each group keeps that order.
function groupByFolder(chats: ChatSummary[]): { folder: string | null; chats: ChatSummary[] }[] {
  const groups = new Map<string | null, ChatSummary[]>([[null, []]])
  for (const item of chats) groups.set(item.project, [...(groups.get(item.project) ?? []), item])
  return [...groups].map(([folder, chats]) => ({ folder, chats })).filter((group) => group.folder !== null || group.chats.length > 0)
}

type ScreenId = 'models' | 'connectors' | 'skills' | 'memory' | 'settings'

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  // A screen from the sidebar's footer shows in place of the chat; the chat stays loaded behind it.
  const [screen, showScreen] = useState<ScreenId | null>(null)
  // While a screen shows, the sidebar collapses to its icons; back at the chat it opens again, unless it was closed before.
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const openBeforeScreen = useRef(true)
  function setScreen(next: ScreenId | null) {
    if (next !== null && screen === null) {
      openBeforeScreen.current = sidebarOpen
      setSidebarOpen(false)
    }
    if (next === null && screen !== null) setSidebarOpen(openBeforeScreen.current)
    showScreen(next)
  }
  const [browser, setBrowser] = useBrowserState()
  // On a wide window the browser sits beside the chat, and the line between them can be dragged; the width is remembered.
  // On a phone-sized window it covers the chat instead.
  const isMobile = useIsMobile()
  const besideChat = browser?.open === true && !isMobile
  const layout = useDefaultLayout({ id: 'chat-browser', panelIds: besideChat ? ['chat', 'browser'] : ['chat'], storage: localStorage })
  const [appearance, setAppearance] = useState<Appearance>({ mode: 'system', accent: startAccent })

  // The main process applies the mode; the accent is a page attribute the theme CSS reads.
  useEffect(() => {
    document.documentElement.dataset.accent = appearance.accent
  }, [appearance.accent])

  async function changeAppearance(change: Partial<Appearance>) {
    setAppearance({ ...appearance, ...change })
    setAppearance(await call<Appearance>('/appearance', change))
  }
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [chatsLoaded, setChatsLoaded] = useState(false)
  const [chat, setChat] = useState(emptyChat)
  const [update, setUpdate] = useState<Update | null>(null)

  useEffect(() => {
    call<Appearance>('/appearance').then(setAppearance)
    call<Settings>('/settings').then((loaded) => {
      setSettings(loaded)
      if (!isReady(loaded)) setScreen('models')
    })
  }, [])

  // Chats work on while another one is open: the list follows what they do.
  useEffect(() => {
    let live = true
    let shown = -1
    const poll = async () => {
      try {
        const { version, update } = await call<{ version: number; update: Update }>('/chats-version')
        if (live) setUpdate((known) => (known?.state === update.state && known.next === update.next ? known : update))
        if (version === shown) return
        const list = await call<ChatSummary[]>('/chats')
        if (!live) return
        shown = version
        setChats(list)
        setChatsLoaded(true)
      } catch {
        // The next poll tries again.
      }
    }
    void poll()
    const timer = setInterval(poll, 1000)
    return () => ((live = false), clearInterval(timer))
  }, [])

  // The first model is connected: on to the chat.
  function saveModels(next: Settings) {
    if (settings && !isReady(settings) && isReady(next)) setScreen(null)
    setSettings(next)
  }

  // Switching model from the input saves it as the provider's model, like Settings does.
  async function changeModel(id: string, model: string) {
    await call('/providers', { id, model })
    setSettings(await call<Settings>('/settings', { active: id }))
  }

  // Shift+click selects from the open chat to the clicked one, Ctrl+click adds or removes one.
  // A plain click opens a chat and clears the selection. Right-click acts on the selection
  // when the clicked chat is in it, otherwise on that chat alone.
  const [selected, setSelected] = useState<string[]>([])
  // The ages in the list count up once a minute.
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  // The sidebar lists the kind of chat the switch under the input shows: plain chats, or work in folders.
  const [mode, setMode] = useState<'chat' | 'work'>(localStorage.getItem('lastFolder') ? 'work' : 'chat') // Opens in Code when the last chat worked in a folder.
  const [workFolder, setWorkFolder] = useState<string | null>(chat.folder)
  const [workProject, setWorkProject] = useState<string | null>(chat.folder)
  const changeFolder = useCallback((folder: string | null, project: string | null) => {
    setWorkFolder(folder)
    setWorkProject(project)
  }, [])
  // Set by the open chat: adds a file to its input box, for "Add to chat" in the project panel.
  const attachRef = useRef<((file: File) => void) | null>(null)
  // Set by the open chat: undoes some of its changes, for Undo in the Changes tab.
  const undoRef = useRef<((toolCallIds: string[]) => Promise<void>) | null>(null)
  // The control pane's tab, and the project file its File tab shows.
  const [paneTab, setPaneTab] = useState<PaneTab | null>(null)
  const [openFile, setOpenFile] = useState<string | null>(null)
  useEffect(() => setOpenFile(null), [workFolder])
  // When the agent works in the browser, the pane shows it.
  useEffect(() => {
    if (browser?.agent) setPaneTab('browser')
  }, [browser?.agent])
  function showFile(path: string) {
    setOpenFile(path)
    setPaneTab('file')
    if (!browser?.open) void call<BrowserState>('/browser/place', { open: true }).then(setBrowser)
  }
  // Switching starts a new chat of that kind; in Code its project is chosen above the question.
  function switchMode(next: 'chat' | 'work') {
    setSelected([])
    setScreen(null)
    setChat(emptyChat())
    setMode(next)
  }
  // Opening a chat sets the switch to its kind: a chat with a folder is Work.
  // Goes up when the open chat is emptied, so it starts afresh.
  const [cleared, setCleared] = useState(0)
  async function clearChat() {
    setChats(await call<ChatSummary[]>(`/chats/${chat.id}/clear`, {}))
    openChat(await call<OpenChat>(`/chats/${chat.id}`))
    setCleared((n) => n + 1)
  }
  function openChat(next: OpenChat) {
    setChat(next)
    setMode(next.folder ? 'work' : 'chat')
  }
  // Project folders the user added, so one shows in the sidebar before it has a chat. Remembered across restarts.
  const [projects, setProjects] = useState<string[]>(() => JSON.parse(localStorage.getItem('projects') ?? '[]'))
  useEffect(() => localStorage.setItem('projects', JSON.stringify(projects)), [projects])
  // The open chat's folder is always a project, however it was chosen: the + here, the folder button under the message box, or the last folder used.
  useEffect(() => {
    if (workProject) setProjects((known) => (known.includes(workProject) ? known : [workProject, ...known]))
  }, [workProject])
  // For the project menu in a new Code chat: folders with the latest chats first, then added ones without chats.
  const recentProjects = [
    ...new Set([
      ...[...chats]
        .filter((item) => item.project)
        .sort((x, y) => y.updatedAt - x.updatedAt)
        .map((item) => item.project!),
      ...projects
    ])
  ]
  const withChats = groupByFolder(chats)
  const empty = projects.filter((folder) => !withChats.some((group) => group.folder === folder)).map((folder) => ({ folder, chats: [] }))
  // Added projects without chats first: the newest addition is at the top.
  const groups = [...empty, ...withChats].filter((group) => (mode === 'work' ? group.folder !== null : group.folder === null))
  // Folders the user folded away, remembered across restarts.
  const [folded, setFolded] = useState<string[]>(() => JSON.parse(localStorage.getItem('foldedFolders') ?? '[]'))
  useEffect(() => localStorage.setItem('foldedFolders', JSON.stringify(folded)), [folded])

  async function clickChat(event: React.MouseEvent, id: string) {
    if (event.shiftKey) {
      // In the order the list shows them, skipping folded groups, so the range is what the user sees.
      const ids = groups.filter((group) => !folded.includes(group.folder ?? '')).flatMap((group) => group.chats.map((item) => item.id))
      const from = ids.indexOf(chat.id)
      const to = ids.indexOf(id)
      setSelected(from === -1 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1))
      return
    }
    if (event.ctrlKey || event.metaKey) {
      const start = selected.length > 0 ? selected : chats.some((item) => item.id === chat.id) ? [chat.id] : []
      setSelected(start.includes(id) ? start.filter((other) => other !== id) : [...start, id])
      return
    }
    setSelected([])
    setScreen(null)
    openChat(await call<OpenChat>(`/chats/${id}`))
  }

  // From a notification or the search. A chat that is open already stays as it is, with what was typed in it.
  async function goToChat(id: string) {
    setSelected([])
    setScreen(null)
    if (id === chat.id) return
    const next = await call<OpenChat>(`/chats/${id}`).catch(() => null) // Deleted since.
    if (next) openChat(next)
  }
  // A click on a notification opens its chat.
  useEffect(() => {
    const open = (event: Event) => void goToChat((event as CustomEvent<string>).detail)
    window.addEventListener('open-chat', open)
    return () => window.removeEventListener('open-chat', open)
  })

  useEffect(() => {
    // Escape clears the selection, unless it is closing a menu or dialog.
    const clear = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[role=menu], [role=dialog]')) setSelected([])
    }
    window.addEventListener('keydown', clear)
    return () => window.removeEventListener('keydown', clear)
  }, [])

  // The sidebar's footer: each item opens its own screen.
  type ScreenItem = { id: ScreenId; label: string; Icon: React.ComponentType }
  const agentItems: ScreenItem[] = [
    { id: 'models', label: 'Models', Icon: BoxIcon },
    { id: 'connectors', label: 'Connectors', Icon: CableIcon },
    { id: 'skills', label: 'Skills', Icon: BookOpenIcon },
    { id: 'memory', label: 'Memory', Icon: BrainIcon }
  ]
  // Ctrl+K searches the chats, Ctrl+1 to Ctrl+4 open the screens above. Not in the Console, where the shell uses them,
  // and not over an open dialog. With Alt it is AltGr, which types a character.
  const [searching, setSearching] = useState(false)
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      if ((event.target as Element).closest?.('.xterm') || document.querySelector('[role=menu], [role=dialog], [role=alertdialog]')) return
      // By place on the keyboard: on some, the digits need Shift.
      const item = agentItems[Number(event.code.match(/^Digit(\d)$/)?.[1]) - 1]
      if (event.key.toLowerCase() === 'k') setSearching(true)
      else if (item) setScreen(item.id)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })

  // Renaming happens in the list. It starts when the right-click menu has closed, which would take the focus back.
  const [renaming, setRenaming] = useState<string | null>(null)
  const renameNext = useRef(false)
  async function rename(item: ChatSummary, title: string) {
    setRenaming(null)
    if (title.trim() && title.trim() !== item.title) setChats(await call<ChatSummary[]>('/chats/rename', { id: item.id, title }))
  }
  const renameRow = (item: ChatSummary) => (
    <SidebarMenuItem key={item.id}>
      <Input
        autoFocus
        aria-label="Chat name"
        defaultValue={item.title}
        maxLength={100}
        className="h-8 px-2"
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => void rename(item, event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.currentTarget.value = item.title
          if (event.key === 'Escape' || event.key === 'Enter') event.currentTarget.blur()
        }}
      />
    </SidebarMenuItem>
  )

  const targets = (id: string): string[] => (selected.includes(id) ? selected : [id])

  // A chat with its own copy of a project takes the copy with it, so that asks first and says what would be lost.
  const copiesOf = (ids: string[]): string[] => {
    const left = chats.filter((item) => !ids.includes(item.id)).map((item) => item.folder)
    return [...new Set(chats.filter((item) => ids.includes(item.id) && item.branch && !left.includes(item.folder)).map((item) => item.folder!))]
  }
  async function lossOf(ids: string[]): Promise<string> {
    const copies = copiesOf(ids)
    if (!copies.length) return ''
    const losses = await call<({ files: number; commits: number } | null)[]>('/worktrees/loss', { folders: copies })
    const count = (of: 'files' | 'commits') => losses.reduce((sum, loss) => sum + (loss?.[of] ?? 0), 0)
    const [files, commits] = [count('files'), count('commits')]
    const lost = [
      files && `${files} ${files === 1 ? 'file' : 'files'} not committed`,
      commits && `${commits} ${commits === 1 ? 'commit' : 'commits'} on no branch`
    ].filter(Boolean)
    const what = copies.length === 1 ? 'Its own copy of the project is' : 'Their own copies of the project are'
    return `${what} deleted for good${lost.length ? `, with ${lost.join(' and ')}` : ''}. ${losses.includes(null) ? 'Git could not check for work that is not committed. ' : ''}Commits on a branch stay in the project.`
  }
  const [deleting, setDeleting] = useState<{ ids: string[]; loss: string } | null>(null)
  async function askDeleteChats(ids: string[]) {
    const loss = await lossOf(ids)
    if (loss) setDeleting({ ids, loss })
    else await deleteChats(ids)
  }

  async function deleteChats(ids: string[]) {
    setChats(await call<ChatSummary[]>('/chats/delete', { ids }))
    setSelected([])
    if (ids.includes(chat.id)) setChat(emptyChat())
  }

  // Removing a project takes it off the sidebar and moves its chats to the Recycle Bin; the folder on disk stays.
  // One with chats asks first.
  const [removing, setRemoving] = useState<{ folder: string; chats: string[]; loss: string } | null>(null)
  async function removeProject(folder: string) {
    const ids = chats.filter((item) => item.project === folder).map((item) => item.id)
    const left = ids.length ? await call<ChatSummary[]>('/chats/delete', { ids }) : chats
    setChats(left)
    setProjects((known) => known.filter((other) => other !== folder))
    setFolded((list) => list.filter((other) => other !== folder))
    setSelected([])
    if ((chat.project ?? chat.folder) === folder || workProject === folder) setChat(emptyChat())
  }
  async function askRemoveProject(folder: string) {
    const ids = chats.filter((item) => item.project === folder).map((item) => item.id)
    if (ids.length) setRemoving({ folder, chats: ids, loss: await lossOf(ids) })
    else void removeProject(folder)
  }

  const chatRow = (item: ChatSummary) =>
    item.id === renaming ? (
      renameRow(item)
    ) : (
      <SidebarMenuItem key={item.id}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <SidebarMenuButton
              isActive={selected.length > 0 ? selected.includes(item.id) : screen === null && item.id === chat.id}
              onClick={(event) => clickChat(event, item.id)}
              className="select-none"
            >
              <Tip label={item.title} side="right" delay={500}>
                <span className="truncate">{item.title}</span>
              </Tip>
              {item.branch && (
                <Tip label={`Works in its own copy, on ${item.branch}`} side="right">
                  <span role="img" aria-label="Own copy" className="shrink-0 text-muted-foreground [&_svg]:size-3">
                    <GitBranchIcon />
                  </span>
                </Tip>
              )}
              {item.running ? (
                <Tip label="Working" side="right">
                  <span className="ml-auto shrink-0 text-muted-foreground">
                    <Spinner className="size-3.5" aria-label="Working" />
                  </span>
                </Tip>
              ) : item.waiting ? (
                <Tip label="Needs your approval" side="right">
                  <span role="img" aria-label="Needs your approval" className="mr-0.5 ml-auto size-2 shrink-0 rounded-full bg-primary" />
                </Tip>
              ) : (
                <Tooltip delayDuration={300}>
                  <TooltipTrigger asChild>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{age(item.updatedAt, now)}</span>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {new Date(item.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </TooltipContent>
                </Tooltip>
              )}
            </SidebarMenuButton>
          </ContextMenuTrigger>
          <ContextMenuContent
            onCloseAutoFocus={(event) => {
              if (!renameNext.current) return
              renameNext.current = false
              event.preventDefault()
              setRenaming(item.id)
            }}
          >
            {targets(item.id).length === 1 && (
              <ContextMenuItem onSelect={() => (renameNext.current = true)}>
                <PencilIcon />
                Rename
              </ContextMenuItem>
            )}
            <ContextMenuItem onSelect={() => call('/chats/copy', { ids: targets(item.id) })}>
              <CopyIcon />
              {targets(item.id).length > 1 ? `Copy ${targets(item.id).length} chats as text` : 'Copy as text'}
            </ContextMenuItem>
            {targets(item.id).length === 1 && (
              <ContextMenuItem onSelect={() => call(`/chats/${item.id}/show`, {})}>
                <FolderOpenIcon />
                Show file
              </ContextMenuItem>
            )}
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={() => void askDeleteChats(targets(item.id))}>
              <Trash2Icon />
              {targets(item.id).length > 1 ? `Delete ${targets(item.id).length} chats` : 'Delete'}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </SidebarMenuItem>
    )

  const [feedback, setFeedback] = useState(false)
  const [feedbackAsked, setFeedbackAsked] = useState<{ chatId: string; note: string }>()

  const screenItem = ({ id, label, Icon }: ScreenItem, index: number) => (
    <SidebarMenuItem key={id}>
      <SidebarMenuButton tooltip={label} isActive={screen === id} onClick={() => setScreen(id)}>
        <Icon />
        {label}
        <span className="ml-auto text-xs text-muted-foreground">Ctrl+{index + 1}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )

  return (
    <SidebarProvider open={sidebarOpen} onOpenChange={setSidebarOpen}>
      <Sidebar collapsible="icon">
        <SidebarHeader className="[-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag]">
          {/* Chat: answers, no files. Code: the agent acts in a folder. Switching opens a new chat of that kind;
              Code asks for a folder the first time, and cancelling stays in Chat. */}
          <Tabs
            value={mode}
            activationMode="manual"
            onValueChange={(next) => switchMode(next as 'chat' | 'work')}
            className="group-data-[collapsible=icon]:hidden"
          >
            <TabsList className="w-full">
              <TabsTrigger value="chat" className="flex-1">
                <MessageSquareIcon />
                Chat
              </TabsTrigger>
              <TabsTrigger value="work" className="flex-1">
                <CodeIcon />
                Code
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <SidebarMenu>
            <SidebarMenuItem>
              {/* The main action: in the accent colour, like the send button. In Code the new chat picks its project above the question. */}
              <SidebarMenuButton
                tooltip="New chat"
                className="bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
                onClick={() => {
                  setSelected([])
                  setScreen(null)
                  setChat(emptyChat())
                }}
              >
                <SquarePenIcon />
                New chat
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        {/* Collapsed to icons, the sidebar has no room for the chats. */}
        <SidebarContent className="group-data-[collapsible=icon]:invisible">
          {mode === 'work' && (
            <SidebarGroup className="pb-0">
              <SidebarGroupLabel className="h-6">Projects</SidebarGroupLabel>
            </SidebarGroup>
          )}
          {(mode === 'work' ? groups.length === 0 : groups.every((group) => group.chats.length === 0)) && (
            <p className="px-4 py-2 text-xs text-muted-foreground">{mode === 'work' ? 'No projects yet' : 'No chats yet'}</p>
          )}
          {groups.map((group) =>
            group.folder === null ? (
              <SidebarGroup key="">
                <SidebarGroupLabel className="h-6">Chats</SidebarGroupLabel>
                <SidebarMenu>{group.chats.map(chatRow)}</SidebarMenu>
              </SidebarGroup>
            ) : (
              <Collapsible
                key={group.folder}
                open={!folded.includes(group.folder)}
                onOpenChange={(open) => setFolded((list) => (open ? list.filter((other) => other !== group.folder) : [...list, group.folder!]))}
                asChild
              >
                {/* Projects sit close together, like a file tree, instead of the spacing between separate groups. */}
                <SidebarGroup className="group/project py-0.5">
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <SidebarGroupLabel asChild className="h-6 gap-1.5 select-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                        <CollapsibleTrigger>
                          {/* Turns with the project's open state: the right-click menu sets its own data-state on the label. */}
                          <ChevronRightIcon className="transition-transform group-data-[state=open]/project:rotate-90" />
                          <FolderIcon />
                          {/* The hint sits on the name: on the trigger it would replace the open/closed state the chevron turns on. */}
                          <Tip label={group.folder} side="right" delay={500}>
                            <span className="truncate pr-5">{folderName(group.folder)}</span>
                          </Tip>
                        </CollapsibleTrigger>
                      </SidebarGroupLabel>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem variant="destructive" onSelect={() => void askRemoveProject(group.folder!)}>
                        <Trash2Icon />
                        Remove from Projects
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                  {/* A new chat that starts in this folder, with the approval choice made for it before. */}
                  <Tip label={`New chat in ${folderName(group.folder)}`} side="right">
                    <SidebarGroupAction
                      className="top-1"
                      aria-label={`New chat in ${folderName(group.folder)}`}
                      onClick={() => {
                        setSelected([])
                        setScreen(null)
                        setChat({ id: crypto.randomUUID(), folder: group.folder, messages: [] })
                      }}
                    >
                      <PlusIcon />
                    </SidebarGroupAction>
                  </Tip>
                  <CollapsibleContent>
                    <SidebarGroupContent>
                      {/* Indented under the folder, with a line down from its chevron, like a tree. */}
                      <SidebarMenu className="ml-4 w-auto border-l border-sidebar-foreground/20 pl-1.5">{group.chats.map(chatRow)}</SidebarMenu>
                    </SidebarGroupContent>
                  </CollapsibleContent>
                </SidebarGroup>
              </Collapsible>
            )
          )}
        </SidebarContent>
        <SidebarFooter>
          {/* Below the chats: finding one, what the agent works with, then the app's own settings. */}
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Search chats" onClick={() => setSearching(true)}>
                <SearchIcon />
                Search chats
                <span className="ml-auto text-xs text-muted-foreground">Ctrl+K</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <SidebarSeparator className="mx-0" />
          <SidebarMenu>{agentItems.map(screenItem)}</SidebarMenu>
          <SidebarSeparator className="mx-0" />
          <SidebarMenu>
            {update?.state === 'ready' && (
              <SidebarMenuItem>
                <SidebarMenuButton tooltip="Restart to update" className="text-primary hover:text-primary" onClick={() => void call('/update/restart', {})}>
                  <RefreshCwIcon />
                  Restart to update
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Feedback" onClick={() => setFeedback(true)}>
                <MegaphoneIcon />
                Feedback
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Settings" isActive={screen === 'settings'} onClick={() => setScreen('settings')}>
                <SettingsIcon />
                Settings
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <ChatSearch open={searching} onOpenChange={setSearching} onPick={(id) => void goToChat(id)} age={(updatedAt) => age(updatedAt, now)} />

      <Feedback about={settings?.about ?? ''} open={feedback} onOpenChange={setFeedback} asked={feedbackAsked} />

      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing && folderName(removing.folder)} from Projects?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {removing?.chats.length === 1 ? 'chat goes' : `${removing?.chats.length} chats go`} to the Recycle Bin. The folder and its files stay on your
              computer. {removing?.loss}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => removing && void removeProject(removing.folder)}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.ids.length === 1 ? 'this chat' : `${deleting?.ids.length} chats`}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.ids.length === 1 ? 'The chat goes' : 'The chats go'} to the Recycle Bin. {deleting?.loss}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && void deleteChats(deleting.ids)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SidebarInset className="h-svh min-w-0">
        {/* Doubles as the window's title bar: drag it to move the window. The right padding keeps clear of the window buttons.
            44px, not rem, to match the window buttons' height (titleBarOverlay in main), so both centre on one line. */}
        <header className="flex h-[44px] shrink-0 items-center gap-2 pl-3 pr-36 [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag]">
          <SidebarTrigger />
          {/* Panel toggles, like the sidebar's on the left: only in a chat, where the panel shows. Lit while open. */}
          {!screen && (
            <div className="ml-auto flex items-center gap-1 pr-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Control pane"
                    aria-pressed={browser?.open === true}
                    className="text-muted-foreground aria-pressed:bg-accent aria-pressed:text-primary"
                    onClick={() => void call<BrowserState>('/browser/place', { open: !browser?.open }).then(setBrowser)}
                  >
                    <PanelRightIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{browser?.open ? 'Close the control pane' : 'Control pane'}</TooltipContent>
              </Tooltip>
            </div>
          )}
        </header>
        {/* Hidden, not removed, while a screen shows: a reply that is still coming keeps going. */}
        <div className={screen ? 'hidden' : 'relative flex min-h-0 flex-1'}>
          {/* Always a panel group, so the chat keeps its place (and a reply its stream) when the browser opens or closes. */}
          {/* Code: the folder's files beside the chat, like an editor's file tree. */}
          {mode === 'work' && workFolder && (
            <ProjectPanel folder={workFolder} openFile={openFile} onOpenFile={showFile} onAddToChat={(file) => attachRef.current?.(file)} />
          )}
          <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
            <ResizablePanel id="chat" minSize="360px" className="flex min-w-0 flex-col">
              <Chat
                key={`${chat.id} ${cleared}`}
                id={chat.id}
                initialFolder={chat.folder}
                initialCopy={chat.branch && chat.project ? { project: chat.project, branch: chat.branch } : null}
                initialApproval={chat.alone ? 'alone' : chat.allowEdits ? 'allow' : 'ask'}
                initialPlan={chat.plan ?? false}
                initialUndone={chat.undone ?? []}
                noCopy={chat.noCopy ?? []}
                initialMessages={chat.messages}
                running={chat.running ?? false}
                initialError={chat.error}
                providers={settings?.providers ?? []}
                docker={settings?.docker.on ?? false}
                provider={activeProvider(settings)}
                onOpenSettings={() => setScreen('models')}
                onModelChange={changeModel}
                examples={chatsLoaded && chats.length === 0}
                onWork={() => setMode('work')}
                onSaved={setChats}
                mode={mode}
                projects={recentProjects}
                onFolderChange={changeFolder}
                attachRef={attachRef}
                undoRef={undoRef}
                onShowBrowser={() => setPaneTab('browser')}
                onClear={clearChat}
                onFeedback={(note) => {
                  if (note) setFeedbackAsked({ chatId: chat.id, note })
                  setFeedback(true)
                }}
                onOpenChat={async (id) => {
                  setSelected([])
                  openChat(await call<OpenChat>(`/chats/${id}`))
                }}
              />
            </ResizablePanel>
            {besideChat && (
              <>
                <ResizableHandle className="transition-colors hover:bg-ring data-[separator=active]:bg-ring" />
                <ResizablePanel id="browser" defaultSize="50%" minSize="320px">
                  <ControlPane
                    state={browser}
                    onState={setBrowser}
                    tab={paneTab}
                    onTab={setPaneTab}
                    chatId={chat.id}
                    folder={workFolder}
                    file={openFile}
                    onOpenFile={showFile}
                    onUndo={async (toolCallIds) => {
                      if (!undoRef.current) throw new Error('Open the chat to undo its changes.')
                      await undoRef.current(toolCallIds)
                    }}
                  />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
          {browser?.open && isMobile && (
            <ControlPane
              state={browser}
              onState={setBrowser}
              tab={paneTab}
              onTab={setPaneTab}
              chatId={chat.id}
              folder={workFolder}
              file={openFile}
              onOpenFile={showFile}
              onUndo={async (toolCallIds) => {
                if (!undoRef.current) throw new Error('Open the chat to undo its changes.')
                await undoRef.current(toolCallIds)
              }}
            />
          )}
        </div>
        <ModelsScreen open={screen === 'models'} settings={settings} onSaved={saveModels} />
        <ConnectorsScreen open={screen === 'connectors'} />
        <SkillsScreen open={screen === 'skills'} />
        <MemoryScreen open={screen === 'memory'} />
        <SettingsScreen
          open={screen === 'settings'}
          appearance={appearance}
          onChange={changeAppearance}
          settings={settings}
          onSaved={setSettings}
          update={update}
        />
      </SidebarInset>
    </SidebarProvider>
  )
}
