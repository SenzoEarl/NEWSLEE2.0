import Link from 'next/link';
import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="border-b border-[#1c1917]/20 pb-6">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl text-balance">
            About NEWSLEE
          </h1>
          <p className="mt-2 max-w-[65ch] text-base leading-relaxed text-[#57534e]">
            A hardened, zero-storage breaking news wire built to normalize credible sources into
            one canonical real-time contract for readers and sibling applications.
          </p>
        </div>

        <div className="mt-10 space-y-10 text-[15px] leading-relaxed text-[#292524]">
          <section className="space-y-3">
            <h2 className="font-serif text-2xl font-medium text-[#1c1917]">
              01. Zero Persistent News Storage
            </h2>
            <p className="max-w-[65ch]">
              Article headlines, summaries, bodies, URLs, and raw upstream payloads are never
              written to relational tables, disk, logs, audit rows, or webhook delivery logs. Every
              dispatch expires automatically after a 30-minute fresh window and a 30-minute
              stale-while-revalidate grace period.
            </p>
          </section>

          <section className="space-y-3 border-t border-[#e4dfd6] pt-8">
            <h2 className="font-serif text-2xl font-medium text-[#1c1917]">
              02. Hardened Ingestion Pipeline
            </h2>
            <p className="max-w-[65ch]">
              All outbound requests flow through a single fetcher that blocks private, loopback,
              link-local, and metadata IP ranges across DNS resolution and every redirect hop. XML
              parsers disable DTDs and entity expansion, JSON parsers block prototype-pollution
              keys, and HTML content is sanitized server-side before entering the cache.
            </p>
          </section>

          <section className="space-y-3 border-t border-[#e4dfd6] pt-8">
            <h2 className="font-serif text-2xl font-medium text-[#1c1917]">
              03. Distribution &amp; Sibling Apps
            </h2>
            <p className="max-w-[65ch]">
              Downstream services consume news through the versioned{' '}
              <a
                href="/api/v1/openapi.json"
                className="font-medium text-[#1e3a8a] underline underline-offset-4"
              >
                OpenAPI 3.1 contract
              </a>
              , Server-Sent Events with replayable sequence IDs, and HMAC-SHA256 signed webhooks
              guarded by five-minute timestamp verification windows.
            </p>
            <div className="pt-2">
              <Link
                href="/sources"
                className="inline-block border border-[#1c1917] px-4 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#1c1917] hover:text-[#fbf9f5]"
              >
                Inspect active sources
              </Link>
            </div>
          </section>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
