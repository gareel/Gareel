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
  // Without this, what Gareel and its commands save in AppData ends up in a private folder no other program sees:
  // a tool installed with npm, for example. Chats would also be deleted together with the app.
  manifest = replace(
    manifest,
    '<Package\n',
    '<Package\n   xmlns:desktop6="http://schemas.microsoft.com/appx/manifest/desktop/windows10/6"\n   IgnorableNamespaces="desktop6"\n'
  )
  manifest = replace(
    manifest,
    '</Properties>',
    `  <desktop6:RegistryWriteVirtualization>disabled</desktop6:RegistryWriteVirtualization>
    <desktop6:FileSystemWriteVirtualization>disabled</desktop6:FileSystemWriteVirtualization>
  </Properties>`
  )
  await writeFile(path, manifest)
}
