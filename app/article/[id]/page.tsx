import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { ArticleImage } from '@/components/ArticleImage';
import { ArticleReaderSection } from '@/components/ArticleReaderSection';
import { ArticleSourceActions } from '@/components/ArticleSourceActions';
import { PublicFooter } from '@/components/PublicFooter';
import { PublicHeader } from '@/components/PublicHeader';
import { getAnalysisCacheKey } from '@/lib/analysis';
import { classifyBreakingUrgency, formatBreakingUrgencyLabel } from '@/lib/breaking';
import { getCountryName } from '@/lib/countries';
import { formatRelativeTime, formatTierLabel, formatUtcDate, getRenderTimestampMs } from '@/lib/format';
import { resolveArticleWithSync } from '@/lib/ingestion';
import { getPublicSourceById, queryNews } from '@/lib/news';
import { sanitizeHtml, stripHtmlToText } from '@/lib/sanitize';
import type { ArticleEnrichmentPayload } from '@/lib/schemas';
import { getCachedArticleAnalysis, getCachedArticleEnrichment } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function generateMetadata(context: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await context.params;
  const article = await resolveArticleWithSync(id, 'ssr-article-meta');
  if (!article) {
    return { title: 'Dispatch Expired' };
  }
  return {
    title: article.title,
    description: article.summary,
    alternates: { canonical: article.canonicalUrl },
    openGraph: {
      type: 'article',
      title: article.title,
      description: article.summary,
      publishedTime: article.publishedAt,
    },
  };
}

