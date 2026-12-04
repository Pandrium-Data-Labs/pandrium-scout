import { Menu, PanelLeftOpen, SquarePen } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'

import { BetaBadge } from '@/components/BetaBadge'
import { Composer } from '@/components/Composer'
import { FileViewer } from '@/components/FileViewer'
import { MessageView } from '@/components/MessageView'
import { Sidebar } from '@/components/Sidebar'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import {
  deleteChat, getChat, getStatus, kindFromName, listChats, streamChat,
  type AppStatus, type AttachmentView, type ChatMessage, type ChatSummary,
} from '@/lib/api'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const uid = () => crypto.randomUUID()

const SUGGESTIONS = [
  'Who won the latest F1 race?',
  'Explain recursion with a short Python example',
  'Compare React, Vue and Svelte in a table',
]

interface ViewerState {
  ids: string[]      // open tabs (attachment ids)
  active: string
  collapsed: boolean
}
const NO_VIEWER: ViewerState = { ids: [], active: '', collapsed: false }

/** "at midnight UTC (5:30 AM IST)" if search comes back tomorrow, else "on 1 January". */
function resumeText(isoDate: string | null): string {
  if (!isoDate) return 'soon'
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  if (isoDate === tomorrow) return 'at midnight UTC (5:30 AM IST)'
  return 'on ' + new Date(isoDate + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' })
}

export default function ChatPage() {
  const { chatId } = useParams()
  const navigate = useNavigate()
  const [theme, toggleTheme] = useTheme()

  const [chats, setChats] = useState<ChatSummary[]>([])
  const [retentionHours, setRetentionHours] = useState(5)
  // thread_id for LangGraph's checkpointer: a saved chat's id, or a fresh one for a new chat.
  const [threadId, setThreadId] = useState(() => chatId ?? uid())
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<AppStatus | null>(null)

  const [leftOpen, setLeftOpen] = useState(true)
  const [mobileNav, setMobileNav] = useState(false)
  const [viewer, setViewer] = useState<ViewerState>(NO_VIEWER)

  const abortRef = useRef<AbortController | null>(null)
  const justCreated = useRef<string | null>(null)
  const objectUrls = useRef<string[]>([])
  const scrollRef = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)

  const refreshChats = useCallback(async () => {
    try {
      const r = await listChats()
      setChats(r.chats)
      setRetentionHours(r.retention_hours)
    } catch { /* sidebar just stays as it was */ }
    try {
      setStatus(await getStatus())  // search paused? daily limit reached?
    } catch { /* banner just stays as it was */ }
  }, [])

  useEffect(() => { refreshChats() }, [refreshChats])

  // Free local file previews when leaving the page.
  useEffect(() => () => objectUrls.current.forEach(URL.revokeObjectURL), [])

  // React to the URL: /chat = new chat, /chat/:id = load that chat's saved history.
  useEffect(() => {
    if (chatId && chatId === justCreated.current) return  // we just created it; already on screen
    abortRef.current?.abort()
    setViewer(NO_VIEWER)
    if (!chatId) {
      setThreadId(uid())
      setMessages([])
      return
    }
    let cancelled = false
    setThreadId(chatId)
    setMessages([])
    setLoading(true)
    getChat(chatId)
      .then(chat => {
        if (cancelled) return
        setMessages(chat.messages.map(m => ({
          ...m,
          id: uid(),
          status: 'done',
          attachments: m.attachments?.map(a => ({ ...a, id: uid() })),
        })))
      })
      .catch(() => { if (!cancelled) navigate('/chat', { replace: true }) })  // deleted, expired or not ours
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [chatId, navigate])

  // Keep the newest message in view, unless the user scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current
    if (el && atBottom.current) el.scrollTop = el.scrollHeight
  }, [messages])

  const attachmentsById = useMemo(() => {
    const map = new Map<string, AttachmentView>()
    for (const m of messages) for (const a of m.attachments ?? []) map.set(a.id, a)
    return map
  }, [messages])
  const tabs = viewer.ids.map(id => attachmentsById.get(id)).filter((a): a is AttachmentView => !!a)

  function openFile(att: AttachmentView) {
    setViewer(v => ({
      ids: v.ids.includes(att.id) ? v.ids : [...v.ids, att.id],
      active: att.id,
      collapsed: false,
    }))
  }

  function closeTab(id: string) {
    setViewer(v => {
      const ids = v.ids.filter(x => x !== id)
      return ids.length ? { ...v, ids, active: v.active === id ? ids[ids.length - 1] : v.active } : NO_VIEWER
    })
  }

  async function send(text: string, files: File[]) {
    const userMsg: ChatMessage = {
      id: uid(),
      role: 'user',
      text,
      attachments: files.map(f => {
        const url = URL.createObjectURL(f)
        objectUrls.current.push(url)
        return { id: uid(), name: f.name, kind: kindFromName(f.name), url }
      }),
    }
    const botId = uid()
    setMessages(ms => [...ms, userMsg, { id: botId, role: 'assistant', text: '', searches: [], status: 'streaming' }])
    atBottom.current = true

    if (!chatId) {
      // Give the new chat a real URL so a refresh brings it back.
      justCreated.current = threadId
      navigate(`/chat/${threadId}`)
    }

    const update = (fn: (m: ChatMessage) => ChatMessage) =>
      setMessages(ms => ms.map(m => (m.id === botId ? fn(m) : m)))

    const ctrl = new AbortController()
    abortRef.current = ctrl
    setBusy(true)
    try {
      await streamChat({ threadId, message: text, files }, ev => {
        switch (ev.type) {
          case 'token':
            update(m => ({ ...m, text: m.text + ev.content }))
            break
          case 'replace':
            update(m => ({ ...m, text: ev.content }))
            break
          case 'search':
            update(m => ({ ...m, searches: [...(m.searches ?? []), ev.query] }))
            break
          case 'attachments':
            // The server tells us what it extracted from each file (same order as uploaded).
            setMessages(ms => ms.map(m => m.id !== userMsg.id ? m : {
              ...m,
              attachments: m.attachments?.map((a, i) => ev.items[i] ? { ...a, text: ev.items[i].text, truncated: ev.items[i].truncated } : a),
            }))
            break
          case 'error':
            update(m => ({ ...m, status: 'error', error: ev.message }))
            break
          case 'done':
            update(m => (m.status === 'streaming' ? { ...m, status: 'done' } : m))
            break
        }
      }, ctrl.signal)
      update(m => (m.status === 'streaming' ? { ...m, status: 'done' } : m))
    } catch (err) {
      if (ctrl.signal.aborted) update(m => ({ ...m, status: 'stopped' }))
      else update(m => ({ ...m, status: 'error', error: (err as Error).message }))
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null
      setBusy(false)
      refreshChats()
    }
  }

  function stop() {
    abortRef.current?.abort()  // closes the HTTP stream; the server stops the graph run
  }

  async function removeChat(id: string) {
    await deleteChat(id)
    if (id === chatId) navigate('/chat')
    refreshChats()
  }

  function selectChat(id: string) {
    setMobileNav(false)
    if (id !== chatId) {
      justCreated.current = null
      navigate(`/chat/${id}`)
    }
  }

  function newChat() {
    setMobileNav(false)
    justCreated.current = null
    if (chatId) navigate('/chat')
    else {  // already on /chat: just reset
      abortRef.current?.abort()
      setThreadId(uid())
      setMessages([])
      setViewer(NO_VIEWER)
    }
  }

  const title = chats.find(c => c.id === chatId)?.title ?? (messages.length ? 'New chat' : '')
  const sidebarProps = {
    chats, activeId: chatId ?? '', onSelect: selectChat, onNew: newChat, onDelete: removeChat, theme, onToggleTheme: toggleTheme,
  }

  return (
    // h-dvh = the *visible* screen height: follows mobile browser bars and the on-screen keyboard
    <div className="flex h-dvh overflow-hidden">
      {/* Left pane: fixed column on desktop (collapsible), drawer on mobile */}
      {leftOpen && (
        <aside className="hidden w-64 shrink-0 border-r md:block">
          <Sidebar {...sidebarProps} onCollapse={() => setLeftOpen(false)} />
        </aside>
      )}
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-72 gap-0 p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Chats</SheetTitle>
          <Sidebar {...sidebarProps} />
        </SheetContent>
      </Sheet>

      {/* Middle pane: the conversation */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-1 px-2">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileNav(true)} aria-label="Open chats">
            <Menu />
          </Button>
          {!leftOpen && (
            <>
              <Button variant="ghost" size="icon" className="hidden md:inline-flex" onClick={() => setLeftOpen(true)} aria-label="Expand sidebar" title="Expand sidebar">
                <PanelLeftOpen />
              </Button>
              <Button variant="ghost" size="icon" className="hidden md:inline-flex" onClick={newChat} aria-label="New chat" title="New chat">
                <SquarePen />
              </Button>
            </>
          )}
          {/* Brand when the sidebar (which shows it) is hidden: always on phones, collapsed on desktop */}
          <span className={cn('shrink-0 flex-col pl-1 leading-none', leftOpen ? 'flex md:hidden' : 'flex')}>
            <span className="font-display text-base leading-none font-bold">Scout</span>
            <BetaBadge className="mt-0.5 self-end text-[10px]" />
          </span>
          <h1 className="min-w-0 flex-1 truncate px-2 text-sm font-medium text-muted-foreground">{title}</h1>
          <Button variant="ghost" size="icon" className="md:hidden" onClick={newChat} aria-label="New chat">
            <SquarePen />
          </Button>
        </header>

        <div
          ref={scrollRef}
          onScroll={e => {
            const el = e.currentTarget
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {messages.length === 0 && !loading ? (
            <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-4 py-6 text-center">
              <img src="/scout-logo.svg" alt="" className="size-12 rounded-2xl sm:size-16" />
              <h2 className="mt-4 font-display text-2xl font-semibold text-balance sm:mt-5 sm:text-3xl">What are we scouting today?</h2>
              <p className="mt-1 text-sm text-muted-foreground">Ask a question, or attach a PDF, Word file or image.</p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s, [])}
                    className="rounded-full border bg-card px-3.5 py-2 text-sm transition-colors hover:border-foreground/25 hover:bg-muted sm:py-1.5"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-3 py-4 sm:space-y-8 sm:px-4 sm:py-6">
              {loading && <p className="text-sm text-muted-foreground">Loading chat…</p>}
              {messages.map(m => <MessageView key={m.id} message={m} onOpenFile={openFile} />)}
            </div>
          )}
        </div>

        {status && (status.search_mode !== 'full' || status.daily_remaining === 0) && (
          <div className="mx-auto mb-2 w-full max-w-3xl px-3 sm:px-4">
            <p role="status" className="rounded-xl border bg-muted/60 px-3 py-2 text-center text-xs text-pretty text-muted-foreground sm:px-4 sm:text-sm">
              {status.daily_remaining === 0
                ? "Scout has reached today's message limit (free tier). It resets at midnight UTC (5:30 AM IST)."
                : status.search_mode === 'basic'
                  ? `Premium search has clocked out for the day, so Scout is running on basic search. Answers may be a little lighter on detail. Full search is back ${resumeText(status.search_resumes)}.`
                  : `Web search is taking a breather until ${resumeText(status.search_resumes).replace(/^(at|on) /, '')}. Scout can still answer from what it knows and read your files.`}
            </p>
          </div>
        )}
        <Composer
          busy={busy}
          retentionHours={retentionHours}
          maxChars={status?.max_message_chars ?? 2000}
          onSend={send}
          onStop={stop}
        />
      </main>

      {/* Right pane: only rendered while a file is open */}
      {tabs.length > 0 && (
        <FileViewer
          tabs={tabs}
          activeId={viewer.active}
          collapsed={viewer.collapsed}
          onActivate={id => setViewer(v => ({ ...v, active: id }))}
          onCloseTab={closeTab}
          onCloseAll={() => setViewer(NO_VIEWER)}
          onToggleCollapse={() => setViewer(v => ({ ...v, collapsed: !v.collapsed }))}
        />
      )}
    </div>
  )
}
