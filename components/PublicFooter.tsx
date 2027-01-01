/**
 * Quiet editorial footer with real navigation links and API specification link.
 */

import Link from 'next/link';

export function PublicFooter() {
  return (
    <footer className="mt-20 border-t border-[#e4dfd6] bg-[#f4f0e8]/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-end sm:justify-between sm:px-6 lg:px-8">
        <div className="space-y-1.5">
          <p className="font-serif text-lg font-semibold text-[#1c1917]">NEWSLEE</p>
          <p className="max-w-md text-xs leading-relaxed text-[#57534e]">
            Ephemeral real-time breaking news wire. Bulletins remain in cache for 30 minutes fresh
            and 30 minutes stale-while-revalidate, with zero persistent article storage.
          </p>
        </div>

        <nav aria-label="Footer links" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#57534e]">
          <Link href="/" className="hover:text-[#1c1917] whitespace-nowrap">
            Breaking News
          </Link>
          <Link href="/search" className="hover:text-[#1c1917] whitespace-nowrap">
            Search
          </Link>
          <Link href="/sources" className="hover:text-[#1c1917] whitespace-nowrap">
            Sources
          </Link>
          <Link href="/about" className="hover:text-[#1c1917] whitespace-nowrap">
            Architecture
          </Link>
          <a href="/api/v1/openapi.json" className="hover:text-[#1c1917] whitespace-nowrap">
            OpenAPI Spec
          </a>
        </nav>
      </div>
    </footer>
  );
}
