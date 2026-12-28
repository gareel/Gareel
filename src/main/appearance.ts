import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, nativeTheme } from 'electron'
import { writeSafely } from './save'

// Light/dark mode and accent colour. The mode is applied here, so the page's
// prefers-color-scheme and the window buttons follow it; the page applies the accent.
export type Appearance = { mode: 'system' | 'light' | 'dark'; accent: 'amber' | 'blue' }

const file = (): string => join(app.getPath('userData'), 'appearance.json')

export function loadAppearance(): Appearance {
  const saved = existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {}
  return {
    mode: ['light', 'dark'].includes(saved.mode) ? saved.mode : 'system',
    accent: saved.accent === 'blue' ? 'blue' : 'amber'
  }
}

export function saveAppearance(input: Partial<Appearance>): Appearance {
  const appearance = loadAppearance()
  if (input.mode === 'system' || input.mode === 'light' || input.mode === 'dark') appearance.mode = input.mode
  if (input.accent === 'amber' || input.accent === 'blue') appearance.accent = input.accent
  writeSafely(file(), JSON.stringify(appearance, null, 2))
  nativeTheme.themeSource = appearance.mode
  return appearance
}
