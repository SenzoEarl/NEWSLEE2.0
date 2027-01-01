import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { formatRelativeTime, formatTierLabel, getRenderTimestampMs } from '@/lib/format';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { listPublicSources } from '@/lib/news';
import { getSourceTypeBehavior } from '@/lib/source-links';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function SourcesPage() {
  if (getStore().newsArticles.size === 0) {
    await syncAllEnabledSourcesIfNeeded('ssr-sources');
  }

  const renderedAtMs = getRenderTimestampMs();
  const sources = listPublicSources(renderedAtMs);

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-8 border-b border-[#1c1917]/20 pb-5">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl">
            Breaking Wire Registry
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#57534e]">
            Open any live RSS/Atom breaking wire in the reader screen, inspect JSON Feed payloads, or review
            provider API endpoints. Private headers and credentials are never exposed.
          </p>
        </div>

        <div className="overflow-x-auto border border-[#e4dfd6] bg-white">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e4dfd6] bg-[#f4f0e8]/70 text-xs font-medium text-[#57534e]">
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Country</th>
                <th className="px-4 py-3">Topic</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Tier</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Cached</th>
                <th className="px-4 py-3 text-right">Last Sync</th>
                <th className="px-4 py-3 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ebe6df]">
              {sources.map((src) => {
                const behavior = getSourceTypeBehavior(src.type);
                return (
                  <tr key={src.id} className="hover:bg-[#fbf9f5]">
                    <td className="px-4 py-3.5 font-serif font-medium text-[#1c1917]">
                      <Link href={`/sources/${src.id}`} className="hover:text-[#1e3a8a] hover:underline">
                        {src.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs uppercase text-[#1c1917]">{src.country}</td>
                    <td className="px-4 py-3.5 capitalize text-[#44403c]">{src.category}</td>
                    <td className="px-4 py-3.5 font-mono text-xs uppercase text-[#57534e]">{src.type}</td>
                    <td className="px-4 py-3.5 text-xs text-[#44403c]">{formatTierLabel(src.tier)}</td>
                    <td className="px-4 py-3.5 text-xs font-medium text-[#1c1917]">
                      {src.lastStatus === 'ok'
                        ? 'Healthy'
                        : src.lastStatus === 'degraded'
                          ? 'Serving stale'
                          : src.lastStatus === 'error'
                            ? 'Unavailable'
                            : 'Pending'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#44403c]">
                      {src.articleCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#78716c]">
                      {src.lastFetchAt ? formatRelativeTime(src.lastFetchAt, renderedAtMs) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        href={`/sources/${src.id}`}
                        className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-[#1e3a8a] hover:underline"
                      >
                        {behavior.shortAction}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
