import './index.css'
// Formulas in replies (KaTeX) need their stylesheet; without it the formula shows twice and unstyled.
import 'katex/dist/katex.min.css'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import App from './App'
import { startAccent } from './api'
import { ErrorBoundary } from './ErrorScreen'

// Follow the system's light or dark setting.
const dark = matchMedia('(prefers-color-scheme: dark)')
const applyTheme = (): void => void document.documentElement.classList.toggle('dark', dark.matches)
dark.addEventListener('change', applyTheme)
applyTheme()
// The accent too, before the first render; App keeps it in step after that.
document.documentElement.dataset.accent = startAccent

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <TooltipProvider>
      <App />
    </TooltipProvider>
  </ErrorBoundary>
)
