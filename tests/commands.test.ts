import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'

const open = new Set<number>()
vi.mock('../src/main/browser', () => ({ allowLocalPort: (port: number, allow: boolean) => void (allow ? open.add(port) : open.delete(port)) }))
const { commandTools } = await import('../src/main/commands')

test('a second server that fails on the same port leaves the first one open to the agent', async () => {
  const { run_command, stop_process } = commandTools(tmpdir(), [], null).tools as any
  const start = (code: string) => run_command.execute({ command: `node -e "${code}"`, background: true, port: 4999 }, {})
  const first = await start('setTimeout(Date, 60000)')
  try {
    expect((await start('process.exit(1)')).message).toContain('exited with code 1')
    expect(open.has(4999)).toBe(true)
  } finally {
    await stop_process.execute({ id: first.id })
  }
  expect(open.has(4999)).toBe(false)
}, 30_000)
