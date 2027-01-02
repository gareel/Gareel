import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tool, type ToolSet } from 'ai'
import { app, shell } from 'electron'
import { stringify } from 'yaml'
import { z } from 'zod'
import { frontMatter } from './front-matter'
import { writeSafely } from './save'
import { inside } from './tools'

// What the agent knows beyond the chat: the folder's instructions, skills and memory.
// All plain markdown files the user can open, edit, copy and share.

export const skillsDir = (): string => join(app.getPath('userData'), 'skills')
const memoryFile = (): string => join(app.getPath('userData'), 'MEMORY.md')

const read = (file: string): Promise<string> => readFile(file, 'utf8').catch(() => '')

// The folder's own instructions, the same files other agents read.
async function folderInstructions(folder: string): Promise<string> {
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const text = (await read(join(folder, name))).trim()
    if (text) return `From ${name}:\n${text}`
  }
  return ''
}

// A skill is a folder with a SKILL.md, following the agentskills.io format:
// front matter with a name and a description, then the instructions.
// overview: a skill whose main text is made, not read from SKILL.md.
export const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/ // the agentskills.io rule for names
type Skill = { name: string; description: string; dir: string; overview?: () => Promise<string> }

async function skillsIn(dir: string): Promise<Skill[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const skills: Skill[] = []
  for (const entry of entries.filter((item) => item.isDirectory())) {
    const text = await read(join(dir, entry.name, 'SKILL.md'))
    const field = frontMatter(text)
    if (text) skills.push({ name: field('name') || entry.name, description: field('description'), dir: join(dir, entry.name) })
  }
  return skills
}

// Gareel's own documentation as a skill, so the agent can answer questions about Gareel.
// The same markdown pages as the docs site: one source for people and the agent.
// electron-builder.yml copies them next to the installed app.
const docsDir = (): string => (app.isPackaged ? join(process.resourcesPath, 'docs') : join(app.getAppPath(), 'docs', 'src', 'content', 'docs'))

// The list of pages, from each page's title and description.
async function docsOverview(): Promise<string> {
  const files = (await readdir(docsDir(), { recursive: true }).catch((): string[] => []))
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.mdx?$/.test(file) && !file.startsWith('index.'))
    .sort()
  const pages: string[] = []
  for (const file of files) {
    const text = await read(join(docsDir(), file))
    const field = frontMatter(text)
    pages.push(`- ${file}: ${field('title')}. ${field('description')}`)
  }
  return `Gareel's own documentation. Read the pages a question needs with the skill tool: name using-gareel, file the page's path.
Answer from these pages, in your own words. When they do not cover something, say so instead of guessing.

${pages.join('\n')}`
}

const gareelDocs: Skill = {
  name: 'using-gareel',
  description:
    'How Gareel itself works: models, chats, Code and projects, approvals, skills, memory, connectors, web and browser, settings. Use when the user asks how to do something in Gareel or what a Gareel feature does.',
  dir: docsDir(),
  overview: docsOverview
}

// Teaches the agent to write a skill. It saves with save_skill, which shows the user the whole text first.
const createSkill: Skill = {
  name: 'create-skill',
  description:
    'Writes a new skill or improves one of the user. Use when the user wants to make, save or change a skill, or wants a task done the same way from now on.',
  dir: docsDir(),
  overview:
    async () => `A skill is a set of instructions that you load in later chats when a task matches. Write it for yourself in a chat that knows nothing of this one.

1. Find out what the skill is for. When the user means work from this chat, take the steps that worked, with the corrections the user made. Ask only what you cannot tell, in one message: when to use it, what goes in, what the result looks like.
2. Write it:
   - name: two or three words, in lowercase with hyphens, such as meeting-notes.
   - description: one or two sentences on what it does, then "Use when ..." with the words a user would say. This is all you see before you load the skill.
   - instructions: in Markdown, the steps in order, the user's own rules and the form of the result. Add a short example only when it makes the form clear. Stay under 60 lines, and leave out what you would do well anyway.
   - Make one-time details general, such as file names, dates and people. Never include passwords, keys or private details.
   - Only tell it to do what your tools can do.
3. Save it with save_skill. The user reads the text there and approves it, so do not write it out in the chat first. To change one of the user's skills, load it first and save the whole new text with replace.
4. Say in one sentence how to use it: type / and its name, or just ask for the task.

save_skill keeps it for every chat. When the user wants it for one project only, write .agents/skills/<name>/SKILL.md in that project instead, starting with the name and description between two --- lines.`
}

