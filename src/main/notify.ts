import { app, Notification, type BrowserWindow } from 'electron'
import type { Chat } from './chats'

// A Windows notification when a reply ends while Gareel is not in front: finished, failed, paused or waiting for the user.
// It shows the chat's title but not the reply, since a notification can show on a locked screen.

let window: BrowserWindow | null = null
// One per chat. Kept here, because a notification nothing refers to loses its click.
const shown = new Map<string, Notification>()

function clear(): void {
  for (const notification of shown.values()) notification.close()
  shown.clear()
}

export function attachNotifications(main: BrowserWindow): void {
  window = main
  // Back in Gareel, the sidebar shows the same.
  main.on('focus', clear)
  app.on('will-quit', clear)
}

export function endedText(chat: Chat, error?: string): string {
  const last = chat.messages.at(-1)
  if (error) return 'Stopped with an error.'
  if (last?.parts?.some((part: any) => part.state === 'approval-requested')) return 'Needs your approval.'
  if (last?.metadata?.state === 'limit') return 'Paused after many steps. Open it to continue.'
  return 'Finished.'
}

export function notifyEnded(chat: Chat, error?: string): void {
  if (!window || window.isDestroyed() || !Notification.isSupported()) return
  // A minimised window can still count as focused.
  if (window.isFocused() && !window.isMinimized()) return
  const main = window
  shown.get(chat.id)?.close()
  const notification = new Notification({ title: chat.title, body: endedText(chat, error) })
  notification.on('click', () => {
    if (main.isDestroyed()) return
    if (main.isMinimized()) main.restore()
    main.show()
    main.focus()
    // The page opens the chat; App.tsx listens for this.
    void main.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('open-chat', { detail: ${JSON.stringify(chat.id)} }))`)
  })
  shown.set(chat.id, notification)
  notification.show()
}
