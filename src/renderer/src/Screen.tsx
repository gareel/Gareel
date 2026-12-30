import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// A full screen in the main area, in place of the chat: Models, Connectors, Skills, Memory, Settings.
// All share one width and position, so the title stays put when moving between them.
export function Screen({ open, children }: { open: boolean; children: React.ReactNode }) {
  if (!open) return null
  return (
    // The scrollbar has its own space, on both sides to keep the page centred, so nothing moves when it appears.
    <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges]">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 content-start gap-5 px-6 pb-10 pt-4">{children}</div>
    </div>
  )
}

export const ScreenHeader = ({ children }: { children: React.ReactNode }) => <div className="grid gap-1">{children}</div>

// As tall as a button, so a page with one beside its title does not sit lower than the others.
export const ScreenTitle = ({ children }: { children: React.ReactNode }) => <h1 className="text-xl leading-8 font-semibold">{children}</h1>

export const ScreenFooter = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}>{children}</div>
)

// A screen in sections: a nav on the left (on top on a narrow window) and the chosen section beside it, under its name, as in Settings.
export function ScreenSections<T extends string>({
  sections,
  value,
  onChange,
  children
}: {
  sections: readonly { value: T; label: string; icon: React.ComponentType }[]
  value: T
  onChange: (value: T) => void
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-6 md:flex-row md:gap-10">
      <nav className="flex flex-wrap gap-1 md:w-44 md:shrink-0 md:flex-col">
        {sections.map(({ value: each, label, icon: Icon }) => (
          <Button
            key={each}
            variant="ghost"
            aria-current={value === each ? 'page' : undefined}
            onClick={() => onChange(each)}
            className={cn('justify-start', value === each && 'bg-accent text-accent-foreground')}
          >
            <Icon />
            {label}
          </Button>
        ))}
      </nav>
      <div className="grid min-w-0 flex-1 content-start gap-3">
        <h2 className="text-base font-semibold">{sections.find((section) => section.value === value)?.label}</h2>
        {children}
      </div>
    </div>
  )
}
