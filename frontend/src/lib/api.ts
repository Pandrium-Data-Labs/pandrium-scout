// Types + calls to the FastAPI backend. In dev, Vite proxies /api to :8000.

export type AttachmentKind = 'pdf' | 'docx' | 'text' | 'image'

export interface AttachmentView {
  id: string
  name: string
  kind: AttachmentKind
  text?: string       // extracted text (or image description) from the server
  url?: string        // local object URL for previews (only in the session that uploaded it)
  truncated?: boolean
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments?: AttachmentView[]
  searches?: string[]
  status?: 'streaming' | 'done' | 'stopped' | 'error'
  error?: string
}

export interface ChatSummary {
  id: string
  title: string
  updated_at: number
}

export type StreamEvent =
  | { type: 'token'; content: string }
  | { type: 'replace'; content: string }   // final text after the server fixed citations + added Sources
  | { type: 'search'; query: string }
  | { type: 'attachments'; items: { name: string; kind: AttachmentKind; text: string; truncated: boolean }[] }
  | { type: 'error'; message: string }
  | { type: 'done' }

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body.detail === 'string') return body.detail
  } catch { /* not JSON */ }
  return `Request failed (HTTP ${res.status})`
}

export interface AppStatus {
  search_mode: 'full' | 'basic' | 'off'   // Tavily / our SearXNG fallback / no web search
  search_available: boolean
  search_resumes: string | null
  daily_cap: number
  daily_remaining: number | null   // null = no daily cap
  max_message_chars: number
}

export async function getStatus(): Promise<AppStatus> {
  const res = await fetch('/api/status')
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}

export async function listChats(): Promise<{ chats: ChatSummary[]; retention_hours: number }> {
  const res = await fetch('/api/chats')
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}

export async function getChat(id: string): Promise<{ id: string; title: string; messages: Omit<ChatMessage, 'id'>[] }> {
  const res = await fetch(`/api/chats/${encodeURIComponent(id)}`)
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}

export async function deleteChat(id: string): Promise<void> {
  const res = await fetch(`/api/chats/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw new Error(await errorMessage(res))
}

/** POST a message (+ files) and read the Server-Sent Events stream. */
export async function streamChat(
  args: { threadId: string; message: string; files: File[] },
  onEvent: (ev: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const form = new FormData()
  form.append('thread_id', args.threadId)
  form.append('message', args.message)
  // The user's timezone (e.g. "Asia/Kolkata"), so Scout knows their local date and time.
  form.append('tz', Intl.DateTimeFormat().resolvedOptions().timeZone ?? '')
  for (const f of args.files) form.append('files', f)

  const res = await fetch('/api/chat', { method: 'POST', body: form, signal })
  if (!res.ok || !res.body) throw new Error(await errorMessage(res))

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let sep: number
    // Each event is "data: {...}" followed by a blank line.
    while ((sep = buf.indexOf('\n\n')) !== -1) {
      const raw = buf.slice(0, sep)
      buf = buf.slice(sep + 2)
      if (raw.startsWith('data: ')) onEvent(JSON.parse(raw.slice(6)) as StreamEvent)
    }
  }
}

export function kindFromName(name: string): AttachmentKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'image'
  return 'text'
}

export const ACCEPT = '.pdf,.docx,.txt,.csv,.md,.png,.jpg,.jpeg,.webp'
export const MAX_FILES = 3
export const MAX_FILE_MB = 10
