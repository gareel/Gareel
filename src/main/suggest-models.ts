import { execFile } from 'node:child_process'
import { cpus, totalmem } from 'node:os'
import { promisify } from 'node:util'

// A few models in Ollama that can use tools and see images, for someone who knows no names. Small to large, with the
// size of the download in GB. Look at this list with each release: https://ollama.com/search?c=tools
const MODELS = [
  { model: 'qwen3.5:2b', size: 2.7, good: 'Simple questions' },
  { model: 'qwen3.5:4b', size: 3.3, good: 'Everyday questions' },
  { model: 'qwen3.5:9b', size: 6.6, good: 'Longer tasks' },
  { model: 'qwen3.8:27b', size: 17.7, good: 'Hard tasks' }
]

// fast: fits on the graphics card. slow: the processor does part of the work, or all of it.
type Fit = 'fast' | 'slow' | 'too large'
export type Suggestion = (typeof MODELS)[number] & { fit: Fit; best: boolean }

// Both in GB. card is 0 when there is none, or when it cannot be read.
export function suggest(memory: number, card: number): Suggestion[] {
  const list = MODELS.map((item) => {
    // Measured: with Gareel's context window a model takes up to 1 GB more than its download.
    const needs = item.size + 1
    // Windows and other programs use some of the card, and about half of the memory.
    const fit: Fit = needs <= card * 0.8 ? 'fast' : needs <= card * 0.8 + memory * 0.5 ? 'slow' : 'too large'
    return { ...item, fit }
  })
  const best = list.findLast((item) => item.fit === 'fast') ?? list.find((item) => item.fit === 'slow')
  return list.map((item) => ({ ...item, best: item === best }))
}

// The graphics card with the most memory, from what the drivers wrote in the registry: a name and a size in bytes per card.
export function largestCard(names: string, sizes: string): { name: string; memory: number } | null {
  const values = (text: string): Map<string, string> =>
    new Map([...text.matchAll(/^(HKEY\S+)\r?\n\s+\S+\s+REG_\w+\s+(.+?)\r?$/gm)].map(([, card, value]) => [card, value]))
  const memory = values(sizes)
  const cards = [...values(names)].map(([card, name]) => ({ name, memory: Number(memory.get(card) ?? 0) || 0 }))
  return cards.sort((x, y) => y.memory - x.memory)[0] ?? null
}

const ADAPTERS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
// Some of the keys can be closed to the user. The rest is still printed.
const read = (value: string): Promise<string> =>
  promisify(execFile)('reg', ['query', ADAPTERS, '/s', '/v', value], { windowsHide: true, timeout: 3000 }).then(
    ({ stdout }) => stdout,
    (error) => String(error.stdout ?? '')
  )

// The part that tells one from another: "Ryzen 9 8945HS" of "AMD Ryzen 9 8945HS w/ Radeon 780M Graphics".
export const shortName = (name: string): string =>
  name
    .replace(/\((R|TM)\)/gi, '')
    .replace(/^(NVIDIA( GeForce)?|AMD|Intel)\s+/i, '')
    .replace(/\s+(w\/|with |CPU\b|GPU$|@|\d+-Core Processor).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()

export async function recommendModels(): Promise<{ computer: Record<string, string>; models: Suggestion[] }> {
  const card = largestCard(...(await Promise.all([read('DriverDesc'), read('HardwareInformation.qwMemorySize')])))
  const size = Math.round((card?.memory ?? 0) / 2 ** 30)
  return {
    computer: {
      // One without memory of its own uses that of the computer.
      ...(card && { GPU: shortName(card.name) }),
      ...(size && { VRAM: `${size} GB` }),
      CPU: shortName(cpus()[0]?.model ?? ''),
      // Windows reports a little less than what is built in.
      RAM: `${Math.ceil(totalmem() / 2 ** 30)} GB`
    },
    models: suggest(totalmem() / 1e9, (card?.memory ?? 0) / 1e9)
  }
}
