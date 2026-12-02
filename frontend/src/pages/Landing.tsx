import { ArrowRight, FileText, Globe, Quote } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'

export default function Landing() {
  const navigate = useNavigate()
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="flex items-center gap-1.5 px-6 py-5 sm:px-10">
        <img src="/scout-logo.svg" alt="" className="size-8 rounded-lg" />
        <span className="font-display text-xl font-bold">Scout</span>
      </header>

      <main className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-6 pb-12 sm:px-10 lg:grid-cols-2 lg:gap-16">
        <section className="flex flex-col items-center text-center">
          {/* Logo + wordmark, with the team credit right-aligned underneath like a signature */}
          <div className="inline-flex flex-col">
            <div className="flex items-center gap-2 sm:gap-3">
              <img
                src="/scout-logo.svg"
                alt="Scout logo: a detective with a magnifying glass"
                className="size-16 rounded-2xl sm:size-20"
              />
              <h1 className="font-display text-7xl leading-none font-bold sm:text-8xl">Scout</h1>
            </div>
            <p className="mt-3 self-end text-xs font-semibold tracking-[0.22em] text-muted-foreground uppercase">
              by Team Pandrium
            </p>
          </div>

          <p className="mt-10 font-display text-3xl leading-tight font-semibold sm:text-4xl">Every question is a lead.</p>
          <p className="mt-3 max-w-md text-lg text-muted-foreground">
            Scout follows it across the web and comes back with the evidence.
          </p>

          <div className="mt-10 w-full max-w-md rounded-3xl border bg-card/50 p-6">
            <Button
              size="lg"
              onClick={() => navigate('/chat')}
              className="h-12 w-full gap-2 rounded-xl text-base font-medium"
            >
              Go to Scout chat
              <ArrowRight className="size-5" />
            </Button>
            <ul className="mt-5 grid gap-2.5 text-left text-sm text-muted-foreground">
              <li className="flex items-center gap-2.5"><Globe className="size-4 shrink-0" /> Searches the live web when it needs to</li>
              <li className="flex items-center gap-2.5"><FileText className="size-4 shrink-0" /> Reads your PDFs, Word files and images</li>
              <li className="flex items-center gap-2.5"><Quote className="size-4 shrink-0" /> Cites every source it uses</li>
            </ul>
          </div>
        </section>

        <section className="hidden justify-center lg:flex">
          <img
            src="/landing.webp"
            alt="A researcher at a desk covered in papers, thinking in front of a wall of notes and charts"
            width={921}
            height={1152}
            className="max-h-[78svh] w-auto rounded-3xl object-cover shadow-2xl shadow-black/40"
          />
        </section>
      </main>

      <footer className="px-6 pb-6 text-center text-xs text-muted-foreground sm:px-10">
        © {new Date().getFullYear()} Pandrium · Scout can make mistakes; check the sources.
      </footer>
    </div>
  )
}
