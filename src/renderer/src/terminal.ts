import { Terminal, type ITerminalOptions } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

// xterm.js reads only hex and rgb colours; the theme's colours are oklch. A canvas turns any CSS colour into rgb.
function rgb(color: string): string {
  const context = document.createElement('canvas').getContext('2d')!
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

// A terminal in the look of the element it will be opened in.
export function makeTerminal(element: HTMLElement, options: ITerminalOptions): { terminal: Terminal; fit: FitAddon } {
  const style = getComputedStyle(element)
  const terminal = new Terminal({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono'),
    fontSize: 12,
    scrollback: 5000,
    // Programs choose colours for a dark terminal; this keeps them readable on a light one.
    minimumContrastRatio: 4.5,
    theme: {
      background: rgb(style.backgroundColor),
      foreground: rgb(style.color),
      cursor: rgb(style.color),
      cursorAccent: rgb(style.backgroundColor),
      selectionBackground: 'rgba(128, 128, 128, 0.4)'
    },
    ...options
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  return { terminal, fit }
}
