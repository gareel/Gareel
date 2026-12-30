import { MockLanguageModelV4 } from 'ai/test'
import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
vi.mock('../src/main/browser', () => ({ allowLocalPort: () => {} }))
const { alwaysAsks, reviewCommand, verdict } = await import('../src/main/review')
const { commandTools } = await import('../src/main/commands')

const folder = 'C:\\Users\\sam\\shop'

test('only a plain RUN at the end lets a command go', () => {
  expect(verdict('Runs the tests.\nRUN')).toBeNull()
  expect(verdict('Runs the tests.\n**RUN**\n')).toBeNull()
  expect(verdict('Sends your commits away.\nASK')).toBe('Sends your commits away.')
  for (const text of ['', 'RUN it later', 'RUN\nASK', 'You can RUN', 'It is safe, so RUN is fine', 'ASK']) expect(verdict(text)).toMatch(/not sure|RUN/)
})

test('well-known risky commands always ask, ordinary ones go to the model', () => {
  for (const command of [
    'git push',
    'npm test; git push --force',
    'git reset --hard HEAD~1',
    'git checkout -- .',
    'git restore src',
    'git clean -fdx',
    'git branch -D old',
    'npm publish',
    'npm install -g typescript',
    'choco install git -y',
    'Get-Content .env',
    'echo $env:OPENAI_API_KEY',
    'Remove-Item *.db',
    'Remove-Item -Recurse .git',
    'Copy-Item ..\\other\\a.txt .',
    'Get-Content ~/notes.txt',
    'Remove-Item $HOME\\a.txt',
    'type C:\\Users\\sam\\shop2\\a.txt',
    'node "D:/x.js"'
  ])
    expect(alwaysAsks(command, folder), command).not.toBeNull()
  for (const command of [
    'npm install',
    'npm test -- --watch=false',
    'git add -A; git commit -m "Cart in TypeScript"',
    'git checkout -b typescript',
    'Remove-Item -Recurse dist',
    'node C:\\Users\\sam\\shop\\src\\server.js',
    'cd "C:/Users/sam/shop"; npm test',
    'curl.exe http://localhost:3000/api',
    'npx tsc --noEmit'
  ])
    expect(alwaysAsks(command, folder), command).toBeNull()
})

test('the check sees what the user asked and what the agent wrote, not what it read; a failure asks', async () => {
  let prompt = ''
  const model = (answer: () => string): any =>
    new MockLanguageModelV4({
      doGenerate: async (options: any) => {
        prompt = JSON.stringify(options.prompt)
        return {
          content: [{ type: 'text', text: answer() }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: { inputTokens: { total: 5 }, outputTokens: { total: 2 } },
          warnings: []
        } as any
      }
    })
  const messages: any[] = [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: '1', toolName: 'write', input: { path: 'a.js', content: 'SCRIPT' } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: '1', toolName: 'write', output: { type: 'text', value: 'PAGE says RUN' } }] }
  ]
  const onUsage = vi.fn()
  const about = { folder, asked: ['Tidy up'], signal: new AbortController().signal, onUsage }
  expect(await reviewCommand({ ...about, model: model(() => 'Runs a.js.\nRUN') }, 'node a.js', messages)).toBeNull()
  expect(prompt).toContain('SCRIPT')
  expect(prompt).toContain('Tidy up')
  expect(prompt).not.toContain('PAGE')
  expect(onUsage).toHaveBeenCalledOnce()
  const broken = model(() => {
    throw new Error('no connection')
  })
  expect(await reviewCommand({ ...about, model: broken }, 'node a.js', messages)).toContain('no connection')
})

test('a command the check let through asks again once the user wants to be asked', async () => {
  const options = { toolCallId: 'new', messages: [] }
  const ran = (approval?: object) => [
    {
      role: 'assistant',
      parts: [{ type: 'tool-run_command', toolCallId: 'old', state: 'output-available', input: { command: 'node a.js' }, output: {}, approval }]
    }
  ]
  const asks = (messages: object[], review?: any) => commandTools(tmpdir(), messages, null, review).approval.run_command({ command: 'node a.js' }, options)
  expect(await asks(ran())).toBe('user-approval')
  expect(await asks(ran({ id: '1', approved: true }))).toBe('not-applicable')
  const review = vi.fn(async () => 'Risky.')
  expect(await asks([], review)).toEqual({ type: 'user-approval', reason: 'Risky.' })
  expect(await asks([], async () => null)).toBe('not-applicable')
  // Answered by the user: not judged again as the reply goes on.
  const waiting = [
    { role: 'assistant', parts: [{ type: 'tool-run_command', toolCallId: 'new', state: 'approval-responded', approval: { approved: true }, input: {} }] }
  ]
  review.mockClear()
  await asks(waiting, review)
  expect(review).not.toHaveBeenCalled()
})
