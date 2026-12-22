import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { SearchClient } from '@/components/SearchClient';
import { queryNews } from '@/lib/news';

export const dynamic = 'force-dynamic';

export default function SearchPage() {
  const initialArticles = queryNews({ limit: 25 }).items;
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-8 border-b border-[#1c1917]/20 pb-5">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl">
            Search Active Wire
          </h1>
          <p className="mt-1.5 text-sm text-[#57534e]">
            Filter and rank dispatches currently held inside the 60-minute cache window.
          </p>
        </div>
        <SearchClient initialArticles={initialArticles} />
      </main>
      <PublicFooter />
    </div>
  );
}
