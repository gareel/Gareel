import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app } from 'electron'
import { isSafe } from './safe'
import { writeSafely } from './save'
import { projectOf } from './worktrees'

// Commands the user chose "Always allow" for, per project folder. Kept with Gareel's own data, not in the project,
// so files that come with a project cannot allow anything.
// What is allowed in Docker has a list of its own: it is not allowed on the computer itself, nor the other way round.

// wide: also with anything after it, such as `npm test` with a file name. Otherwise only this exact command.
export type Rule = { command: string; wide: boolean }

const file = (): string => join(app.getPath('userData'), 'allowed-commands.json')
// A chat's own copy of a project follows the project's rules.
const keyOf = (folder: string, docker: boolean): string => {
  const path = resolve(projectOf(folder))
  return (docker ? 'docker:' : '') + (process.platform === 'win32' ? path.toLowerCase() : path)
}

function load(): Record<string, Rule[]> {
  try {
    return existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {}
  } catch {
    // Unreadable: nothing is allowed, so commands ask again.
    return {}
  }
}

// Commands that check, test or build a project, or only look at its history: these are offered with anything after them,
// since that is what varies between runs. Anything else, such as deleting, installing or running a script, is offered exactly.
const WIDE = [
  /^(npm|pnpm|yarn|bun) test\b/,
  /^(npm|pnpm|yarn|bun) run [\w:.-]+/,
  /^npx (vitest|jest|tsc|eslint|prettier|playwright test)\b/,
  /^(vitest|jest|tsc|eslint|prettier|pytest|ruff|mypy)\b/,
  /^(python3?|py) -m (pytest|unittest|mypy)\b/,
  /^git (status|diff|log|show)\b/,
  /^cargo (build|check|test|clippy|fmt)\b/,
  /^go (build|test|vet|fmt)\b/,
  /^dotnet (build|test)\b/,
  /^(mvn|gradle|\.[\\/]gradlew) (build|test)\b/
]

// Characters that can put another command, a variable or a redirect inside a command.
// A command with one of these only ever matches exactly.
const SPECIAL = /[|&;<>`$(){}@^%\r\n]/

// Two common endings that only limit or merge the output.
const simplify = (command: string): string =>
  command
    .trim()
    .replace(/\s*\|\s*select-object\s+-(first|last)\s+\d+$/i, '')
    .replace(/\s*2>&1$/, '')

// What "Always allow" would allow for this command.
export function ruleFor(command: string): Rule {
  const simple = simplify(command)
  const start = SPECIAL.test(simple) ? undefined : WIDE.map((pattern) => simple.match(pattern)?.[0]).find((match) => match && isStart(simple, match))
  return start ? { command: start, wide: true } : { command: command.trim(), wide: false }
}

// Whole words only: `npm run build` does not cover `npm run build:release`.
const isStart = (command: string, start: string): boolean => command === start || command.startsWith(`${start} `)

export const rulesFor = (folder: string, docker = false): Rule[] => load()[keyOf(folder, docker)] ?? []

const matches = (rule: Rule, command: string): boolean => {
  if (!rule.wide) return command.trim() === rule.command
  const simple = simplify(command)
  return !SPECIAL.test(simple) && isStart(simple, rule.command)
}

export function isAllowed(folder: string, command: string, docker = false): boolean {
  const rules = rulesFor(folder, docker)
  const fine = (part: string): boolean => rules.some((rule) => matches(rule, part)) || isSafe(folder, simplify(part))
  if (fine(command)) return true
  // Several commands in a row, when each of them is allowed.
  const parts = command.split(/[;\r\n]+/).filter((part) => part.trim())
  return parts.length > 1 && parts.every(fine)
}

function change(folder: string, docker: boolean, edit: (rules: Rule[]) => Rule[]): Rule[] {
  const all = load()
  const key = keyOf(folder, docker)
  const rules = edit(all[key] ?? [])
  if (rules.length) all[key] = rules
  else delete all[key]
  writeSafely(file(), JSON.stringify(all, null, 2))
  return rules
}

const same = (a: Rule, b: Rule): boolean => a.command === b.command && a.wide === b.wide

export function allowCommand(folder: string, command: string, docker = false): Rule[] {
  const rule = ruleFor(command)
  return change(folder, docker, (rules) => (rules.some((item) => same(item, rule)) ? rules : [...rules, rule]))
}

export const removeRule = (folder: string, rule: Rule, docker = false): Rule[] => change(folder, docker, (rules) => rules.filter((item) => !same(item, rule)))
