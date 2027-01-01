import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { NewsFeedClient } from '@/components/NewsFeedClient';
import { DEFAULT_NEWS_LIMIT } from '@/lib/constants';
import { listCountries, refreshCountriesFromApi } from '@/lib/countries';
import { getRenderTimestampMs } from '@/lib/format';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { listPublicSources, queryNews } from '@/lib/news';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  if (getStore().newsArticles.size === 0) {
    await Promise.allSettled([
      refreshCountriesFromApi(false),
      syncAllEnabledSourcesIfNeeded('ssr-home'),
    ]);
  } else {
    void refreshCountriesFromApi(false);
    void syncAllEnabledSourcesIfNeeded('ssr-home');
  }

  const renderedAtMs = getRenderTimestampMs();
  const initialPage = queryNews({ limit: DEFAULT_NEWS_LIMIT, sort: 'breaking' }, renderedAtMs);
  const initialSources = listPublicSources(renderedAtMs);
  const initialCountries = listCountries({ activeOnly: false });

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <NewsFeedClient
          initialPage={initialPage}
          initialSources={initialSources}
          initialCountries={initialCountries}
          renderedAtMs={renderedAtMs}
        />
      </main>
      <PublicFooter />
    </div>
  );
}