export default async function ArticlePage(context: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await context.params;
  const article = await resolveArticleWithSync(id, 'ssr-article');
  if (!article) {
    notFound();
  }

  const source = getPublicSourceById(article.sourceId);
  const sourceType = source?.type ?? 'rss';
  const renderedAtMs = getRenderTimestampMs();
  const urgency = classifyBreakingUrgency(article, renderedAtMs);

  const related = queryNews({ category: article.category, limit: 4, sort: 'breaking' }, renderedAtMs).items.filter(
    (a) => a.id !== article.id
  );
  const safeContentHtml = sanitizeHtml(article.contentHtml);
  const initialPlainText = stripHtmlToText(safeContentHtml, 30_000) || article.summary;
  const initialWordCount = initialPlainText.trim()
    ? initialPlainText.trim().split(/\s+/).filter(Boolean).length
    : 0;

  let initialEnrichment: ArticleEnrichmentPayload | null = null;
  const cachedEnrich = getCachedArticleEnrichment(article.id);
  if (cachedEnrich) {
    const cachedAnalysis = getCachedArticleAnalysis(
      getAnalysisCacheKey(article.id, cachedEnrich.plainText)
    );
    if (cachedAnalysis) {
      initialEnrichment = {
        articleId: article.id,
        contentHtml: cachedEnrich.contentHtml,
        contentSource: cachedEnrich.contentSource,
        fullTextAvailable: cachedEnrich.fullTextAvailable,
        readingTimeMinutes: cachedEnrich.readingTimeMinutes,
        wordCount: cachedEnrich.wordCount,
        excerptReason: cachedEnrich.excerptReason,
        analysis: cachedAnalysis,
        cached: true,
      };
    }
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.title,
    description: article.summary,
    datePublished: article.publishedAt,
    dateModified: article.fetchedAt,
    author: {
      '@type': 'Person',
      name: article.author ?? article.sourceName,
    },
    publisher: {
      '@type': 'Organization',
      name: article.sourceName,
    },
    mainEntityOfPage: article.canonicalUrl,
  };

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        <div className="mb-8">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534e] hover:text-[#1c1917]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Breaking News
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
          <article className="lg:col-span-8">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534e]">
              {urgency !== 'standard' && (
                <>
                  <span
                    className={`font-semibold ${
                      urgency === 'flash' ? 'text-[#9a3412]' : 'text-[#1e3a8a]'
                    }`}
                  >
                    {formatBreakingUrgencyLabel(urgency)}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-medium capitalize text-[#1e3a8a]">{article.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono uppercase text-[#1c1917]">{article.country}</span>
              <span aria-hidden="true">·</span>
              <Link href={`/sources/${article.sourceId}`} className="hover:text-[#1c1917] hover:underline">
                {article.sourceName}
              </Link>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatRelativeTime(article.publishedAt, renderedAtMs)}</span>
              {article.isStale && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#9a3412]">Stale cache copy</span>
                </>
              )}
            </div>

            <h1 className="mt-3 font-serif text-3xl font-medium leading-[1.15] tracking-tight text-[#1c1917] sm:text-4xl text-balance">
              {article.title}
            </h1>

            <p className="mt-4 text-lg leading-relaxed text-[#44403c] max-w-[65ch]">
              {article.summary}
            </p>

            {article.imageUrl && (
              <figure className="mt-8">
                <ArticleImage
                  src={article.imageUrl}
                  alt={article.imageAlt ?? article.title}
                  aspectClass="aspect-[16/9]"
                  category={article.category}
                  priority
                />
                <figcaption className="mt-2 font-serif text-xs italic text-[#78716c]">
                  Fig. 1 — {article.imageAlt ?? article.sourceName}
                </figcaption>
              </figure>
            )}

            <div className="my-8 border-t border-[#e4dfd6]" />

            <ArticleReaderSection
              articleId={article.id}
              initialContentHtml={safeContentHtml}
              initialReadingTimeMinutes={article.readingTimeMinutes}
              initialWordCount={initialWordCount}
              canonicalUrl={article.canonicalUrl}
              sourceName={article.sourceName}
              initialEnrichment={initialEnrichment}
            />

            <div className="mt-10 border-t border-[#e4dfd6] pt-6">
              <ArticleSourceActions
                sourceId={article.sourceId}
                sourceType={sourceType}
                canonicalUrl={article.canonicalUrl}
              />
            </div>
          </article>

          {/* Accession Metadata Sidebar */}
          <aside className="space-y-8 lg:col-span-4 lg:border-l lg:border-[#e4dfd6] lg:pl-8">
            <section>
              <h2 className="font-serif text-base font-medium text-[#1c1917]">Dispatch Record</h2>
              <dl className="mt-3 divide-y divide-[#e4dfd6] border-t border-b border-[#e4dfd6] text-xs">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Source</dt>
                  <dd className="text-right font-medium text-[#1e3a8a]">
                    <Link href={`/sources/${article.sourceId}`} className="hover:underline">
                      {article.sourceName}
                    </Link>
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Adapter</dt>
                  <dd className="text-right font-mono uppercase text-[#1c1917]">{sourceType}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Country</dt>
                  <dd className="text-right text-[#1c1917]">
                    {getCountryName(article.country)} ({article.country.toUpperCase()})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Tier</dt>
                  <dd className="text-right text-[#1c1917]">{formatTierLabel(article.sourceTier)}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Author</dt>
                  <dd className="text-right text-[#1c1917]">{article.author ?? 'Editorial Desk'}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Published</dt>
                  <dd className="text-right font-mono tabular-nums text-[#1c1917]">
                    {formatUtcDate(article.publishedAt)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Reading time</dt>
                  <dd className="text-right tabular-nums text-[#1c1917]">
                    {initialEnrichment?.readingTimeMinutes ?? article.readingTimeMinutes} min
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#78716c]">Cache retention</dt>
                  <dd className="text-right text-[#1c1917]">Ephemeral (60m max)</dd>
                </div>
              </dl>
              <p className="mt-3 font-mono text-[11px] break-all text-[#78716c]">
                ID: {article.id.slice(0, 24)}…
              </p>
            </section>

            {related.length > 0 && (
              <section>
                <h2 className="font-serif text-base font-medium text-[#1c1917]">
                  More in <span className="capitalize">{article.category}</span>
                </h2>
                <ul className="mt-3 divide-y divide-[#e4dfd6] border-t border-[#e4dfd6]">
                  {related.map((item) => (
                    <li key={item.id} className="py-3">
                      <Link
                        href={`/article/${item.id}`}
                        className="font-serif text-sm font-medium leading-snug text-[#1c1917] hover:text-[#1e3a8a]"
                      >
                        {item.title}
                      </Link>
                      <p className="mt-1 text-xs text-[#78716c]">
                        {item.sourceName} · {formatRelativeTime(item.publishedAt, renderedAtMs)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
