import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { NewsFeedClient } from '@/components/NewsFeedClient';
import { listPublicSources, queryNews } from '@/lib/news';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const initialPage = queryNews({ limit: 12 });
  const sources = listPublicSources();

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <NewsFeedClient initialPage={initialPage} sources={sources} />
      </main>
      <PublicFooter />
    </div>
  );
}