// Gareel's own skills, the user's own skills, then the folder's. A later one wins over an earlier one with the same name.
async function listSkills(folder: string | null): Promise<Skill[]> {
  const byName = new Map<string, Skill>()
  for (const skill of [gareelDocs, createSkill]) byName.set(skill.name, skill)
  for (const skill of await skillsIn(skillsDir())) byName.set(skill.name, skill)
  if (folder) for (const skill of await skillsIn(join(folder, '.agents', 'skills'))) byName.set(skill.name, skill)
  return [...byName.values()]
}

// Memory is shown in every chat, so it stays small: past the cap the agent combines or removes lines before adding.
// Details of earlier work stay in the chats, found with search_chats when needed.
export const MEMORY_LIMIT = 3000

// The input box suggests skills after a /, so the user can ask for one by name.
export const skillGuidance =
  '\n\nWhen a message starts with / and the name of a skill, the user asks for that skill: load it first, then do what the rest says.'

export const rememberGuidance = `\n\nUse the remember tool when the user states a lasting preference or fact about themselves or their work, or asks you to remember something. Not for details of this task only: those stay in the chat. When a remembered line is wrong or out of date, replace or remove it. Your memory holds at most ${MEMORY_LIMIT} characters; when it is full, combine or remove lines first.
Use search_chats when the user refers to earlier work, or when an earlier chat may hold what you need.`

// MEMORY.md as its lines, without the list dashes.
const memoryLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)

const memoryText = (lines: string[]): string => lines.map((line) => `- ${line}`).join('\n') + (lines.length ? '\n' : '')

// Add, replace or remove one line. old picks the line by a piece of its text, which must match one line only.
async function changeMemory(action: 'add' | 'replace' | 'remove', note: string | undefined, old: string | undefined): Promise<string> {
  const lines = memoryLines(await read(memoryFile()))
  const clean = (note ?? '').replace(/\s+/g, ' ').trim()
  let index = -1
  if (action !== 'add') {
    const needle = (old ?? '').trim().toLowerCase()
    if (!needle) throw new Error('Give old: a piece of the line to change.')
    const found = lines.map((line, i) => (line.toLowerCase().includes(needle) ? i : -1)).filter((i) => i >= 0)
    if (found.length === 0) throw new Error(`No remembered line contains "${old}".`)
    if (found.length > 1) throw new Error(`"${old}" matches ${found.length} lines; give more of the text:\n${found.map((i) => `- ${lines[i]}`).join('\n')}`)
    index = found[0]
  }
  if (action !== 'remove') {
    if (!clean) throw new Error('Give note: the text to remember.')
    if (lines.some((line, i) => i !== index && line.toLowerCase() === clean.toLowerCase())) return 'Already remembered.'
  }
  const next =
    action === 'add' ? [...lines, clean] : action === 'replace' ? lines.map((line, i) => (i === index ? clean : line)) : lines.filter((_, i) => i !== index)
  const size = memoryText(next).length
  if (action !== 'remove' && size > MEMORY_LIMIT)
    throw new Error(
      `Memory is full: this would make it ${size} of ${MEMORY_LIMIT} characters. Combine related lines with replace, or remove ones that no longer matter, then try again.`
    )
  await saveMemory(memoryText(next))
  return action === 'add' ? 'Remembered.' : action === 'replace' ? 'Updated.' : 'Forgotten.'
}

// Only names and descriptions go in the prompt, so many skills cost little.
// The agent loads a skill's full text when a task needs it.
// context: the parts that can change during a chat, by heading.
export const allSkills = async (folder: string | null): Promise<{ name: string; description: string }[]> =>
  (await listSkills(folder)).map(({ name, description }) => ({ name, description }))

