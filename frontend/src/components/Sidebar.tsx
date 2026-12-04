import { MessageSquare, Moon, PanelLeftClose, Plus, Sun, Trash2 } from 'lucide-react'

import { BetaBadge } from '@/components/BetaBadge'
import { Button } from '@/components/ui/button'
import type { ChatSummary } from '@/lib/api'
import type { Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { APP_VERSION } from '@/version'

interface Props {
  chats: ChatSummary[]
  activeId: string
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onCollapse?: () => void
  theme: Theme
  onToggleTheme: () => void
}

function ago(ts: number): string {
  const s = Date.now() / 1000 - ts
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return `${Math.floor(s / 3600)} h ago`
}

export function Sidebar({ chats, activeId, onSelect, onNew, onDelete, onCollapse, theme, onToggleTheme }: Props) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center justify-between gap-2 px-3 py-3">
        <a href="/" className="flex flex-col">
          <span className="flex items-center gap-1.5">
            <img src="/scout-logo.svg" alt="" className="size-7 rounded-md" />
            <span className="font-display text-lg leading-none font-bold">Scout</span>
          </span>
          <BetaBadge className="-mt-1 self-end text-[10px]" />
        </a>
        {onCollapse && (
          <Button variant="ghost" size="icon-sm" onClick={onCollapse} aria-label="Collapse sidebar" title="Collapse sidebar">
            <PanelLeftClose />
          </Button>
        )}
      </div>

      <div className="px-3">
        <Button variant="outline" className="w-full justify-start gap-2" onClick={onNew}>
          <Plus /> New chat
        </Button>
      </div>

      <nav className="mt-4 flex-1 overflow-y-auto px-2" aria-label="Chats">
        <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Recent</p>
        {chats.length === 0 && <p className="px-2 py-2 text-sm text-muted-foreground">No chats yet.</p>}
        <ul className="space-y-0.5">
          {chats.map(c => (
            <li key={c.id} className="group/item relative">
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-md px-2 py-2.5 pr-9 text-left text-sm transition-colors hover:bg-sidebar-accent md:py-2',
                  c.id === activeId && 'bg-sidebar-accent font-medium',
                )}
              >
                <MessageSquare className="mt-0.5 size-4 shrink-0 opacity-60" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{c.title}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{ago(c.updated_at)}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Delete "${c.title}"? This cannot be undone.`)) onDelete(c.id)
                }}
                // Hover-to-reveal on desktop; always visible on touch screens (they have no hover)
                className="absolute top-1.5 right-1 rounded p-1.5 text-muted-foreground opacity-0 hover:bg-background hover:text-destructive focus:opacity-100 group-hover/item:opacity-100 [@media(hover:none)]:opacity-100"
                aria-label={`Delete chat ${c.title}`}
                title="Delete chat"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
        <span>
          by Team Pandrium
          <span className="ml-1.5 font-mono text-[11px] opacity-70">{APP_VERSION}</span>
        </span>
        <Button variant="ghost" size="icon-sm" onClick={onToggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
          {theme === 'dark' ? <Sun /> : <Moon />}
        </Button>
      </div>
    </div>
  )
}
