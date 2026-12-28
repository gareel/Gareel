import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

// Gareel was called Harness, and its data folder and browser session carried that name.
// Move both once, so chats, settings, keys and browser sign-ins carry over.
// Runs before anything reads the data folder.
export function moveOldData(): void {
  // A data folder given on the command line is used as it is.
  if (!app.commandLine.hasSwitch('user-data-dir')) {
    const now = app.getPath('userData')
    const old = join(app.getPath('appData'), 'harness')
    // Electron may already have made the new folder, still empty.
    const fresh = !existsSync(now) || readdirSync(now).length === 0
    if (existsSync(old) && fresh) {
      try {
        if (existsSync(now)) rmdirSync(now)
        renameSync(old, now)
      } catch {
        // A copy from before the rename is still running on it: use the old folder this time.
        app.setPath('userData', old)
      }
    }
  }
  const sessions = join(app.getPath('userData'), 'Partitions')
  if (existsSync(join(sessions, 'harness-browser')) && !existsSync(join(sessions, 'gareel-browser'))) {
    try {
      renameSync(join(sessions, 'harness-browser'), join(sessions, 'gareel-browser'))
    } catch {
      // The browser pane then starts signed out.
    }
  }
}