export async function knowledge(folder: string | null) {
  const skills = await listSkills(folder)
  const context = {
    'Instructions from the folder:': folder ? await folderInstructions(folder) : '',
    'Skills you can load with the skill tool when a task matches:': skills.map((skill) => `- ${skill.name}: ${skill.description}`).join('\n'),
    'What you remember from earlier chats (MEMORY.md):': (await read(memoryFile())).trim()
  }

  // action is optional so chats that started with the add-only tool keep working.
  const remember = tool({
    description:
      'Change your memory, which is shown to you in every later chat. add: a new short line (note). replace: the line containing old becomes note. remove: forget the line containing old.',
    inputSchema: z.object({
      action: z.enum(['add', 'replace', 'remove']).optional(),
      note: z.string().max(300).optional(),
      old: z.string().max(300).optional()
    }),
    execute: ({ action, note, old }: { action?: 'add' | 'replace' | 'remove'; note?: string; old?: string }): Promise<string> =>
      changeMemory(action ?? 'add', note, old)
  })
  const skill = tool({
    description: "Load a skill's instructions by name. Give file to read another file from the skill's folder.",
    inputSchema: z.object({ name: z.string(), file: z.string().optional() }),
    execute: async ({ name, file }: { name: string; file?: string }): Promise<string> => {
      const found = skills.find((item) => item.name === name)
      if (!found) throw new Error(`No skill named ${name}. Skills: ${skills.map((item) => item.name).join(', ') || 'none'}`)
      if (!file && found.overview) return found.overview()
      return readFile(await inside(found.dir, file ?? 'SKILL.md'), 'utf8')
    }
  })
  const save_skill = tool({
    description: 'Save a skill for later chats. Load the skill create-skill first. The user reads the text and approves it.',
    inputSchema: z.object({
      name: z.string().regex(SKILL_NAME, 'Use lowercase letters, numbers and hyphens, such as meeting-notes.').max(64),
      description: z.string().min(1).max(1024).describe('What it does and when to use it'),
      instructions: z.string().min(1).max(30_000).describe('The steps and rules, in Markdown'),
      replace: z.boolean().optional().describe("Replaces the user's skill with this name")
    }),
    execute: async ({ name, description, instructions, replace }: { name: string; description: string; instructions: string; replace?: boolean }) => {
      const text = `---\n${stringify({ name, description }, { lineWidth: 0 })}---\n\n${instructions.trim()}\n`
      await saveSkill(replace ? name : undefined, text)
      return `Saved. The user can use it from the next message on by typing /${name}, and edit it on the Skills page.`
    }
  })
  // Always listed, so skills added during a chat do not change the chat's tools.
  const tools: ToolSet = { remember, skill, save_skill }
  return { context, tools }
}

// Managing the user's own skills and memory from the app's Settings.

export async function userSkills(): Promise<{ folder: string; name: string; description: string }[]> {
  return (await skillsIn(skillsDir()))
    .map(({ name, description, dir }) => ({ folder: basename(dir), name, description }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function skillFolder(folder: string): string {
  if (!SKILL_NAME.test(folder)) throw new Error('Not a skill folder')
  return join(skillsDir(), folder)
}

export const readSkill = (folder: string): Promise<string> => readFile(join(skillFolder(folder), 'SKILL.md'), 'utf8')

// Saves a skill. A new one (no folder) gets a folder named after the name in its front matter.
export async function saveSkill(folder: string | undefined, text: string): Promise<void> {
  const field = frontMatter(text)
  const name = field('name')
  if (!field('description')) throw new Error('Add a description: line, so the agent knows when to use the skill.')
  if (!folder) {
    if (!SKILL_NAME.test(name)) throw new Error('The name: line needs lowercase letters, numbers and hyphens, for example meeting-notes.')
    folder = name
    if ((await readdir(skillsDir()).catch((): string[] => [])).includes(folder)) throw new Error(`A skill named ${folder} already exists.`)
  }
  await mkdir(skillFolder(folder), { recursive: true })
  await writeFile(join(skillFolder(folder), 'SKILL.md'), text, 'utf8')
}

// To the recycle bin, so a deleted skill can be restored.
export const deleteSkill = (folder: string): Promise<void> => shell.trashItem(skillFolder(folder))

export const readMemory = (): Promise<string> => read(memoryFile())

export async function saveMemory(text: string): Promise<void> {
  await mkdir(app.getPath('userData'), { recursive: true })
  writeSafely(memoryFile(), text.trim() ? text.trimEnd() + '\n' : '')
}
