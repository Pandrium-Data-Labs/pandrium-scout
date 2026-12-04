import { cn } from '@/lib/utils'

/** "(beta)" shown next to the Scout name. */
export function BetaBadge({ className }: { className?: string }) {
  return (
    <span className={cn('font-sans text-[11px] leading-none font-medium tracking-wide text-muted-foreground', className)}>
      (beta)
    </span>
  )
}
