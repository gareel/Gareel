import { beforeEach, expect, test, vi } from 'vitest'

const made: any[] = []
class Notification {
  static isSupported = () => true
  handlers: Record<string, () => void> = {}
  show = vi.fn()
  close = vi.fn()
  constructor(public options: { title: string; body: string }) {
    made.push(this)
  }
  on(event: string, handler: () => void) {
    this.handlers[event] = handler
  }
}
vi.mock('electron', () => ({ app: { on: () => {} }, Notification }))
const { attachNotifications, endedText, notifyEnded } = await import('../src/main/notify')

let focused = false
let minimized = false
let onFocus = () => {}
const window = {
  isDestroyed: () => false,
  isFocused: () => focused,
  isMinimized: () => minimized,
  restore: vi.fn(),
  show: vi.fn(),
  focus: vi.fn(),
  on: (_event: string, handler: () => void) => (onFocus = handler),
  webContents: { executeJavaScript: vi.fn(async () => {}) }
}
const chat = (last: object): any => ({
  id: 'c1',
  title: 'Invoices',
  messages: [
    { role: 'user', parts: [] },
    { role: 'assistant', parts: [], ...last }
  ]
})

beforeEach(() => {
  made.length = 0
  focused = false
  minimized = false
  attachNotifications(window as any)
})

test('says how the reply ended', () => {
  expect(endedText(chat({ metadata: { state: 'done' } }))).toBe('Finished.')
  expect(endedText(chat({ metadata: { state: 'limit' } }))).toContain('Paused')
  expect(endedText(chat({ parts: [{ type: 'text', text: 'x' }, { state: 'approval-requested' }] }))).toBe('Needs your approval.')
  expect(endedText(chat({}), 'secret detail')).toBe('Stopped with an error.')
})

test('stays quiet while Gareel is in front', () => {
  focused = true
  notifyEnded(chat({}))
  expect(made).toHaveLength(0)
  // Windows can still call a minimised window focused.
  minimized = true
  notifyEnded(chat({}))
  expect(made).toHaveLength(1)
})

test('one per chat, a click opens the chat, and coming back clears them', () => {
  notifyEnded(chat({}))
  notifyEnded(chat({}))
  expect(made).toHaveLength(2)
  expect(made[0].close).toHaveBeenCalled()
  expect(made[1].options.title).toBe('Invoices')
  minimized = true
  made[1].handlers.click()
  expect(window.restore).toHaveBeenCalled()
  expect(window.focus).toHaveBeenCalled()
  expect(window.webContents.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining('"c1"'))
  onFocus()
  expect(made[1].close).toHaveBeenCalled()
})
