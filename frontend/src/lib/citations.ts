// Split an answer into its body and the trailing "Sources:" list the agent writes.

export interface Source {
  n: number
  title: string
  url: string
  domain: string
}

const HEADING = /^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*|__)?[ \t]*sources[ \t]*:?[ \t]*(?:\*\*|__)?[ \t]*:?[ \t]*$/gim

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function splitSources(text: string): { body: string; sources: Source[] } {
  let start = -1
  let end = -1
  for (const m of text.matchAll(HEADING)) {
    start = m.index
    end = m.index + m[0].length
  }
  if (start === -1) return { body: text, sources: [] }

  const sources: Source[] = []
  for (const line of text.slice(end).split('\n')) {
    const num = line.match(/^\s*(?:[-*]\s*)?\[?(\d+)[\].):]?\s*(.*)$/)
    if (!num) continue
    const rest = num[2]
    const md = rest.match(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/)
    const bare = rest.match(/https?:\/\/[^\s)>\]]+/)
    const url = md?.[2] ?? bare?.[0]
    if (!url) continue
    let title = md?.[1] ?? rest.replace(url, '')
    title = title.replace(/[*_<>]/g, '').replace(/[\s\-–—:|(]+$/, '').trim()
    sources.push({ n: Number(num[1]), title: title || domainOf(url), url, domain: domainOf(url) })
  }
  return { body: text.slice(0, start).trimEnd(), sources }
}

/** Turn inline [n] into markdown links to source n, leaving code untouched. */
export function linkCitations(body: string, sources: Source[]): string {
  if (!sources.length) return body
  const byN = new Map(sources.map(s => [s.n, s.url]))
  return body
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/\[(\d+)\](?![(:])/g, (all, n) => {
            const url = byN.get(Number(n))
            return url ? `[\\[${n}\\]](${url})` : all
          }),
    )
    .join('')
}
