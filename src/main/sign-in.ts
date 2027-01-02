import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

// Signing in to a model provider in the user's own browser, which then comes back to a small listener here.
const SIGN_IN_TIME = 10 * 60_000

let stopWaiting: ((reason: Error) => void) | undefined
export const cancelSignIn = (): void => stopWaiting?.(new Error('The sign-in was cancelled.'))

type SignIn = {
  // Opens the browser. origin: where the listener is, such as http://127.0.0.1:50123.
  start: (origin: string) => Promise<void>
  // Whether a request is the answer to this sign-in. Anything else on this computer can call the listener too.
  isOurs: (url: URL) => boolean
  // Takes what the answer brings. The sign-in is done when this is.
  finish: (url: URL) => Promise<void>
}
export async function signInWithBrowser({ start, isOurs, finish }: SignIn): Promise<void> {
  cancelSignIn()
  let server: Server | undefined
  let timer: NodeJS.Timeout | undefined
  let stop: typeof stopWaiting
  try {
    await new Promise<void>((done, fail) => {
      stopWaiting = stop = fail
      timer = setTimeout(() => fail(new Error('The sign-in took too long. Try again.')), SIGN_IN_TIME)
      let used = false
      let origin = ''
      server = createServer((request, response) => {
        const page = (text: string): void =>
          void response
            .writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
            .end(`<!doctype html><title>Gareel</title><p style="font:16px system-ui;margin:3rem">${text}</p>`)
        const url = new URL(request.url ?? '/', origin)
        if (used || !isOurs(url)) return page('This sign-in is unknown or has expired.')
        used = true
        finish(url).then(
          () => (page('Signed in. You can close this tab and go back to Gareel.'), done()),
          (error) => (page('The sign-in failed. Go back to Gareel to see why.'), fail(error))
        )
      })
      server.once('error', fail)
      server.listen(0, '127.0.0.1', () => {
        origin = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
        start(origin).catch(fail)
      })
    })
  } finally {
    clearTimeout(timer)
    // A newer sign-in can have taken its place.
    if (stopWaiting === stop) stopWaiting = undefined
    server?.close()
  }
}
