import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { tool, type ModelMessage, type ToolApprovalStatus, type ToolSet } from 'ai'
import { z } from 'zod'
import { isAllowed } from './allowed'
import { isSafe } from './safe'
import type { KeepChanges } from './undo'
import { allowLocalPort } from './browser'
import { dockerOptions, dockerProblem, dockerRun, dockerState, hasImage } from './docker'

// run_command: a terminal on the user's own computer, in the chat folder.
// These are guardrails against mistakes, not a sandbox: an approved command runs as the user.
// The user can choose to run commands in Docker instead (see docker.ts). The same rules hold there.
// - Every new command waits for the user's approval; the same command again in the chat does not,
//   nor one the user chose "Always allow" for in this project (see allowed.ts), nor one that only looks (see safe.ts).
// - Commands that wipe disks, shut down, or run code straight from the web never run.
// - Secrets in the environment (keys, tokens, passwords) are removed before the command starts.
// - Time and output are limited; stopping a command stops everything it started.

const MAX_OUTPUT_CHARS = 20_000
const KEEP_CHARS = 200_000
// How long a started web server gets to answer.
const SERVER_WAIT = 10_000
const isWindows = process.platform === 'win32'

// Checked on the command with escapes and extra spaces taken out, so `Clear``-Disk` or `^s^h^u^t^d^o^w^n` do not slip past.
const BLOCKED: [RegExp, string][] = [
  [
    /\bformat(\.com)?\s+[a-z]:|\b(format-volume|clear-disk|initialize-disk|remove-partition|diskpart|mkfs(\.\w+)?|bcdedit)\b/,
    'changes disks or how the computer starts'
  ],
  [/\bdd\b.*\bof=\/dev\//, 'writes to a disk directly'],
  [/\b(stop-computer|restart-computer|shutdown|reboot|halt|poweroff|logoff)\b/, 'shuts down or restarts the computer'],
  [/\b(vssadmin|wbadmin)\b.*\bdelete\b|\bshadowcopy\b.*\bdelete\b|\bcipher\b.*\/w/, 'deletes backups or wipes free space'],
  [/\bset-executionpolicy\b/, 'changes PowerShell security settings'],
  [/\breg(\.exe)?\s+(delete|add)\s+(hklm|hkey_local_machine)|\bhklm:/, 'changes system-wide registry settings'],
  [/-(e|ec|en|enc|encodedcommand)\s+[a-z0-9+/=]{16,}/, 'runs hidden (encoded) code'],
  [
    /\b(iwr|irm|invoke-webrequest|invoke-restmethod|curl|wget)\b[^|]*\|\s*(iex|invoke-expression|sh|bash|zsh|pwsh|powershell|python3?|node)\b/,
    'runs code straight from the web'
  ],
  [/\b(iex|invoke-expression)\b.*\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|net\.webclient)\b/, 'runs code straight from the web'],
  [/:\(\)\s*\{\s*:\|:&\s*\}\s*;?\s*:/, 'is a fork bomb'],
  // Deleting a whole drive, the home folder or a system folder.
  [
    /\b(rm|del|erase|rd|rmdir|remove-item|ri)\b[^;&|]*?(\s|["'])([a-z]:\\?\*?|\/|\/\*|~|~\/|\$home|\$env:userprofile|%userprofile%|[a-z]:\\(windows|users|program files[^"']*))(["']|\s|$)/,
    'deletes a whole drive, your home folder or a system folder'
  ]
]

