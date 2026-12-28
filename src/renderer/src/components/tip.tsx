import type { ReactElement, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// The app's hover hint, in place of the browser's own title tooltip. No label: no tooltip.
// A disabled button gets no pointer events, so wrap it in a span to keep its hint. So does a trigger that
// styles on its own data-state (tabs, collapsibles): the tooltip's data-state would replace it.
export function Tip({
  label,
  side,
  delay,
  children
}: {
  label: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  delay?: number
  children: ReactElement
}) {
  if (!label) return children
  return (
    <Tooltip delayDuration={delay}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className="whitespace-pre-line [overflow-wrap:anywhere]">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
