import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { SourceDetailClient } from '@/components/SourceDetailClient';
import { getRenderTimestampMs } from '@/lib/format';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { getPublicSourceById, queryNews } from '@/lib/news';
import { getSourceTypeBehavior } from '@/lib/source-links';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function generateMetadata(context: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await context.params;
  const source = getPublicSourceById(id, getRenderTimestampMs());
  if (!source) {
    return { title: 'Source Not Found' };
  }
  const behavior = getSourceTypeBehavior(source.type);
  return {
    title: `${source.name} — ${behavior.label}`,
    description: behavior.description,
  };
}

export default async function SourceDetailPage(context: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  if (getStore().newsArticles.size === 0) {
    await syncAllEnabledSourcesIfNeeded('ssr-source-detail');
  }

  const { id } = await context.params;
  const search = await context.searchParams;
  const renderedAtMs = getRenderTimestampMs();
  const source = getPublicSourceById(id, renderedAtMs);
  if (!source) {
    notFound();
  }

  const page = queryNews({ source: source.id, limit: 50 }, renderedAtMs);
  const initialView = search.view === 'inspect' ? 'inspect' : 'dispatches';

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10"
      >
        <div className="mb-6">
          <Link
            href="/sources"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534e] hover:text-[#1c1917]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Source Registry
          </Link>
        </div>

        <SourceDetailClient
          source={source}
          articles={page.items}
          initialView={initialView}
          renderedAtMs={renderedAtMs}
        />
      </main>
      <PublicFooter />
    </div>
  );
}
