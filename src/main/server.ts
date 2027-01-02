import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { clipboard, dialog, shell } from 'electron'
import { allowCommand, removeRule, ruleFor, rulesFor } from './allowed'
import { loadAppearance, saveAppearance } from './appearance'
import { browserCommand, browserState, describeRef, placeBrowser } from './browser'
import { chatAsText, chatFile, findChats, listChats, loadChat, placeOf, renameChat, saveChat } from './chats'
import { listProcesses, processOutput, stopProcess, stopProcessesIn } from './commands'
import { addConnector, allowTool, changeConnector, checkConnector, listConnectors, signIn } from './connectors'
import { followConsole, sizeConsole, stopConsoleIn, writeConsole } from './console'
import { dockerState } from './docker'
import { errorOf } from './error'
import { gitCommit, gitFile, gitPush, gitState } from './git'
import { installSkill, previewSkill } from './github-skills'
import { allSkills, deleteSkill, MEMORY_LIMIT, readMemory, readSkill, saveMemory, saveSkill, userSkills } from './knowledge'
import { listModels, thinkingLevels } from './models'
import { signInToChatGPT, signOutOfChatGPT } from './chatgpt'
import { signInToOpenRouter } from './openrouter'
import { cancelSignIn } from './sign-in'
import { cancelDownload, downloadModel, ollamaDownloads } from './ollama'
import { copyFiles, fileInfo, openMade, saveMade, trashFiles } from './files'
import { previewCells } from './preview'
import { copyPinned, removePinned } from './pinned'
import {
  createEntry,
  fileForChat,
  folderVersion,
  listFolder,
  pasteEntry,
  projectFiles,
  projectState,
  readForPane,
  saveFromPane,
  trashEntry,
  writeProjectFile
} from './project'
import { clearChat, compactChat, startReply, writeFeedback } from './reply'
import { chatsVersion, dropRun, endOfRun, followRun, isRunning, runMessages, steerRun, stopRun } from './runs'
import { deleteProvider, loadSettings, publicSettings, saveProvider, saveSettings } from './settings'
import { chatChanges, noCopy, undo, undoDir } from './undo'
import { recommendModels } from './suggest-models'
import { checkForUpdate, restartToUpdate, updateState } from './update'
import { addWorktree, canCopy, mergeState, mergeWorktree, removeWorktree, worktreeLoss, worktreeOf } from './worktrees'

// The local API of the window. A route gets the JSON that was sent and the id in the address, and gives what goes back.
// Without a result the window gets an empty object. STREAMED: the route has written its answer itself.
type Route = (input: any, id: string, res: ServerResponse) => unknown
const STREAMED = Symbol('streamed')

const text = (value: unknown): string => String(value ?? '')
const inDocker = (): boolean => loadSettings().docker.on
const chatList = () => listChats().map((chat) => ({ ...chat, running: isRunning(chat.id) }))

// A copy of a project goes with the last chat that works in it, together with what runs there.
async function removeCopies(folders: (string | null)[], chatIds: string[]): Promise<void> {
  const used = new Set(listChats().map((chat) => chat.folder))
  const copies = [...new Set(folders)].flatMap((folder) => (folder && worktreeOf(folder) && !used.has(folder) ? [folder] : []))
  for (const folder of copies) {
    stopProcessesIn(folder)
    stopConsoleIn(folder)
  }
  if (copies.length) await Promise.all(chatIds.map(endOfRun))
  for (const folder of copies) await removeWorktree(folder)
}

