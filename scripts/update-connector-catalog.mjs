// Refreshes the Suggested connectors from Docker's MCP catalog (github.com/docker/mcp-registry, MIT licence).
// Docker's team reviews every entry. We keep only hosted (remote) servers that Gareel can connect to,
// and write them to src/renderer/src/connector-catalog.json. Run it before a release: npm run update-connectors
import { writeFileSync } from 'node:fs'
import { parse } from 'yaml'

const repo = 'docker/mcp-registry'
const headers = { 'user-agent': 'Gareel' }
const out = new URL('../src/renderer/src/connector-catalog.json', import.meta.url)

const get = async (url) => {
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error(`${response.status} for ${url}`)
  return response
}

const tree = await (await get(`https://api.github.com/repos/${repo}/git/trees/main?recursive=1`)).json()
const commit = (await (await get(`https://api.github.com/repos/${repo}/commits/main`)).json()).sha
const files = tree.tree.map((item) => item.path).filter((path) => /^servers\/[^/]+\/server\.yaml$/.test(path))

const entries = []
const skipped = []
for (let i = 0; i < files.length; i += 16) {
  const batch = await Promise.all(
    files.slice(i, i + 16).map(async (path) => parse(await (await get(`https://raw.githubusercontent.com/${repo}/${commit}/${path}`)).text()))
  )
  for (const server of batch) {
    if (server?.type !== 'remote' || !server.remote?.url) continue
    const transport = server.remote.transport_type === 'sse' ? 'sse' : 'http'
    const required = Object.entries(server.remote.headers ?? {}).filter(([, value]) => String(value).includes('${'))
    // Gareel's key field sends "Authorization: Bearer <key>"; other header schemes can't be filled in yet.
    const bearerOnly = required.every(([name, value]) => name.toLowerCase() === 'authorization' && /^Bearer \$\{[^}]+\}$/.test(String(value)))
    if (!bearerOnly || required.length > 1) {
      skipped.push(server.name)
      continue
    }
    entries.push({
      id: server.name,
      name: server.about?.title ?? server.name,
      description: server.about?.description ?? '',
      category: server.meta?.category ?? 'other',
      url: server.remote.url,
      transport,
      signIn: server.oauth?.length ? 'browser' : required.length ? 'key' : 'none',
      icon: server.about?.icon ?? ''
    })
  }
}

// Docker reviews entries when they are added, but services move. Test each address now and keep the ones that answer.
// A server is alive when it answers an MCP request, or asks for a sign-in or key (401/403).
const alive = (status) => status < 300 || status === 401 || status === 403
const initialize = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Gareel', version: '0' } }
})
async function probe(url, transport) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response =
      transport === 'http'
        ? await fetch(url, {
            method: 'POST',
            signal: controller.signal,
            headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
            body: initialize
          })
        : await fetch(url, { signal: controller.signal, headers: { ...headers, accept: 'text/event-stream' } })
    await response.body?.cancel()
    return alive(response.status)
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
const checked = []
const dead = []
for (let i = 0; i < entries.length; i += 8) {
  await Promise.all(
    entries.slice(i, i + 8).map(async (entry) => {
      // Many services moved from the older SSE address (/sse) to Streamable HTTP (/mcp): prefer the newer one when it answers.
      const moved = entry.transport === 'sse' ? entry.url.replace(/\/sse\/?$/, '/mcp') : null
      if (moved && moved !== entry.url && (await probe(moved, 'http'))) return checked.push({ ...entry, url: moved, transport: 'http' })
      if (entry.transport === 'sse' && (await probe(entry.url, 'http'))) return checked.push({ ...entry, transport: 'http' })
      if (await probe(entry.url, entry.transport)) return checked.push(entry)
      dead.push(entry.id)
    })
  )
}
entries.length = 0
entries.push(...checked)
// Logos are bundled as small images, so the app never asks a third party for them while you use it.
async function logo(url) {
  if (!url) return ''
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) })
    const type = response.headers.get('content-type') ?? ''
    const data = Buffer.from(await response.arrayBuffer())
    if (!response.ok || !type.startsWith('image/') || data.length > 40000) return ''
    return `data:${type.split(';')[0]};base64,${data.toString('base64')}`
  } catch {
    return ''
  }
}
for (let i = 0; i < entries.length; i += 8) await Promise.all(entries.slice(i, i + 8).map(async (entry) => (entry.icon = await logo(entry.icon))))
console.log(
  `without a logo: ${
    entries
      .filter((entry) => !entry.icon)
      .map((entry) => entry.id)
      .join(', ') || 'none'
  }`
)

// Best-known services first, in this order; the rest follow alphabetically.
const featured = [
  'notion-remote',
  'linear',
  'atlassian-remote',
  'asana',
  'monday',
  'miro-remote',
  'granola-remote',
  'hubspot',
  'stripe-remote',
  'paypal',
  'sentry-remote',
  'webflow-remote',
  'wix',
  'hugging-face',
  'microsoft-learn'
]
const rank = (entry) => (featured.includes(entry.id) ? featured.indexOf(entry.id) : featured.length)
entries.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
const missing = featured.filter((id) => !entries.some((entry) => entry.id === id))
if (missing.length) console.log(`featured but not in the catalog: ${missing.join(', ')}`)
console.log(`not answering, left out: ${dead.join(', ') || 'none'}`)
// The MIT licence asks for its notice to travel with copies, so it goes in the file itself.
const license = await (await get(`https://raw.githubusercontent.com/${repo}/${commit}/LICENSE`)).text()
const catalog = { source: `https://github.com/${repo}/tree/${commit}`, updated: new Date().toISOString().slice(0, 10), license, connectors: entries }
writeFileSync(out, JSON.stringify(catalog, null, 2) + '\n')
console.log(`${entries.length} connectors written; skipped (unsupported key header): ${skipped.join(', ') || 'none'}`)
