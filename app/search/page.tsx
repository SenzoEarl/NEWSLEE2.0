import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { SearchClient } from '@/components/SearchClient';
import { DEFAULT_NEWS_LIMIT } from '@/lib/constants';
import { listCountries } from '@/lib/countries';
import { getRenderTimestampMs } from '@/lib/format';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { listPublicSources, queryNews } from '@/lib/news';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function SearchPage() {
  if (getStore().newsArticles.size === 0) {
    await syncAllEnabledSourcesIfNeeded('ssr-search');
  }

  const renderedAtMs = getRenderTimestampMs();
  const initialPage = queryNews({ limit: DEFAULT_NEWS_LIMIT, sort: 'breaking' }, renderedAtMs);
  const initialCountries = listCountries();
  const initialSources = listPublicSources(renderedAtMs);
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-8 border-b border-[#1c1917]/20 pb-5">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl">
            Search Breaking Wire
          </h1>
          <p className="mt-1.5 text-sm text-[#57534e]">
            Filter and rank breaking dispatches currently held inside the 60-minute cache window.
          </p>
        </div>
        <SearchClient
          initialPage={initialPage}
          initialCountries={initialCountries}
          initialSources={initialSources}
          renderedAtMs={renderedAtMs}
        />
      </main>
      <PublicFooter />
    </div>
  );
}
