import { Check, Copy } from 'lucide-react'
import { isValidElement, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'

// SECURITY: no rehype-raw, so any HTML in the model's output is shown as text, never executed.
// react-markdown also strips unsafe URLs such as javascript:.

function CodeBlock({ children, ...props }: ComponentProps<'pre'>) {
  const ref = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  const lang = isValidElement<{ className?: string }>(children)
    ? children.props.className?.match(/language-(\S+)/)?.[1]
    : undefined

  async function copy() {
    await navigator.clipboard.writeText(ref.current?.textContent ?? '')
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="group/code my-3 overflow-hidden rounded-lg border bg-muted/50">
      <div className="flex items-center justify-between border-b bg-muted px-3 py-1 text-xs text-muted-foreground">
        <span>{lang ?? 'code'}</span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-background hover:text-foreground"
          aria-label="Copy code"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre ref={ref} {...props} className="overflow-x-auto p-3 text-[13px] leading-relaxed">
        {children}
      </pre>
    </div>
  )
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return ''
}

const components: Components = {
  pre: CodeBlock,
  a: ({ children, href }) => {
    const isCitation = /^\[\d+\]$/.test(textOf(children))
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={
          isCitation
            ? 'mx-0.5 inline-flex -translate-y-0.5 items-center rounded bg-brand px-1 text-[11px] font-semibold text-brand-foreground no-underline hover:opacity-80'
            : 'font-medium underline underline-offset-2 hover:opacity-80'
        }
      >
        {isCitation ? textOf(children).slice(1, -1) : children}
      </a>
    )
  },
  table: ({ children }) => (
    // Fits the screen when it can (min-w-full); otherwise keeps clean columns (w-max) and scrolls
    // sideways inside this box, so the page itself never overflows on a phone.
    <div className="my-3 max-w-full overflow-x-auto overscroll-x-contain rounded-lg border">
      <table className="w-max min-w-full border-collapse text-[13px] sm:text-sm">{children}</table>
    </div>
  ),
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
