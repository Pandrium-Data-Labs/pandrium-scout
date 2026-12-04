import { AlertCircle, Globe, Loader2 } from 'lucide-react'

import { FileIcon } from '@/components/FileIcon'
import { Markdown } from '@/components/Markdown'
import type { AttachmentView, ChatMessage } from '@/lib/api'
import { linkCitations, splitSources } from '@/lib/citations'

interface Props {
  message: ChatMessage
  onOpenFile: (att: AttachmentView) => void
}

export function MessageView({ message, onOpenFile }: Props) {
  if (message.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-2">
        {message.attachments && message.attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
            {message.attachments.map(a => (
              <button
                key={a.id}
                type="button"
                onClick={() => onOpenFile(a)}
                className="flex max-w-60 items-center gap-2 rounded-xl border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-foreground/25 hover:bg-muted"
                title={`Open ${a.name}`}
              >
                <FileIcon kind={a.kind} className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{a.name}</span>
              </button>
            ))}
          </div>
        )}
        {message.text && (
          // Plain text (not Markdown, not HTML): whatever the user typed is shown literally.
          <div className="max-w-[85%] rounded-2xl bg-muted px-4 py-2.5 whitespace-pre-wrap break-words">
            {message.text}
          </div>
        )}
      </div>
    )
  }

  const { body, sources } = splitSources(message.text)
  const searching = message.status === 'streaming' && !message.text
  const lastSearch = message.searches?.at(-1)

  return (
    <div className="flex gap-3">
      <img src="/scout-logo.svg" alt="" className="mt-0.5 size-7 shrink-0 rounded-md" />
      <div className="min-w-0 flex-1">
        {message.searches && message.searches.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {message.searches.map((q, i) => (
              <span key={i} className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">
                <Globe className="size-3 shrink-0" />
                <span className="truncate">{q}</span>
              </span>
            ))}
          </div>
        )}

        {searching && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {lastSearch ? 'Searching the web…' : 'Thinking…'}
          </p>
        )}

        {body && <Markdown text={linkCitations(body, sources)} />}

        {message.status === 'streaming' && message.text && (
          <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-foreground/60 align-middle" />
        )}

        {sources.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Sources</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {sources.map(s => (
                <li key={s.n}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-full items-start gap-2 rounded-lg border bg-card p-2.5 text-sm transition-colors hover:border-foreground/25 hover:bg-muted"
                  >
                    <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded bg-brand text-[11px] font-semibold text-brand-foreground">
                      {s.n}
                    </span>
                    <span className="min-w-0">
                      <span className="line-clamp-2 font-medium leading-snug">{s.title}</span>
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <Globe className="size-3 shrink-0" />
                        <span className="truncate">{s.domain}</span>
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {message.status === 'stopped' && <p className="mt-2 text-xs text-muted-foreground">Stopped.</p>}
        {message.status === 'error' && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-destructive">
            <AlertCircle className="size-4" /> {message.error ?? 'Something went wrong.'}
          </p>
        )}
      </div>
    </div>
  )
}
