import { renameSync, rmSync, writeFileSync } from 'node:fs'

// Saves a file whole or not at all: the text goes to a temporary file first, which then takes the real file's place.
// Quitting, a crash or a power cut halfway leaves the previous version, never half a file.
export function writeSafely(path: string, text: string): void {
  const temporary = `${path}.tmp`
  try {
    writeFileSync(temporary, text, { flush: true })
    replace(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

// On Windows a virus scanner or backup program can hold a file for a moment, so replacing it is tried a few times.
function replace(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      return renameSync(from, to)
    } catch (error) {
      if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 20)
    }
  }
}
