import { FileTextIcon, GitCompareIcon, GlobeIcon, XIcon } from 'lucide-react'
import { Tip } from '@/components/tip'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { call } from './api'
import { BrowserPane, type BrowserState } from './BrowserPane'
import { ChangesTab } from './ChangesTab'
import { FileTab } from './FileTab'

// The control pane beside the chat: the browser the agent uses, the chat's changes, and a file from the project.
// Whether it is open is the browser's state in the main process, so the agent opening a page opens it too.

export type PaneTab = 'browser' | 'changes' | 'file'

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
  tab: PaneTab
  onTab: (tab: PaneTab) => void
  chatId: string
  folder: string | null
  file: string | null
  onOpenFile: (path: string) => void
  onUndo: (toolCallId: string) => Promise<void>
}) {
  // The File tab belongs to a project; without one it would have nothing to open.
  const shown = tab === 'file' && !folder ? 'browser' : tab
  return (
    <div className="@container absolute inset-0 z-10 flex flex-col bg-background md:static md:z-auto md:h-full">
      <div className="flex shrink-0 items-center gap-1 border-b px-1.5 py-1">
        <Tabs value={shown} onValueChange={(next) => onTab(next as PaneTab)} className="min-w-0 flex-1">
          <TabsList className="h-8 max-w-full">
            {/* In a narrow pane Browser and Changes show only their icons, so the file name keeps room. */}
            <Tip label="The browser you and the agent use">
              <TabsTrigger value="browser" className="flex-none text-xs" aria-label="Browser">
                <GlobeIcon />
                <span className="hidden @sm:inline">Browser</span>
              </TabsTrigger>
            </Tip>
            <Tip label="Files that changed">
              <TabsTrigger value="changes" className="flex-none text-xs" aria-label="Changes">
                <GitCompareIcon />
                <span className="hidden @sm:inline">Changes</span>
              </TabsTrigger>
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
      {shown === 'browser' && <BrowserPane state={state} onState={onState} />}
      {shown === 'changes' && <ChangesTab chatId={chatId} folder={folder} onUndo={onUndo} onOpen={onOpenFile} />}
      {shown === 'file' && folder && <FileTab folder={folder} path={file} />}
    </div>
  )
}
