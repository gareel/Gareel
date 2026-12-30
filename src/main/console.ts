import { homedir, release } from 'node:os'
import type { ServerResponse } from 'node:http'
import { existsSync } from 'node:fs'
import type { IPty } from 'node-pty'
import { killTree, POWERSHELL } from './commands'

// The Console tab: the user's own terminal in the project folder, one per folder. Only the user types in it;
// the agent has run_command, with approvals. It goes on while another tab or chat shows, and stops with Gareel.

type Console = { shell: IPty; kept: string; followers: Set<ServerResponse> }

const KEEP_CHARS = 200_000
const isWindows = process.platform === 'win32'
const consoles = new Map<string, Console>()
const place = (folder: string | null): string => folder || homedir()

async function open(folder: string, cols: number, rows: number): Promise<Console> {
  if (!existsSync(folder)) throw new Error(`The folder ${folder} no longer exists.`)
  // Loaded when first needed, so a computer where it does not work still starts Gareel.
  const { spawn } = await import('node-pty')
  // The user's own environment, without what Electron adds for itself.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ELECTRON_|VITE_|NODE_OPTIONS$)/i.test(name)))
  // As for the agent's commands: npm and other installed scripts run, in this console only.
  const [program, args] = isWindows ? [POWERSHELL, ['-NoLogo', '-ExecutionPolicy', 'RemoteSigned']] : [process.env.SHELL || '/bin/sh', []]
  const shell = spawn(program, args, { cwd: folder, env, cols, rows, name: 'xterm-256color' })
  const opened: Console = { shell, kept: '', followers: new Set() }
  shell.onData((text) => {
    opened.kept = (opened.kept + text).slice(-KEEP_CHARS)
    for (const follower of opened.followers) follower.write(text)
  })
  shell.onExit(() => {
    if (consoles.get(folder) === opened) consoles.delete(folder)
    for (const follower of opened.followers) follower.end()
  })
  return opened
}

// Two requests at once must not start two shells.
let opening: Promise<unknown> = Promise.resolve()

// Sends what the console showed so far, and then the rest as it comes. Ends when the shell does.
export async function followConsole(input: { folder: string | null; cols: number; rows: number }, res: ServerResponse): Promise<void> {
  const folder = place(input.folder)
  const next = opening.then(async () => {
    const found = consoles.get(folder) ?? (await open(folder, input.cols, input.rows))
    consoles.set(folder, found)
    return found
  })
  opening = next.catch(() => {})
  const found = await next
  // The Windows build: what its console does with long lines on a resize differs, and the window's terminal follows it.
  const build = isWindows ? (release().split('.')[2] ?? '') : ''
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'x-windows-build': build, 'access-control-expose-headers': 'x-windows-build' })
  res.write(found.kept)
  found.followers.add(res)
  res.on('close', () => found.followers.delete(res))
  sizeConsole(input)
}

export const writeConsole = (folder: string | null, text: string): void => consoles.get(place(folder))?.shell.write(text)

export function sizeConsole({ folder, cols, rows }: { folder: string | null; cols: number; rows: number }): void {
  const shell = consoles.get(place(folder))?.shell
  if (shell && cols > 0 && rows > 0 && (shell.cols !== cols || shell.rows !== rows)) shell.resize(cols, rows)
}

export const stopConsoleIn = (folder: string): void => {
  const found = consoles.get(folder)
  if (found) killTree(found.shell.pid, true)
}

// Not node-pty's own kill: that starts Gareel.exe as plain Node.js, which the installed app does not allow.
export const stopAllConsoles = (): void => {
  for (const { shell } of consoles.values()) killTree(shell.pid, true)
}
