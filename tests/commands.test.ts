import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'

const open = new Set<number>()
vi.mock('../src/main/browser', () => ({ allowLocalPort: (port: number, allow: boolean) => void (allow ? open.add(port) : open.delete(port)) }))
const { commandTools } = await import('../src/main/commands')

test('a second server that fails on the same port leaves the first one open to the agent', async () => {
  const { run_command, stop_process } = commandTools(tmpdir(), [], null).tools as any
  const start = (code: string) => run_command.execute({ command: `node -e "${code}"`, background: true, port: 4999 }, {})
  const first = await start("require('http').createServer((q, s) => s.end()).listen(4999, () => console.log('up'))")
  try {
    expect((await start('process.exit(1)')).message).toContain('exited with code 1')
    expect(open.has(4999)).toBe(true)
  } finally {
    await stop_process.execute({ id: first.id })
  }
  expect(open.has(4999)).toBe(false)
}, 30_000)

test('a started server that nothing can reach is reported, whatever it prints', async () => {
  const { run_command, stop_process } = commandTools(tmpdir(), [], null).tools as any
  const start = async (code: string, port: number) => {
    const { id, message } = await run_command.execute({ command: `node -e "${code}"`, background: true, port }, {})
    await stop_process.execute({ id })
    return message
  }
  const page = "require('http').createServer((q, s) => s.end()).listen(4998, () => console.log('up'))"
  const empty = "require('net').createServer((s) => s.destroy()).listen(4997, () => console.log('up at http://localhost:4997'))"
  const [reached, wrongPort, silent] = await Promise.all([start(page, 4998), start(page.replace('4998', '4996'), 4995), start(empty, 4997)])
  expect(reached).toContain('Checked: the server answers on port 4998')
  expect(wrongPort).toContain('Nothing answers at http://localhost:4995')
  expect(silent).toContain('Nothing answers at http://localhost:4997')
}, 30_000)
