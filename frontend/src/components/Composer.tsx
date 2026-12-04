import { ArrowUp, Paperclip, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { FileIcon } from '@/components/FileIcon'
import { Button } from '@/components/ui/button'
import { ACCEPT, MAX_FILE_MB, MAX_FILES, kindFromName } from '@/lib/api'
import { isTouch } from '@/lib/device'

interface Props {
  busy: boolean
  retentionHours: number
  maxChars: number
  onSend: (text: string, files: File[]) => void
  onStop: () => void
}

export function Composer({ busy, retentionHours, maxChars, onSend, onStop }: Props) {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // Grow the textarea with its content, up to a limit.
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [text])

  // Re-focus after an answer on desktop. Not on phones: focusing pops the keyboard over the answer.
  useEffect(() => {
    if (!busy && !isTouch()) textareaRef.current?.focus()
  }, [busy])

  function addFiles(list: FileList | null) {
    if (!list) return
    const next = [...files, ...Array.from(list)]
    if (next.length > MAX_FILES) return setError(`You can attach up to ${MAX_FILES} files.`)
    const big = next.find(f => f.size > MAX_FILE_MB * 1024 * 1024)
    if (big) return setError(`${big.name} is larger than ${MAX_FILE_MB} MB.`)
    setError('')
    setFiles(next)
  }

  const tooLong = text.trim().length > maxChars

  function submit() {
    const t = text.trim()
    if (busy || tooLong || (!t && files.length === 0)) return
    onSend(t, files)
    setText('')
    setFiles([])
    setError('')
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-2 pb-2 sm:px-4 sm:pb-3">
      <div className="rounded-2xl border bg-card shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex max-w-full items-center gap-1.5 rounded-lg border bg-muted/60 py-1 pr-1 pl-2 text-xs sm:max-w-56">
                <FileIcon kind={kindFromName(f.name)} className="size-3.5 shrink-0" />
                <span className="truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  className="rounded p-1.5 transition-colors hover:bg-background hover:text-destructive sm:p-0.5"
                  aria-label={`Remove ${f.name}`}
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <textarea
          ref={textareaRef}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            // Desktop: Enter sends, Shift+Enter = new line. Phones: Enter = new line, the button sends.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder="Ask Scout anything…"
          rows={1}
          aria-label="Message"
          // 16px on phones: iOS Safari zooms the whole page into any input smaller than that
          className="block max-h-40 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-base outline-none placeholder:text-muted-foreground sm:max-h-50 sm:text-[15px]"
        />

        <div className="flex items-center justify-between px-2 pb-2">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={e => {
              addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => fileRef.current?.click()}
            disabled={busy || files.length >= MAX_FILES}
            aria-label="Attach files"
            title="Attach files (PDF, DOCX, images, TXT/CSV/MD; up to 3, 10 MB each)"
          >
            <Paperclip />
          </Button>

          {busy ? (
            <Button size="icon" onClick={onStop} aria-label="Stop generating" title="Stop" className="rounded-full">
              <Square className="fill-current" />
            </Button>
          ) : (
            <Button
              size="icon"
              onClick={submit}
              disabled={tooLong || (!text.trim() && files.length === 0)}
              aria-label="Send message"
              title="Send (Enter)"
              className="rounded-full"
            >
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
      <p className="mt-1.5 text-center text-xs text-muted-foreground">
        {error ? (
          <span className="text-destructive">{error}</span>
        ) : text.length > maxChars * 0.9 ? (
          <span className={tooLong ? 'text-destructive' : ''}>
            {text.trim().length.toLocaleString()} / {maxChars.toLocaleString()} characters
            {tooLong && ' (too long to send)'}
          </span>
        ) : (
          <>
            <span className="sm:hidden">Chats auto-delete after {retentionHours}h. Check the sources.</span>
            <span className="hidden sm:inline">
              Chats are automatically deleted after {retentionHours} hours of inactivity. Scout can make mistakes; check the sources.
            </span>
          </>
        )}
      </p>
    </div>
  )
}
