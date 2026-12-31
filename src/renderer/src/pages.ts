import { getDocument } from 'unpdf/pdfjs'

// Draws pages of a PDF, for src/main/pages.ts. Large enough to read a scanned letter, and no larger than models take.
const EDGE = 1568

Object.assign(window, {
  draw: async (base64: string, numbers: number[]): Promise<string[]> => {
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const pdf = await getDocument({ data }).promise
    const images: string[] = []
    for (const number of numbers) {
      const page = await pdf.getPage(number)
      const { width, height } = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: EDGE / Math.max(width, height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise
      images.push(canvas.toDataURL('image/jpeg', 0.85))
      page.cleanup()
    }
    return images
  }
})
