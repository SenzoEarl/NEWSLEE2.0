import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { NewsFeedClient } from '@/components/NewsFeedClient';
import { listCountries, refreshCountriesFromApi } from '@/lib/countries';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { listPublicSources, queryNews } from '@/lib/news';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  void refreshCountriesFromApi(false);
  void syncAllEnabledSourcesIfNeeded('ssr-home');

  const initialPage = queryNews({ limit: 30 });
  const sources = listPublicSources();
  const initialCountries = listCountries({ activeOnly: false });

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <NewsFeedClient
          initialPage={initialPage}
          sources={sources}
          initialCountries={initialCountries}
        />
      </main>
      <PublicFooter />
    </div>
  );
}
