import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { frontMatter } from './front-matter'
import { skillsDir } from './knowledge'

// Adding a skill from GitHub. Nobody reviews published skills, and a skill is instructions the agent
// follows, so the user reads it first: preview downloads the files and shows them, and install writes
// exactly those files, never a newer copy.

const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
const MAX_FILES = 100
const MAX_BYTES = 5_000_000
// Files a skill may have the agent run, in Code with run_command. They can do anything the user can, so the user is warned.
const SCRIPT = /\.(py|sh|bash|[cm]?[jt]sx?|ps1|psm1|bat|cmd|com|vbs|hta|rb|pl|php|exe|dll|msi|scr|lnk|jar|node)$/i

type Source = { owner: string; repo: string; ref?: string; path: string }
type Pending = { folder: string; files: { path: string; data: Buffer }[]; source: string }

export type SkillPreview =
  | { choices: { name: string; source: string }[] }
  | {
      id: string
      name: string
      description: string
      folder: string
      text: string
      files: string[]
      scripts: boolean
      // A node_modules folder: no skill needs one, and attackers have hidden programs in it.
      packages: boolean
      license: string
      exists: boolean
      source: string
    }

// One preview waits at a time: the one the user is looking at.
let pending: { id: string; skill: Pending } | null = null

// Accepts owner/repo, owner/repo/path, and github.com links to a repository, folder or SKILL.md.
function parse(input: string): Source {
  const text = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
  const [owner, repo, ...rest] = text.split('/')
  const valid = /^[\w.-]+$/
  if (!owner || !repo || !valid.test(owner) || !valid.test(repo)) throw new Error('Give a GitHub repository, such as owner/repo, or a link to a skill folder.')
  if (rest[0] === 'tree' || rest[0] === 'blob') {
    const path = rest.slice(2).join('/')
    return { owner, repo, ref: rest[1], path: rest[0] === 'blob' ? posix.dirname(path).replace(/^\.$/, '') : path }
  }
  return { owner, repo, path: rest.join('/') }
}

async function github(url: string): Promise<Response> {
  const response = await fetch(url, { headers: { 'user-agent': 'Gareel', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })
  if (response.status === 404) throw new Error('Not found on GitHub. Check the name; private repositories cannot be used.')
  if (response.status === 403 || response.status === 429) throw new Error('GitHub allows 60 lookups an hour without signing in. Try again later.')
  if (!response.ok) throw new Error(`GitHub answered ${response.status}.`)
  return response
}

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export async function previewSkill(input: string): Promise<SkillPreview> {
  const source = parse(input)
  const api = `https://api.github.com/repos/${source.owner}/${source.repo}`
  const ref = source.ref ?? (await (await github(api)).json()).default_branch
  const tree: { tree: { path: string; type: string; size?: number }[] } = await (await github(`${api}/git/trees/${encodeURIComponent(ref)}?recursive=1`)).json()
  const under = (path: string): boolean => !source.path || path === source.path || path.startsWith(`${source.path}/`)
  const skillDirs = tree.tree
    .filter((item) => item.type === 'blob' && posix.basename(item.path) === 'SKILL.md' && under(item.path))
    .map((item) => posix.dirname(item.path).replace(/^\.$/, ''))
  if (!skillDirs.length) throw new Error('There is no skill there: no SKILL.md was found.')
  const link = (dir: string): string => `https://github.com/${source.owner}/${source.repo}/tree/${ref}${dir ? `/${dir}` : ''}`
  // A repository with several skills: the user picks one.
  if (skillDirs.length > 1) return { choices: skillDirs.sort().map((dir) => ({ name: dir, source: link(dir) })) }

  const dir = skillDirs[0]
  const blobs = tree.tree.filter((item) => item.type === 'blob' && (!dir || item.path.startsWith(`${dir}/`)))
  if (blobs.length > MAX_FILES) throw new Error(`This skill has ${blobs.length} files; Gareel adds skills of up to ${MAX_FILES}.`)
  if (blobs.reduce((sum, item) => sum + (item.size ?? 0), 0) > MAX_BYTES) throw new Error('This skill is larger than 5 MB.')
  const files = await Promise.all(
    blobs.map(async (item) => {
      const url = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${encodeURIComponent(ref)}/${item.path.split('/').map(encodeURIComponent).join('/')}`
      return { path: dir ? item.path.slice(dir.length + 1) : item.path, data: Buffer.from(await (await github(url)).arrayBuffer()) }
    })
  )
  const text = files.find((file) => file.path === 'SKILL.md')!.data.toString('utf8')
  const field = frontMatter(text)
  const name = field('name')
  const description = field('description')
  if (!description) throw new Error('This SKILL.md has no description, so the agent would not know when to use it.')
  const folder = SKILL_NAME.test(name) ? name : slug(name || posix.basename(dir) || source.repo)
  if (!folder) throw new Error('This skill has no usable name.')

  const id = randomUUID()
  pending = { id, skill: { folder, files, source: link(dir) } }
  return {
    id,
    name: name || folder,
    description,
    folder,
    text,
    files: files.map((file) => file.path).sort(),
    scripts: files.some((file) => SCRIPT.test(file.path) || file.data.subarray(0, 2).toString() === '#!'),
    packages: files.some((file) => file.path.split('/').includes('node_modules')),
    // The first line of the skill's own licence file, such as "Apache License" or "All rights reserved".
    license: (
      files
        .find((file) => /^licen[cs]e(\.\w+)?$/i.test(file.path))
        ?.data.toString('utf8')
        .split('\n')
        .find((line) => line.trim()) ?? ''
    )
      .trim()
      .slice(0, 200),
    exists: existsSync(join(skillsDir(), folder)),
    source: link(dir)
  }
}

// Writes the files the user previewed, and where they came from.
export async function installSkill(id: string): Promise<void> {
  if (!pending || pending.id !== id) throw new Error('Preview the skill again before adding it.')
  const { folder, files, source } = pending.skill
  const target = join(skillsDir(), folder)
  if (existsSync(target)) throw new Error(`A skill named ${folder} already exists.`)
  for (const file of files) {
    const path = resolve(target, file.path)
    if (relative(target, path).startsWith('..')) throw new Error(`Refused a file outside the skill: ${file.path}`)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, file.data)
  }
  await writeFile(join(target, '.source.json'), JSON.stringify({ source, added: new Date().toISOString() }, null, 2))
  pending = null
}
