// Collects the licences of everything the installer contains into resources/THIRD-PARTY-LICENSES.txt.
// Runs after the build, which lists the packages that went into the app's own code (build.license in electron.vite.config.ts).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...path) => readFileSync(join(root, ...path), 'utf8')
const found = new Map()

function add(folder) {
  const { name, version, license, author, repository } = JSON.parse(read(folder, 'package.json'))
  if (found.has(`${name}@${version}`)) return
  const files = readdirSync(join(root, folder)).filter((file) => /^(licen[sc]e|copying|notice)/i.test(file))
  let text = files.map((file) => read(folder, file).trim()).join('\n\n')
  // Some packages keep it in their README, and a few only name it.
  if (!text && existsSync(join(root, folder, 'README.md')))
    text =
      read(folder, 'README.md')
        .split(/^#+ *licen[sc]e.*$/im)[1]
        ?.trim() ?? ''
  if (!text) {
    const by = typeof author === 'string' ? author : author?.name
    text = `This package comes without its licence text.${by ? ` Author: ${by}.` : ''} The text: https://spdx.org/licenses/${license}.html`
  }
  const source = String(repository?.url ?? repository ?? '').replace(/^git\+/, '')
  found.set(`${name}@${version}`, `${name} ${version} (${license})${source ? `\n${source}` : ''}\n\n${text}`)
}

// The packages that stay files of their own.
for (const [folder, item] of Object.entries(JSON.parse(read('package-lock.json')).packages))
  if (folder && !item.dev && existsSync(join(root, folder))) add(folder)
// What the build put in the main process and in the window, and what it takes in without listing: fonts, and components copied into src.
const bundled = ['main', 'renderer'].flatMap((part) => {
  const list = JSON.parse(read('out', part, '.vite', 'license.json'))
  if (!list.length) throw new Error(`The build listed no packages for ${part}.`)
  return list
})
const names = ['@fontsource-variable/ibm-plex-sans', '@fontsource/ibm-plex-mono', 'shadcn', 'tailwindcss', 'tw-animate-css', 'katex']
for (const { name, version, identifier, text } of bundled)
  if (!found.has(`${name}@${version}`))
    found.set(`${name}@${version}`, `${name} ${version} (${identifier})\n\n${text || `The text: https://spdx.org/licenses/${identifier}.html`}`)
for (const name of names) add(`node_modules/${name}`)

const line = `\n\n${'-'.repeat(80)}\n\n`
const pyodide = JSON.parse(read('node_modules', 'pyodide', 'package.json')).version
const intro = `Gareel contains the software below, each under its own licence. Gareel itself is under Apache 2.0.

Electron and Chromium: see LICENSE.electron.txt and LICENSES.chromium.html in this folder.
AI Elements: components in Gareel are based on it. Copyright 2023 Vercel, Inc., Apache 2.0. https://github.com/vercel/ai-elements
Pyodide ${pyodide}: Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/. Its source code: https://github.com/pyodide/pyodide/tree/${pyodide}
Python, part of Pyodide: Copyright Python Software Foundation, under the PSF License, https://docs.python.org/3/license.html
ripgrep, the search program in @vscode/ripgrep: Copyright (c) 2015 Andrew Gallant, MIT License, https://github.com/BurntSushi/ripgrep/blob/master/LICENSE-MIT
PCRE2, part of ripgrep: Copyright University of Cambridge and others, BSD licence, https://github.com/PCRE2Project/pcre2/blob/master/LICENCE.md
Python packages (resources/python): each .whl file is a zip file with its own licence inside.`
const parts = [...found.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text)
writeFileSync(join(root, 'resources', 'THIRD-PARTY-LICENSES.txt'), [intro, ...parts].join(line).replace(/\r\n/g, '\n') + '\n')
console.log(`Licences of ${parts.length} packages collected.`)
