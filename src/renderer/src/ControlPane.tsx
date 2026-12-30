import { lazy, Suspense } from 'react'
import { FileTextIcon, GitCompareIcon, GlobeIcon, SquareTerminalIcon, XIcon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { call } from './api'
import { BrowserPane, type BrowserState } from './BrowserPane'
import { ChangesTab } from './ChangesTab'

// The terminal and the editor are large, so they load when they are first shown.
const ConsoleTab = lazy(() => import('./ConsoleTab').then((module) => ({ default: module.ConsoleTab })))
const FileTab = lazy(() => import('./FileTab').then((module) => ({ default: module.FileTab })))

// The control pane beside the chat: the browser the agent uses, the user's console, the chat's changes, and a file from the project.
// Whether it is open is the browser's state in the main process, so the agent opening a page opens it too.

export type PaneTab = 'browser' | 'console' | 'changes' | 'file'

const START = [
  { tab: 'browser', Icon: GlobeIcon, name: 'Browser', note: 'Web pages, for you and the agent' },
  { tab: 'console', Icon: SquareTerminalIcon, name: 'Console', note: 'Your terminal, in this folder' }
] as const

export function ControlPane({
  state,
  onState,
  tab,
  onTab,
  chatId,
  folder,
  file,
  onOpenFile,
  onUndo
}: {
  state: BrowserState
  onState: (state: BrowserState) => void
  // Null until something is opened: the pane then shows what it can open.
  tab: PaneTab | null
  onTab: (tab: PaneTab | null) => void
  chatId: string
  folder: string | null
  file: string | null
  onOpenFile: (path: string) => void
  onUndo: (toolCallIds: string[]) => Promise<void>
}) {
  // The File tab belongs to a project; without one it would have nothing to open.
  const hasPage = state.url !== '' && state.url !== 'about:blank'
  const shown = tab === null || (tab === 'file' && !folder) ? (hasPage ? 'browser' : null) : tab
  return (
    <div className="@container absolute inset-0 z-10 flex flex-col bg-background md:static md:z-auto md:h-full">
      <div className="flex shrink-0 items-center gap-1 border-b px-1.5 py-1">
        <Tabs value={shown ?? ''} onValueChange={(next) => onTab(next as PaneTab)} className="min-w-0 flex-1">
          <TabsList className="h-8 max-w-full">
            {/* In a narrow pane these show only their icons, so the file name keeps room. */}
            <Tip label="The browser you and the agent use">
              <span className="inline-flex h-full items-center">
                <TabsTrigger value="browser" className="flex-none text-xs" aria-label="Browser">
                  <GlobeIcon />
                  <span className="hidden @sm:inline">Browser</span>
                </TabsTrigger>
              </span>
            </Tip>
            <Tip label="Your terminal in the project folder">
              <span className="inline-flex h-full items-center">
                <TabsTrigger value="console" className="flex-none text-xs" aria-label="Console">
                  <SquareTerminalIcon />
                  <span className="hidden @sm:inline">Console</span>
                </TabsTrigger>
              </span>
            </Tip>
            <Tip label="Files that changed">
              <span className="inline-flex h-full items-center">
                <TabsTrigger value="changes" className="flex-none text-xs" aria-label="Changes">
                  <GitCompareIcon />
                  <span className="hidden @sm:inline">Changes</span>
                </TabsTrigger>
              </span>
            </Tip>
            {folder && (
              <TabsTrigger value="file" className="min-w-0 flex-initial text-xs">
                <FileTextIcon />
                <span className="min-w-0 max-w-40 truncate">{file ? file.split('/').pop() : 'File'}</span>
              </TabsTrigger>
            )}
          </TabsList>
        </Tabs>
        <Tip label="Close the control pane">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close the control pane"
            className="ml-auto shrink-0"
            onClick={() => void call<BrowserState>('/browser/place', { open: false }).then(onState)}
          >
            <XIcon />
          </Button>
        </Tip>
      </div>
      {shown === null && (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto p-4">
          {START.map(({ tab, Icon, name, note }) => (
            <Tip key={tab} label={note} delay={500}>
              <Button variant="outline" className="h-11 w-72 max-w-full shrink-0 justify-start gap-3 px-4" onClick={() => onTab(tab)}>
                <Icon className="size-5" />
                {name}
              </Button>
            </Tip>
          ))}
        </div>
      )}
      <Suspense>
        {shown === 'console' && <ConsoleTab folder={folder} onEnd={() => onTab(null)} />}
        {shown === 'browser' && <BrowserPane state={state} onState={onState} />}
        {shown === 'changes' && <ChangesTab chatId={chatId} folder={folder} onUndo={onUndo} onOpen={onOpenFile} />}
        {shown === 'file' && folder && <FileTab folder={folder} path={file} />}
      </Suspense>
    </div>
  )
}
