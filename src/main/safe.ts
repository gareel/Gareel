import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

// Commands that run without asking in every project: they only look, and only inside the project folder.
// Commands that print files are not here: the read and grep tools do that, and also check where links lead.
// Anything not recognised asks, so a command is written out in full here or it is not safe.

// Letters and marks without a meaning to the shell. No quotes, variables, redirects or second command.
const PLAIN = /^[\w .:=/\\*?~+-]+$/
// A path that starts at a drive, the home folder or another computer, or goes up with "..".
const OUTSIDE = /^[\\/~]|^[a-z]:|(^|[\\/:=])\.\.([\\/]|$)/i

const VERSION = /^(node|npm|python|py|git) --version$/i
const LOOK = /^(get-childitem|gci|dir|ls|test-path|get-location|pwd)$/i
const GIT = /^git (?:--no-pager )?(status|diff|log|show|blame|ls-files|rev-parse|branch)(?: |$)/
// The options are listed, because others write files or run programs, such as --output and --ext-diff.
const GIT_OPTION = new RegExp(
  '^(--|-\\d+|-[nUCM]\\d+|-(n|p|s|b|sb|u|uno|uall|a|r|v|vv|av|w|i)' +
    '|--(oneline|graph|all|decorate|cached|staged|short|porcelain|branch|patch|no-patch|numstat|shortstat|summary|name-only|name-status|no-color|no-renames' +
    '|follow|reverse|merges|no-merges|first-parent|remotes|list|show-current|others|exclude-standard|show-toplevel|abbrev-ref|check|minimal)' +
    '|--(stat|since|until|after|before|author|grep|format|pretty|date|abbrev|unified|max-count|diff-filter|untracked-files|word-diff)(=.+)?)$'
)

// Git runs programs that the project's own Git settings name, also for a status or a diff.
const RUNS_PROGRAMS =
  /\b(fsmonitor|external|textconv|command|clean|smudge|process|pager|hookspath|path|program|helper|sshcommand|promisor|partialclone|worktree\w*)\b/i

// Where a repository keeps its settings. For a worktree, such as a chat's own copy of a project, that is the repository
// it was made from. Any other .git file leads elsewhere: null.
function settingsOf(git: string): string | null {
  if (statSync(git).isDirectory()) return git
  const own = resolve(dirname(git), readFileSync(git, 'utf8').match(/^gitdir: (.+)\s*$/)?.[1] ?? '')
  const main = dirname(dirname(own))
  const isWorktree = basename(dirname(own)) === 'worktrees' && basename(main) === '.git'
  return isWorktree && resolve(own, readFileSync(join(own, 'commondir'), 'utf8').trim()) === main ? main : null
}

function plainRepository(folder: string): boolean {
  try {
    for (let at = folder; ; at = dirname(at)) {
      const git = join(at, '.git')
      if (existsSync(git)) {
        const settings = settingsOf(git)
        if (!settings || existsSync(join(settings, 'hooks', 'post-index-change'))) return false
        const names = readFileSync(join(settings, 'config'), 'utf8')
          .split('\n')
          .map((line) => line.replace(/^(\s*[\w-]+\s*)=.*/, '$1'))
        return !names.some((name) => RUNS_PROGRAMS.test(name))
      }
      // Git also takes a folder with these files for a repository of its own.
      if (existsSync(join(at, 'HEAD')) || dirname(at) === at) return false
    }
  } catch {
    return false
  }
}

export function isSafe(folder: string, command: string): boolean {
  const text = command.trim()
  if (!PLAIN.test(text)) return false
  if (VERSION.test(text)) return true
  const words = text.split(/ +/)
  if (LOOK.test(words[0]))
    return words.slice(1).every((word) => (word.startsWith('-') ? /^-[a-z0-9]+$/i.test(word) : !OUTSIDE.test(word) && !word.includes(':')))
  const [start, action] = text.match(GIT) ?? []
  if (!start) return false
  const rest = text.slice(start.length).split(/ +/).filter(Boolean)
  // A name after `git branch` makes a branch.
  const fine = (word: string): boolean => (word.startsWith('-') ? GIT_OPTION.test(word) : action !== 'branch' && !OUTSIDE.test(word))
  return rest.every(fine) && plainRepository(folder)
}
