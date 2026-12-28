// Downloads the Python libraries run_python offers, so Python runs without a network.
// Pyodide's own builds come from its official CDN; openpyxl, which pandas needs for Excel, from PyPI.
// Every file is checked against a published SHA-256 and refused if it differs.
// Files already present and correct are kept. Output: resources/python/.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pyodide = join(root, 'node_modules', 'pyodide')
const out = join(root, 'resources', 'python')
const { version } = JSON.parse(readFileSync(join(pyodide, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(pyodide, 'pyodide-lock.json'), 'utf8'))

// What the tool promises the model; their dependencies come along.
const WANTED = ['numpy', 'pandas', 'matplotlib']
// Pure-Python wheels from PyPI, pinned, with PyPI's SHA-256.
const PYPI = [
  { name: 'openpyxl', version: '3.1.5' },
  { name: 'et-xmlfile', version: '2.0.0' }
]

const sha256 = (data) => createHash('sha256').update(data).digest('hex')

async function download(url, expected, file) {
  const target = join(out, file)
  if (existsSync(target) && sha256(readFileSync(target)) === expected) return 'kept'
  const response = await fetch(url, { headers: { 'user-agent': 'Gareel' } })
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (sha256(data) !== expected) throw new Error(`${file}: checksum does not match, refused`)
  writeFileSync(target, data)
  return 'downloaded'
}

const needed = new Set()
const add = (name) => {
  const key = name.toLowerCase()
  if (needed.has(key)) return
  const item = lock.packages[key]
  if (!item) throw new Error(`${name} is not in Pyodide ${version}`)
  needed.add(key)
  for (const dependency of item.depends ?? []) add(dependency)
}
WANTED.forEach(add)

mkdirSync(out, { recursive: true })
const cdn = `https://cdn.jsdelivr.net/pyodide/v${version}/full/`
const files = []
for (const key of needed) {
  const { file_name, sha256: expected } = lock.packages[key]
  console.log(`${await download(cdn + file_name, expected, file_name)} ${file_name}`)
  files.push(file_name)
}
for (const { name, version: pinned } of PYPI) {
  const info = await (await fetch(`https://pypi.org/pypi/${name}/${pinned}/json`, { headers: { 'user-agent': 'Gareel' } })).json()
  const wheel = info.urls.find((item) => item.packagetype === 'bdist_wheel' && item.filename.endsWith('-none-any.whl'))
  if (!wheel) throw new Error(`No pure-Python wheel for ${name} ${pinned}`)
  console.log(`${await download(wheel.url, wheel.digests.sha256, wheel.filename)} ${wheel.filename}`)
  files.push(wheel.filename)
}
// The list the sandbox loads from, so it never has to look anything up.
writeFileSync(join(out, 'files.json'), JSON.stringify({ pyodide: version, files }, null, 2))
