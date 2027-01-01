'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Code2, Copy, Rss, Server } from 'lucide-react';
import { formatRelativeTime, formatTierLabel, formatUtcDate } from '@/lib/format';
import type { Article, PublicSource } from '@/lib/schemas';
import {
  buildJsonFeedPreview,
  buildRssPreviewXml,
  getSourceTypeBehavior,
} from '@/lib/source-links';
import { PaginationBar } from './PaginationBar';

const SOURCE_PAGE_SIZE = 12;

interface SourceDetailClientProps {
  source: PublicSource;
  articles: Article[];
  initialView?: 'dispatches' | 'inspect';
  renderedAtMs?: number;
}

export function SourceDetailClient({
  source,
  articles,
  initialView = 'dispatches',
  renderedAtMs,
}: SourceDetailClientProps) {
  const behavior = getSourceTypeBehavior(source.type);
  const [view, setView] = useState<'dispatches' | 'inspect'>(initialView);
  const [pageNumber, setPageNumber] = useState(1);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => renderedAtMs ?? 0);

  const totalPages = Math.max(1, Math.ceil(articles.length / SOURCE_PAGE_SIZE));
  const safePageNumber = Math.min(pageNumber, totalPages);
  const visibleArticles = articles.slice(
    (safePageNumber - 1) * SOURCE_PAGE_SIZE,
    safePageNumber * SOURCE_PAGE_SIZE
  );

  useEffect(() => {
    const initialTick = window.setTimeout(() => {
      setNowMs(Date.now());
    }, 1000);
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => {
      window.clearTimeout(initialTick);
      window.clearInterval(interval);
    };
  }, []);

  const apiPullPath = `/api/v1/news?source=${encodeURIComponent(source.id)}`;
  const ssePath = '/api/v1/news/stream';

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable in restricted browser context.
    }
  };

  const formattedPayload =
    source.type === 'rss'
      ? buildRssPreviewXml(source, articles)
      : source.type === 'json'
        ? buildJsonFeedPreview(source, articles)
        : '';

  const TypeIcon =
    source.type === 'rss' ? Rss : source.type === 'json' ? Code2 : Server;

  return (
    <div className="space-y-8">
      {/* Masthead */}
      <header className="border-b border-[#1c1917]/20 pb-6">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#57534e]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#1e3a8a]">
            <TypeIcon className="h-3.5 w-3.5" />
            {behavior.label}
          </span>
          <span aria-hidden="true">·</span>
          <span className="capitalize">{source.category}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono uppercase text-[#1c1917]">{source.country}</span>
          <span aria-hidden="true">·</span>
          <span>{formatTierLabel(source.tier)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono uppercase">{source.language}</span>
        </div>

        <h1 className="mt-3 font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl">
          {source.name}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#57534e]">
          {behavior.description}
        </p>

        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[#e4dfd6] pt-4 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-[#78716c]">Status</dt>
            <dd className="mt-0.5 font-medium text-[#1c1917]">
              {source.lastStatus === 'ok'
                ? 'Healthy'
                : source.lastStatus === 'degraded'
                  ? 'Serving stale'
                  : source.lastStatus === 'error'
                    ? 'Unavailable'
                    : 'Pending'}
            </dd>
          </div>
          <div>
            <dt className="text-[#78716c]">Cached dispatches</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-[#1c1917]">{articles.length}</dd>
          </div>
          <div>
            <dt className="text-[#78716c]">Last sync</dt>
            <dd className="mt-0.5 font-mono tabular-nums text-[#1c1917]">
              {source.lastFetchAt
                ? formatRelativeTime(source.lastFetchAt, nowMs || Date.parse(source.lastFetchAt))
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[#78716c]">Retention</dt>
            <dd className="mt-0.5 text-[#1c1917]">30m fresh / 60m max</dd>
          </div>
        </dl>
      </header>

      {/* Type-aware view switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e4dfd6]">
        <div role="tablist" aria-label="Source view modes" className="flex items-center gap-6">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'dispatches'}
            onClick={() => setView('dispatches')}
            className={`border-b-2 pb-3 text-sm font-medium transition-colors ${
              view === 'dispatches'
                ? 'border-[#1c1917] text-[#1c1917]'
                : 'border-transparent text-[#78716c] hover:text-[#1c1917]'
            }`}
          >
            Readable Dispatches ({articles.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'inspect'}
            onClick={() => setView('inspect')}
            className={`border-b-2 pb-3 text-sm font-medium transition-colors ${
              view === 'inspect'
                ? 'border-[#1c1917] text-[#1c1917]'
                : 'border-transparent text-[#78716c] hover:text-[#1c1917]'
            }`}
          >
            {behavior.previewTabLabel}
          </button>
        </div>

        <Link
          href={apiPullPath}
          target="_blank"
          rel="noopener noreferrer"
          className="pb-3 font-mono text-xs text-[#1e3a8a] hover:underline whitespace-nowrap"
        >
          {apiPullPath}
        </Link>
      </div>

      {view === 'dispatches' ? (
        articles.length === 0 ? (
          <div className="border border-[#e4dfd6] bg-white px-6 py-12 text-center">
            <p className="font-serif text-lg text-[#1c1917]">No active dispatches in cache</p>
            <p className="mt-1.5 text-sm text-[#57534e]">
              Articles from this source expire automatically after the 60-minute ephemeral window.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <ul className="divide-y divide-[#e4dfd6] border border-[#e4dfd6] bg-white">
              {visibleArticles.map((article) => (
                <li key={article.id} className="p-5 sm:p-6 transition-colors hover:bg-[#fbf9f5]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534e]">
                    <span className="font-mono tabular-nums">
                      {formatUtcDate(article.publishedAt)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{article.author ?? 'Editorial Desk'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{article.readingTimeMinutes} min read</span>
                    {article.isStale && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#9a3412]">Stale copy</span>
                      </>
                    )}
                  </div>

                  <h2 className="mt-2 font-serif text-xl font-medium leading-snug text-[#1c1917]">
                    <Link href={`/article/${article.id}`} className="hover:text-[#1e3a8a]">
                      {article.title}
                    </Link>
                  </h2>

                  <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-[#44403c]">
                    {article.summary}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#78716c]">
                      {article.tags.map((tag) => (
                        <span key={tag} className="font-mono">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    <Link
                      href={`/article/${article.id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1c1917] hover:text-[#1e3a8a] whitespace-nowrap"
                    >
                      Read dispatch
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>

            <PaginationBar
              pageNumber={safePageNumber}
              pageSize={SOURCE_PAGE_SIZE}
              itemCount={visibleArticles.length}
              totalItems={articles.length}
              hasPrevious={safePageNumber > 1}
              hasNext={safePageNumber < totalPages}
              itemLabel="dispatches"
              onPrevious={() => setPageNumber((prev) => Math.max(1, prev - 1))}
              onNext={() => setPageNumber((prev) => Math.min(totalPages, prev + 1))}
            />
          </div>
        )
      ) : source.type === 'provider' ? (
        <section className="space-y-6 border border-[#e4dfd6] bg-white p-6">
          <div>
            <h2 className="font-serif text-xl font-medium text-[#1c1917]">
              Provider API Integration
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-[#57534e]">
              Provider endpoints require server-side credentials stored encrypted in NEWSLEE. Raw
              upstream URLs and keys are never exposed to browsers; consume normalized dispatches
              through the versioned API below.
            </p>
          </div>

          <dl className="divide-y divide-[#ebe6df] border-t border-b border-[#ebe6df] text-xs">
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-3">
              <dt className="text-[#78716c]">Pull endpoint</dt>
              <dd className="font-mono text-[#1c1917] sm:col-span-2 break-all">{apiPullPath}</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-3">
              <dt className="text-[#78716c]">Real-time SSE stream</dt>
              <dd className="font-mono text-[#1c1917] sm:col-span-2 break-all">{ssePath}</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-3">
              <dt className="text-[#78716c]">Required API scope</dt>
              <dd className="font-mono text-[#1c1917] sm:col-span-2">news:read</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-3">
              <dt className="text-[#78716c]">Upstream credentials</dt>
              <dd className="text-[#1c1917] sm:col-span-2">Encrypted write-only (server-side)</dd>
            </div>
          </dl>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#57534e]">Example pull request</span>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'curl',
                    `curl -H "Authorization: Bearer <API_KEY>" "${apiPullPath}"`
                  )
                }
                className="inline-flex items-center gap-1.5 border border-[#d6d3d1] px-2.5 py-1 text-xs font-medium text-[#1c1917] hover:bg-[#f4f0e8]"
              >
                {copiedKey === 'curl' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === 'curl' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="overflow-x-auto border border-[#e4dfd6] bg-[#fbf9f5] p-4 font-mono text-xs leading-relaxed text-[#1c1917]">
              {`curl -H "Authorization: Bearer <API_KEY>" "${apiPullPath}"`}
            </pre>
          </div>
        </section>
      ) : (
        <section className="space-y-3 border border-[#e4dfd6] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-medium text-[#1c1917]">
                {source.type === 'rss' ? 'Normalized RSS 2.0 Preview' : 'Normalized JSON Feed 1.1 Preview'}
              </h2>
              <p className="text-xs text-[#57534e]">
                Generated on the fly from sanitized ephemeral cache entries.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyText('payload', formattedPayload)}
              className="inline-flex items-center gap-1.5 border border-[#1c1917] px-3 py-1.5 text-xs font-medium text-[#1c1917] hover:bg-[#1c1917] hover:text-[#fbf9f5]"
            >
              {copiedKey === 'payload' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'payload' ? 'Copied' : `Copy ${source.type.toUpperCase()}`}
            </button>
          </div>

          <pre className="max-h-[540px] overflow-y-auto whitespace-pre-wrap break-words border border-[#e4dfd6] bg-[#fbf9f5] p-4 font-mono text-xs leading-relaxed text-[#292524]">
            {formattedPayload}
          </pre>
        </section>
      )}
    </div>
  );
}
