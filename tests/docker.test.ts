import { expect, test } from 'vitest'
import { dockerRun, isImage } from '../src/main/docker'

test('image names, and never an option', () => {
  for (const name of ['node:24', 'python', 'ghcr.io/org/image:1.2', 'node@sha256:abc']) expect(isImage(name), name).toBe(true)
  for (const name of ['', '--privileged', '-v', 'node:24 --privileged', 'a;b']) expect(isImage(name), name).toBe(false)
})

test('only the project folder is shared, and a port only with this computer', () => {
  const args = dockerRun({ name: 'n', image: 'node:24', folder: 'C:\\work\\my app', command: 'npm test && echo "ok"', port: 5173 })
  expect(args.filter((_, at) => args[at - 1] === '--volume')).toEqual(['C:\\work\\my app:/work'])
  expect(args.filter((_, at) => args[at - 1] === '--publish')).toEqual(['127.0.0.1:5173:5173'])
  // The command is one argument after the image, so nothing in it reaches Docker.
  expect(args.slice(-3)).toEqual(['node:24', '-c', 'npm test && echo "ok"'])
})
