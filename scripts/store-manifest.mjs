import { readFile, writeFile } from 'node:fs/promises'

// electron-builder calls this with the manifest of the Microsoft Store package, before it packs it.
export default async function storeManifest(path) {
  const replace = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`The Store manifest has no ${from}`)
    return text.replace(from, to)
  }
  let manifest = await readFile(path, 'utf8')
  // The Store takes no version that starts with 0, so its first number is one higher: 0.4.0 becomes 1.4.0.0.
  const [, major] = manifest.match(/\sVersion="(\d+)\./)
  manifest = replace(manifest, ` Version="${major}.`, ` Version="${Number(major) + 1}.`)
  await writeFile(path, manifest)
}