const routes: Record<string, Route> = {
  'GET /settings': publicSettings,
  'POST /settings': (input) => (saveSettings(input), publicSettings()),
  'GET /appearance': loadAppearance,
  'POST /appearance': saveAppearance,
  'POST /copy': (input) => clipboard.writeText(text(input.text)),
  'POST /pick-folder': async () => ({ folder: (await dialog.showOpenDialog({ properties: ['openDirectory'] })).filePaths[0] ?? null }),
  'GET /docker': async () => ({ state: await dockerState() }),
  'POST /feedback': async (input) => ({ text: await writeFeedback(text(input.chatId), text(input.note)) }),

  'POST /update/check': () => void checkForUpdate(),
  'POST /update/restart': () => restartToUpdate(),

  // Models
  'POST /providers': (input) => (saveProvider(input), publicSettings()),
  'POST /providers/delete': async (input) => {
    await signOutOfChatGPT(text(input.id))
    deleteProvider(text(input.id))
    return publicSettings()
  },
  'POST /chatgpt/sign-in': async (input) => (await signInToChatGPT(input.id), publicSettings()),
  'POST /openrouter/sign-in': async () => (await signInToOpenRouter(), publicSettings()),
  'POST /sign-in/cancel': cancelSignIn,
  'POST /models': listModels,
  'POST /thinking': (input) => thinkingLevels(text(input.id)),
  'GET /ollama/recommended': recommendModels,
  'GET /ollama/downloads': ollamaDownloads,
  'POST /ollama/download': async (input) => {
    await downloadModel(text(input.model), (model) => {
      // A shortlist the user made gets the new model too. The automatic one has it by itself.
      const provider = loadSettings().providers.find((item) => item.type === 'ollama')
      if (provider?.shortlist && !provider.shortlist.includes(model)) saveProvider({ id: provider.id, shortlist: [...provider.shortlist, model] })
    })
    return ollamaDownloads()
  },
  'POST /ollama/cancel': (input) => (cancelDownload(text(input.model)), ollamaDownloads()),

  // Skills and memory are plain files.
  'GET /memory': async () => ({ text: await readMemory(), limit: MEMORY_LIMIT }),
  'POST /memory': (input) => saveMemory(text(input.text)),
  'GET /skills': userSkills,
  'POST /skills': async (input) => (await saveSkill(input.folder, text(input.text)), userSkills()),
  'POST /skills/all': (input) => allSkills(input.folder || null),
  'POST /skills/preview': (input) => previewSkill(text(input.source)),
  'POST /skills/install': async (input) => (await installSkill(text(input.id)), userSkills()),
  'POST /skills/delete': async (input) => (await deleteSkill(text(input.folder)), userSkills()),
  'GET /skills/:id': async (_, id) => ({ text: await readSkill(id) }),

  'GET /connectors': listConnectors,
  'POST /connectors': addConnector,
  'POST /connectors/allow': (input) => allowTool(text(input.name)),
  'POST /connectors/change': changeConnector,
  'POST /connectors/check': (input) => checkConnector(text(input.id)),
  'POST /connectors/sign-in': (input) => signIn(text(input.id)),

  // The files of the folder a Code chat works in.
  'POST /project/list': (input) => listFolder(text(input.folder), text(input.path)),
  'POST /project/files': (input) => projectFiles(text(input.folder)),
  'POST /project/version': (input) => ({ version: folderVersion(text(input.folder)) }),
  'POST /project/state': (input) => projectState(text(input.folder)),
  'POST /project/read': (input) => readForPane(text(input.folder), text(input.path)),
  'POST /project/save': (input) => saveFromPane(text(input.folder), text(input.path), text(input.text)),
  'POST /project/write': (input) => writeProjectFile(text(input.folder), text(input.path), text(input.text)),
  'POST /project/create': (input) => createEntry(text(input.folder), text(input.path), input.dir === true),
  'POST /project/paste': (input) => pasteEntry(text(input.folder), text(input.from), text(input.into), input.cut === true),
  'POST /project/delete': (input) => trashEntry(text(input.folder), text(input.path)),
  'POST /project/for-chat': (input) => fileForChat(text(input.folder), text(input.path)),
  'POST /git/state': async (input) => {
    const state = await gitState(text(input.folder))
    return state && { ...state, merge: await mergeState(text(input.folder)) }
  },
  'POST /git/file': (input) => gitFile(text(input.folder), text(input.path)),
  'POST /git/commit': (input) => gitCommit(text(input.folder), (input.paths ?? []).map(String), text(input.message)),
  'POST /git/push': (input) => gitPush(text(input.folder)),
  'POST /git/merge': (input) => mergeWorktree(text(input.folder)),

  // A chat's own copy of a project.
  'POST /worktrees': (input) => addWorktree(text(input.folder), text(input.text)),
  'POST /worktrees/can': async (input) => ({ can: await canCopy(text(input.folder)) }),
  'POST /worktrees/loss': (input) => Promise.all(input.folders.map((folder: unknown) => worktreeLoss(text(folder)))),

  // Commands the user always allows in a project, in the place where commands run now.
  'POST /commands/rule': (input) => ruleFor(text(input.command)),
  'POST /commands/rules': (input) => rulesFor(text(input.folder), inDocker()),
  'POST /commands/allow': (input) => allowCommand(text(input.folder), text(input.command), inDocker()),
  'POST /commands/remove': (input) => removeRule(text(input.folder), { command: text(input.command), wide: input.wide === true }, inDocker()),
  'GET /processes': listProcesses,
  'POST /processes/output': (input) => {
    const output = processOutput(text(input.id), Number(input.from) || 0)
    if (!output) throw new Error('This command is no longer kept.')
    return output
  },
  'POST /processes/stop': (input) => ({ stopped: stopProcess(text(input.id)) }),
  'POST /console': async (input, _, res) => (await followConsole(input, res), STREAMED),
  'POST /console/write': (input) => writeConsole(input.folder, text(input.text)),
  'POST /console/size': (input) => sizeConsole(input),

  // The browser pane: where it sits, the user's own buttons, and what the agent is doing.
  'GET /browser': browserState,
  'POST /browser/place': placeBrowser,
  'POST /browser/command': browserCommand,
  'POST /browser/describe': (input) => ({ site: browserState().url, element: describeRef(text(input.ref)) }),

  'GET /chats': chatList,
  'GET /chats-version': () => ({ version: chatsVersion(), update: updateState() }),
  'POST /chats/search': (input) => findChats(text(input.query)),
  'POST /chats/rename': (input) => {
    const name = text(input.title).trim().slice(0, 100)
    if (!name) throw new Error('Give the chat a name.')
    renameChat(text(input.id), name)
    return chatList()
  },
  'POST /chats/copy': (input) => {
    clipboard.writeText(input.ids.map((id: string) => chatAsText(loadChat(id))).join('\n\n---\n\n'))
    return chatList()
  },
  // Moves the files to the recycle bin, so a mistake can be undone there.
  'POST /chats/delete': async (input) => {
    const folders: (string | null)[] = []
    for (const id of input.ids) {
      folders.push(loadChat(id).folder)
      dropRun(id)
      await shell.trashItem(chatFile(id))
      await trashFiles(id)
      rmSync(undoDir(id), { recursive: true, force: true })
      removePinned(id)
    }
    // Takes a while when packages are installed there. What fails is tried again at the next start.
    void removeCopies(folders, input.ids).catch(() => {})
    return chatList()
  },
  'GET /chats/:id': (_, id) => {
    const chat = loadChat(id)
    // While a reply is being written, the window gets the chat as it was before it, and the reply from its stream.
    const before = runMessages(id)
    return { ...chat, ...placeOf(chat.folder), messages: before ?? chat.messages, running: before !== undefined, noCopy: noCopy(chat) }
  },
  'POST /chats/:id': ({ branchOf, title, folder, allowEdits, alone, plan, undone, messages }, id) => {
    if (branchOf) {
      copyPinned(text(branchOf), id)
      copyFiles(text(branchOf), id)
    }
    saveChat(id, {
      ...(title === undefined ? {} : { title }),
      folder: folder || null,
      allowEdits: allowEdits === true,
      alone: alone === true,
      plan: plan === true,
      undone: undone ?? [],
      // A reply being written saves the messages itself.
      ...(messages && !isRunning(id) ? { messages, error: undefined } : {})
    })
    return chatList()
  },
  'POST /chats/:id/clear': async (_, id) => (await clearChat(id), chatList()),
  'POST /chats/:id/compact': (_, id) => compactChat(id),
  'POST /chats/:id/changes': (_, id) => chatChanges(id),
  // A file the agent made in Chat.
  'POST /chats/:id/file': (input, id) => fileInfo(id, text(input.path)),
  'POST /chats/:id/file/open': (input, id) => openMade(id, text(input.path)),
  'POST /chats/:id/file/save': (input, id) => saveMade(id, text(input.path)),
  // What a waiting edit of an Excel file would change.
  'POST /chats/:id/cells': (input, id) => previewCells(id, text(input.path), input.cells),
  'POST /chats/:id/show': (_, id) => (shell.showItemInFolder(chatFile(id)), chatList()),
  'POST /chats/:id/undo': (input, id) => (undo(id, input.toolCallIds.map(String)), chatList()),

  // The reply a chat is working on. A window that opens the chat later follows the same stream.
  'POST /chat': async (input, _, res) => (await startReply(input), followRun(input.id, res), STREAMED),
  'GET /chat/:id/stream': (_, id, res) => (followRun(id, res), STREAMED),
  'POST /chat/:id/stop': (_, id) => stopRun(id),
  'POST /chat/:id/steer': (input, id) => ({ sent: steerRun(id, text(input.id), text(input.text)) })
}

async function readJson(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk)
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
}

// Bound to this machine only, and every request needs the token.
export async function startServer(): Promise<{ port: number; token: string }> {
  const token = randomBytes(24).toString('hex')
  const server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    const json = (status: number, data: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    }
    if (req.method === 'OPTIONS') return void res.writeHead(204).end()
    if (req.headers.authorization !== `Bearer ${token}`) return json(401, { error: 'Unauthorized' })
    try {
      const address = `${req.method} ${req.url}`
      const [, start, id, end] = address.match(/^(\w+ \/\w+\/)([^/]+)(.*)$/) ?? []
      const route = Object.hasOwn(routes, address) ? routes[address] : routes[`${start}:id${end}`]
      if (!route) return json(404, { error: 'Not found' })
      const result = await route(await readJson(req), decodeURIComponent(id ?? ''), res)
      if (result !== STREAMED) json(200, result === undefined ? {} : result)
    } catch (error) {
      if (!res.headersSent) json(400, { error: errorOf(error) })
      else res.end()
    }
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { port: (server.address() as AddressInfo).port, token }
}
