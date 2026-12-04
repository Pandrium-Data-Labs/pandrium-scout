import { ExternalLink, Loader2, PanelRightClose, PanelRightOpen, X } from 'lucide-react'
import { useState } from 'react'

import { FileIcon } from '@/components/FileIcon'
import { Button } from '@/components/ui/button'
import type { AttachmentView } from '@/lib/api'
import { cn } from '@/lib/utils'

interface Props {
  tabs: AttachmentView[]
  activeId: string
  collapsed: boolean
  onActivate: (id: string) => void
  onCloseTab: (id: string) => void
  onCloseAll: () => void
  onToggleCollapse: () => void
}

/** Right-hand pane. It only exists while at least one file tab is open. */
export function FileViewer({ tabs, activeId, collapsed, onActivate, onCloseTab, onCloseAll, onToggleCollapse }: Props) {
  const active = tabs.find(t => t.id === activeId) ?? tabs[0]

  if (collapsed) {
    return (
      <aside className="hidden w-12 shrink-0 flex-col items-center gap-1 border-l bg-sidebar py-2 md:flex" aria-label="File viewer (collapsed)">
        <Button variant="ghost" size="icon-sm" onClick={onToggleCollapse} aria-label="Expand file viewer" title="Expand file viewer">
          <PanelRightOpen />
        </Button>
        {tabs.map(t => (
          <Button
            key={t.id}
            variant="ghost"
            size="icon-sm"
            onClick={() => { onActivate(t.id); onToggleCollapse() }}
            aria-label={`Open ${t.name}`}
            title={t.name}
          >
            <FileIcon kind={t.kind} />
          </Button>
        ))}
      </aside>
    )
  }

  return (
    <aside
      className="fixed inset-0 z-40 flex flex-col bg-background md:static md:z-auto md:w-[42%] md:max-w-[680px] md:min-w-[340px] md:border-l"
      aria-label="File viewer"
    >
      <div className="flex items-center gap-1 border-b bg-sidebar px-2 py-1.5">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="tablist">
          {tabs.map(t => (
            <div
              key={t.id}
              className={cn(
                'flex max-w-48 shrink-0 items-center rounded-md text-sm transition-colors',
                t.id === active.id ? 'bg-background shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={t.id === active.id}
                onClick={() => onActivate(t.id)}
                className="flex min-w-0 items-center gap-1.5 py-1 pl-2"
              >
                <FileIcon kind={t.kind} className="size-3.5 shrink-0" />
                <span className="truncate">{t.name}</span>
              </button>
              <button
                type="button"
                onClick={() => onCloseTab(t.id)}
                className="m-0.5 rounded p-1.5 transition-colors hover:bg-muted hover:text-destructive md:p-0.5"
                aria-label={`Close ${t.name}`}
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onToggleCollapse} aria-label="Collapse file viewer" title="Collapse" className="hidden md:inline-flex">
          <PanelRightClose />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onCloseAll} aria-label="Close file viewer" title="Close viewer">
          <X />
        </Button>
      </div>
      <FileBody key={active.id} file={active} />
    </aside>
  )
}

function FileBody({ file }: { file: AttachmentView }) {
  const canPreview = !!file.url && (file.kind === 'pdf' || file.kind === 'image')
  const [mode, setMode] = useState<'preview' | 'text'>(canPreview ? 'preview' : 'text')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {canPreview && (
        <div className="flex items-center gap-1 border-b px-3 py-1.5 text-xs">
          {(['preview', 'text'] as const).map(m => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn('rounded px-2 py-1.5 md:py-0.5', mode === m ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted')}
            >
              {m === 'preview' ? 'Preview' : file.kind === 'image' ? 'What Scout sees' : 'Extracted text'}
            </button>
          ))}
          {/* Phone browsers (iPhone especially) can't scroll a PDF inside a frame: offer the native viewer */}
          {file.kind === 'pdf' && file.url && (
            <a
              href={file.url}
              target="_blank"
              rel="noreferrer"
              className="ml-auto flex items-center gap-1 rounded px-2 py-1.5 text-muted-foreground hover:bg-muted md:py-0.5"
            >
              Open <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {mode === 'preview' && file.kind === 'pdf' && file.url && (
          <iframe src={file.url} title={file.name} className="h-full w-full border-0" />
        )}
        {mode === 'preview' && file.kind === 'image' && file.url && (
          <div className="flex min-h-full items-center justify-center bg-muted/40 p-4">
            <img src={file.url} alt={file.name} className="max-h-full max-w-full rounded-lg object-contain shadow" />
          </div>
        )}
        {mode === 'text' &&
          (file.text === undefined ? (
            <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Reading file…
            </p>
          ) : (
            <>
              {!file.url && (
                <p className="border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
                  Files aren't stored, so this is the text Scout extracted when it was uploaded.
                </p>
              )}
              <pre className="p-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words">{file.text}</pre>
              {file.truncated && <p className="px-4 pb-4 text-xs text-muted-foreground">Truncated to fit Scout's reading budget.</p>}
            </>
          ))}
      </div>
    </div>
  )
}
