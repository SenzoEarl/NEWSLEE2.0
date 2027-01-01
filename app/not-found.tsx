/**
 * Editorial 404 page for expired ephemeral dispatches and unknown routes.
 */

import Link from 'next/link';
import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-20 text-center sm:px-6"
      >
        <p className="font-mono text-xs uppercase tracking-widest text-[#9a3412]">404 · Not found</p>
        <h1 className="mt-3 font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl">
          Dispatch expired or unavailable
        </h1>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-[#57534e]">
          News items live strictly inside the ephemeral 60-minute cache window and are never
          archived to a database. Return to the live breaking wire for current coverage.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="border border-[#1c1917] bg-[#1c1917] px-5 py-2.5 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#1e3a8a] hover:border-[#1e3a8a]"
          >
            Back to Breaking News
          </Link>
          <Link
            href="/sources"
            className="border border-[#d6cebe] bg-white px-5 py-2.5 text-xs font-medium text-[#1c1917] transition-colors hover:border-[#1c1917]"
          >
            Browse live wires
          </Link>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
