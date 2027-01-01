/**
 * Public 3-zone header strictly following the top bar contract:
 * [Brand wordmark] — [4 single-line nav links] — [1 primary action]
 */

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { useState } from 'react';

const NAV_LINKS = [
  { href: '/', label: 'Breaking' },
  { href: '/search', label: 'Search' },
  { href: '/sources', label: 'Sources' },
  { href: '/about', label: 'About' },
] as const;

export function PublicHeader() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[#e4dfd6] bg-[#fbf9f5]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="font-serif text-xl font-semibold tracking-tight text-[#1c1917] whitespace-nowrap shrink-0"
        >
          NEWSLEE
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#57534e]"
        >
          {NAV_LINKS.map((item) => {
            const active =
              item.href === '/'
                ? pathname === '/' || pathname.startsWith('/article/')
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap shrink-0 border-b py-1 transition-colors ${
                  active
                    ? 'border-[#1e3a8a] text-[#1c1917]'
                    : 'border-transparent hover:border-[#a8a29e] hover:text-[#1c1917]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center shrink-0">
          <Link
            href="/admin"
            className="whitespace-nowrap shrink-0 border border-[#1c1917] bg-[#1c1917] px-4 py-2 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#1e3a8a] hover:border-[#1e3a8a]"
          >
            Admin
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          className="inline-flex h-10 w-10 items-center justify-center border border-[#e4dfd6] text-[#1c1917] md:hidden shrink-0"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#e4dfd6] bg-[#fbf9f5] px-4 py-3 md:hidden"
        >
          <div className="flex flex-col divide-y divide-[#ebe6df]">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="py-3 text-sm font-medium text-[#1c1917]"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/admin"
              onClick={() => setMobileOpen(false)}
              className="py-3 text-sm font-semibold text-[#1e3a8a]"
            >
              Admin Console
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
