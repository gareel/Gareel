import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // Packages become part of the app's own code, only the parts it uses. The ones in dependencies stay files of their own.
  main: { build: { license: { fileName: '.vite/license.json' } } },
  renderer: {
    // The packages in the window with their licences, for scripts/licenses.mjs.
    build: {
      minify: true,
      license: { fileName: '.vite/license.json' },
      // The window, and the hidden page that draws pages of a PDF.
      rollupOptions: { input: [resolve('src/renderer/index.html'), resolve('src/renderer/pages.html')] }
    },
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    plugins: [react(), tailwindcss()]
  }
})
