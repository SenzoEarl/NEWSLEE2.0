import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { formatRelativeTime, formatTierLabel } from '@/lib/format';
import { listPublicSources } from '@/lib/news';

export const dynamic = 'force-dynamic';

export default function SourcesPage() {
  const sources = listPublicSources();

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-8 border-b border-[#1c1917]/20 pb-5">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl">
            Source Registry
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#57534e]">
            Public view of active RSS/Atom, JSON Feed, and provider integrations. Private headers,
            endpoints, and credentials are never exposed.
          </p>
        </div>

        <div className="overflow-x-auto border border-[#e4dfd6] bg-white">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e4dfd6] bg-[#f4f0e8]/70 text-xs font-medium text-[#57534e]">
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Topic</th>
                <th className="px-4 py-3">Adapter</th>
                <th className="px-4 py-3">Tier</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Cached</th>
                <th className="px-4 py-3 text-right">Last Sync</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ebe6df]">
              {sources.map((src) => (
                <tr key={src.id} className="hover:bg-[#fbf9f5]">
                  <td className="px-4 py-3.5 font-serif font-medium text-[#1c1917]">{src.name}</td>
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
                    {src.lastFetchAt ? formatRelativeTime(src.lastFetchAt) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