function blockedReason(command: string): string | null {
  const plain = command.toLowerCase().replace(/[`^]/g, '').replace(/\s+/g, ' ')
  for (const [pattern, reason] of BLOCKED) if (pattern.test(plain)) return reason
  return null
}

// The environment without secrets: Gareel's own and anything named like a key, token or password.
function cleanEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(process.env))
    if (!/KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH|COOKIE|SESSION|^ELECTRON_|^NODE_OPTIONS$|^VITE_|GAREEL/i.test(name)) env[name] = value
  // Output goes to a pipe, not a terminal, so tools leave out colours unless asked. The output view shows them.
  env.FORCE_COLOR = '1'
  return env
}

// By its full path: Windows otherwise looks in the project folder first, and a project could bring its own.
export const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

function shell(command: string): [string, string[]] {
  if (!isWindows) return ['/bin/sh', ['-c', command]]
  // RemoteSigned for this process only, so npm, pip and other installed scripts run. Output as UTF-8.
  const utf8 = '$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); '
  // PowerShell ends with 1 when the last program failed; this passes on that program's own exit code instead.
  const exitCode = '\nif (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE } else { exit 1 } }'
  return [POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-Command', utf8 + command + exitCode]]
}

// Stops a program and everything it started.
// With wait, it returns once they are stopped: used when Gareel quits, which would otherwise end before the stop runs.
export function killTree(pid: number, wait = false): void {
  const args = ['/pid', String(pid), '/T', '/F']
  if (isWindows && wait) spawnSync('taskkill', args, { windowsHide: true, timeout: 5000 })
  else if (isWindows) spawn('taskkill', args, { windowsHide: true }).on('error', () => {})
  else
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // It has ended already.
    }
}

function stopTree({ child, container }: Running, wait = false): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return
  killTree(child.pid, wait)
  // Docker runs the container, so it goes on when the program that asked for it is stopped.
  const args = ['rm', '--force', container ?? '']
  if (container && wait) spawnSync('docker', args, { ...dockerOptions, timeout: 10_000 })
  else if (container) spawn('docker', args, { ...dockerOptions, stdio: 'ignore' }).on('error', () => {})
}

// What the assistant reads: colours left out, and of a line that redraws itself (a progress bar) only its last state.
const plain = (text: string): string =>
  stripVTControlCharacters(text)
    .split('\n')
    .map((line) => line.replace(/\r+$/, '').split('\r').pop())
    .join('\n')

// Long output keeps its start and its end, where errors usually are.
function trim(raw: string): string {
  const text = plain(raw)
  if (text.length <= MAX_OUTPUT_CHARS) return text
  const head = text.slice(0, MAX_OUTPUT_CHARS * 0.3)
  const tail = text.slice(-MAX_OUTPUT_CHARS * 0.7)
  return `${head}\n[... ${text.length - head.length - tail.length} characters left out ...]\n${tail}`
}

type Running = {
  id: string
  command: string
  folder: string
  port?: number
  started: number
  child: ChildProcess
  // The name of its Docker container, when it runs in one.
  container?: string
  output: string
  // All characters the command ever wrote, so the output view can ask for what is new.
  total: number
  exitCode: number | null
  done: Promise<void>
}

const processes = new Map<string, Running>()
let counter = 0

// docker: what to ask Docker, instead of running the command on the computer itself.
function start(command: string, folder: string, port?: number, docker?: { args: string[]; container?: string }): Running {
  const [program, args] = docker ? ['docker', docker.args] : shell(command)
  const cwd = docker ? dockerOptions.cwd : folder
  const child = spawn(program, args, { cwd, env: cleanEnvironment(), windowsHide: true, detached: !isWindows, stdio: ['ignore', 'pipe', 'pipe'] })
  const run: Running = {
    id: `p${++counter}`,
    command,
    folder,
    port,
    started: Date.now(),
    child,
    container: docker?.container,
    output: '',
    total: 0,
    exitCode: null,
    done: Promise.resolve()
  }
  const add = (text: string) => {
    run.output = (run.output + text).slice(-KEEP_CHARS)
    run.total += text.length
  }
  // As text, so a character split across two chunks is not broken.
  child.stdout?.setEncoding('utf8').on('data', add)
  child.stderr?.setEncoding('utf8').on('data', add)
  run.done = new Promise((resolve) => {
    child.on('error', (error) => {
      add(`\n${error.message}`)
      run.exitCode = -1
      resolve()
    })
    child.on('close', (code) => {
      run.exitCode = code ?? -1
      // A second server on a port in use fails at once; the first one then still runs there.
      if (port && ![...processes.values()].some((other) => other.port === port && other.exitCode === null)) allowLocalPort(port, false)
      resolve()
    })
  })
  if (port) allowLocalPort(port, true)
  processes.set(run.id, run)
  // Keep the list short: finished commands beyond the last 20 are forgotten.
  const finished = [...processes.values()].filter((item) => item.exitCode !== null)
  for (const old of finished.slice(0, Math.max(0, finished.length - 20))) processes.delete(old.id)
  return run
}

// Never on the computer itself when Docker cannot be used: the user chose Docker to keep commands away from it.
async function startInDocker(image: string, command: string, folder: string, port?: number): Promise<Running> {
  const problem = dockerProblem[await dockerState()]
  if (problem) throw new Error(`${problem} The command did not run. The user can start Docker, or choose where commands run in Settings.`)
  if (!(await hasImage(image))) {
    // The first time only. Shown as a running command, so the user sees how far it is and can stop it.
    const pull = start(`docker pull ${image}`, folder, undefined, { args: ['pull', image] })
    await pull.done
    if (pull.exitCode !== 0) throw new Error(`Docker could not download the image ${image}. The command did not run.\n\n${trim(pull.output)}`)
  }
  const container = `gareel-${randomUUID()}`
  return start(command, folder, port, { container, args: dockerRun({ name: container, image, folder, command, port }) })
}

const status = (run: Running): string => (run.exitCode === null ? 'still running' : `exited with code ${run.exitCode}`)

export type ProcessInfo = { id: string; command: string; folder: string; port?: number; started: number; running: boolean; exitCode: number | null }

export const listProcesses = (): ProcessInfo[] =>
  [...processes.values()].map(({ id, command, folder, port, started, exitCode }) => ({
    id,
    command,
    folder,
    port,
    started,
    running: exitCode === null,
    exitCode
  }))

// The output since `from` (a count from processOutput), or all that is kept when that part is no longer there.
export function processOutput(id: string, from = 0): { text: string; total: number; running: boolean; exitCode: number | null; command: string } | null {
  const run = processes.get(id)
  if (!run) return null
  const kept = run.total - run.output.length
  const text = from >= kept ? run.output.slice(from - kept) : run.output
  return { text, total: run.total, running: run.exitCode === null, exitCode: run.exitCode, command: run.command }
}

export function stopProcess(id: string): boolean {
  const run = processes.get(id)
  if (!run) return false
  stopTree(run)
  return true
}

export const stopProcessesIn = (folder: string): void => {
  for (const run of processes.values()) if (run.folder === folder) stopTree(run, true)
}

export const stopAllProcesses = (): void => {
  for (const run of processes.values()) stopTree(run, true)
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A background command has started once its output goes quiet for a second, it exits, or 8 seconds pass.
async function settled(run: Running): Promise<void> {
  const until = Date.now() + 8000
  let last = run.output
  let quietSince = Date.now()
  while (run.exitCode === null && Date.now() < until) {
    await wait(250)
    if (run.output !== last) {
      last = run.output
      quietSince = Date.now()
    } else if (run.output && Date.now() - quietSince >= 1000) return
  }
}

// Whether a web server answers on the port, with whatever page or error. A server for https hangs up on a request without it.
const answers = async (port: number, timeout: number): Promise<boolean> => (await responds(http, port, timeout)) || (await responds(https, port, timeout))

const responds = ({ get }: typeof http | typeof https, port: number, timeout: number): Promise<boolean> =>
  new Promise((resolve) => {
    // Only looks whether there is an answer, so a certificate the developer made is fine.
    const request = get({ host: 'localhost', port, timeout, rejectUnauthorized: false }, (response) => {
      response.destroy()
      resolve(true)
    })
    request.on('timeout', () => request.destroy())
    request.on('error', () => resolve(false))
  })

// What a web server prints does not tell whether it can be reached: in Docker it often listens only inside its container.
// Told when it can be, too: a model that checks with curl from another container finds nothing, and starts to repair what works.
async function reachable(run: Running, port: number): Promise<string> {
  const until = Date.now() + SERVER_WAIT
  while (run.exitCode === null && Date.now() < until) {
    if (await answers(port, until - Date.now()))
      return `\n\nChecked: the server answers on port ${port} of the user's computer.${run.container ? ' Other commands run in containers of their own and cannot reach it at localhost; use browser_open to look at it.' : ''}`
    await wait(250)
  }
  if (run.exitCode !== null) return ''
  return (
    `\n\nNothing answers at http://localhost:${port}, so the user cannot open it. ` +
    (run.container
      ? 'The server probably listens only inside its container, or on another port. Stop this process and start it again so that it listens on 0.0.0.0, for example with HOST=0.0.0.0 or --host 0.0.0.0.'
      : 'It may still be starting, or listen on another port. Look with process_output and check the port before you say that it works.')
  )
}

// image: the Docker image to run commands in, or null to run them on the computer itself.
export function commandTools(
  root: string,
  messages: any[],
  image: string | null,
  // Looks at a new command in the user's place (see review.ts): null when it may run, otherwise why the user has to decide.
  review?: (command: string, messages: ModelMessage[]) => Promise<string | null>,
  // Keeps what a command changes in the folder, for Undo.
  keep?: KeepChanges
): { tools: ToolSet; approval: Record<string, (input: any, options: { toolCallId: string; messages: ModelMessage[] }) => Promise<ToolApprovalStatus>> } {
  const docker = image !== null
  // Commands the user already approved in this chat run again without asking, in the same place.
  // Not one that only the review let through: the user never saw it.
  const approved = new Set<string>()
  const answered = new Set<string>()
  for (const message of messages)
    for (const part of message.parts ?? []) {
      if (part.type !== 'tool-run_command' || !part.approval?.approved) continue
      answered.add(part.toolCallId)
      if (part.state === 'output-available' && (part.output?.docker === true) === docker) approved.add(part.input?.command)
    }
  // What the review let through in this reply.
  const reviewed = new Set<string>()

  const tools: ToolSet = {
    run_command: tool({
      description:
        `Run a ${isWindows && !docker ? 'Windows PowerShell 5.1' : 'shell'} command on the user's computer. It starts in the chat folder, so leave out cd. ` +
        (isWindows && !docker ? 'Separate commands with ; because && and || do not work here. ' : '') +
        'Use it to run programs, tests, builds and package managers. ' +
        'It runs as the user, with the network, so the user approves each new command, except ones that only look, such as git status, git diff and ls. Commands cannot ask for input: pass flags such as -y. ' +
        'Set background for servers and other commands that keep running, with port for a web server; the result then shows the first output, ' +
        'and process_output reads more. A web server started this way can be opened with browser_open at http://localhost:<port>.',
      inputSchema: z.object({
        command: z.string().min(1).max(10_000),
        background: z.boolean().optional().describe('Keeps running after the result, such as a server'),
        port: z.number().int().min(1024).max(65535).optional().describe('The port a background web server listens on'),
        timeout: z.number().int().min(5).max(1800).optional().describe('Seconds before a command that is not in the background is stopped, default 120')
      }),
      execute: async (
        { command, background, port, timeout = 120 }: { command: string; background?: boolean; port?: number; timeout?: number },
        { toolCallId }
      ) => {
        const reason = blockedReason(command)
        if (reason) throw new Error(`Gareel never runs this command, because it ${reason}. Ask the user to run it themselves if it is really needed.`)
        const folder = await realpath(root)
        const open = background ? port : undefined
        // One that only looks changes nothing.
        const changes = isSafe(root, command) ? undefined : await keep?.(folder, toolCallId)
        const run = image ? await startInDocker(image, command, folder, open) : start(command, folder, open)
        if (background) {
          await settled(run)
          const check = open ? await reachable(run, open) : ''
          return {
            message: `Process ${run.id}: ${status(run)}.\n\n${trim(run.output) || '(no output yet)'}${check}`,
            id: run.id,
            docker,
            ...(await changes?.())
          }
        }
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          stopTree(run)
        }, timeout * 1000)
        await run.done
        clearTimeout(timer)
        const end = timedOut ? `Stopped after ${timeout} seconds.` : `Exit code ${run.exitCode}.`
        return { message: `${trim(run.output).trim() || '(no output)'}\n\n${end}`, id: run.id, docker, ...(await changes?.()) }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    process_output: tool({
      description: 'Read the latest output of a background command, and whether it still runs.',
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }: { id: string }) => {
        const run = processes.get(id)
        if (!run) throw new Error(`No process ${id}.`)
        return { message: `Process ${id}: ${status(run)}.\n\n${trim(run.output) || '(no output)'}` }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    }),
    stop_process: tool({
      description: 'Stop a background command and everything it started.',
      inputSchema: z.object({ id: z.string() }),
      execute: async ({ id }: { id: string }) => {
        const run = processes.get(id)
        if (!run) throw new Error(`No process ${id}.`)
        stopTree(run)
        await Promise.race([run.done, wait(5000)])
        return { message: `Process ${id}: ${status(run)}.` }
      },
      toModelOutput: ({ output }) => ({ type: 'text', value: output.message })
    })
  }
  return {
    tools,
    // Blocked commands skip the approval card: they fail with the reason instead.
    approval: {
      run_command: async ({ command }, { toolCallId, messages }) => {
        if (blockedReason(command) || approved.has(command) || reviewed.has(command) || isAllowed(root, command, docker)) return 'not-applicable'
        // Asked again as the reply goes on after the user's answer.
        if (!review || answered.has(toolCallId)) return 'user-approval'
        const reason = await review(command, messages)
        if (reason !== null) return { type: 'user-approval', reason }
        reviewed.add(command)
        return 'not-applicable'
      }
    }
  }
}
