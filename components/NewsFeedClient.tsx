/**
 * Interactive 3-tier editorial broadsheet feed.
 * Progressive disclosure:
 *  - Filters: toggle button -> topic selector bar -> source/tier/language controls.
 *  - Cards: headline/source/time -> summary & image -> full article link.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { ChevronDown, ChevronUp, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { Article, NewsPage, PublicSource } from '@/lib/schemas';
import { TOPICS } from '@/lib/constants';
import { formatRelativeTime, formatTierLabel } from '@/lib/format';
import { ArticleImage } from './ArticleImage';

interface NewsFeedClientProps {
  initialPage: NewsPage;
  sources: PublicSource[];
}

export function NewsFeedClient({ initialPage, sources }: NewsFeedClientProps) {
  const [page, setPage] = useState<NewsPage>(initialPage);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Progressive disclosure level 2 & 3 for filters
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Active filter values
  const [category, setCategory] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [tier, setTier] = useState('');
  const [language, setLanguage] = useState('');

  // Expanded summaries for compact archive cards (level 2 disclosure)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [liveCount, setLiveCount] = useState(0);

  const fetchFeed = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('limit', '12');
        if (category) params.set('category', category);
        if (sourceId) params.set('source', sourceId);
        if (tier) params.set('tier', tier);
        if (language) params.set('language', language);
        if (opts?.cursor) params.set('cursor', opts.cursor);

        const res = await fetch(`/api/v1/news?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          data?: NewsPage;
          error?: { message: string; correlationId: string };
        };
        if (!res.ok || !json.data) {
          throw new Error(json.error?.message ?? 'Unable to load the current news window.');
        }
        setLiveCount(0);
        setPage((prev) =>
          opts?.append
            ? {
                ...json.data!,
                items: [...prev.items, ...json.data!.items],
              }
            : json.data!
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to refresh feed.');
      } finally {
        setLoading(false);
      }
    },
    [category, sourceId, tier, language]
  );

  // Sync filters when changed (skip redundant initial mount fetch)
  const hasFilters = Boolean(category || sourceId || tier || language);
  const [didInteract, setDidInteract] = useState(false);

  useEffect(() => {
    if (!didInteract) return;
    let active = true;
    const params = new URLSearchParams();
    params.set('limit', '12');
    if (category) params.set('category', category);
    if (sourceId) params.set('source', sourceId);
    if (tier) params.set('tier', tier);
    if (language) params.set('language', language);

    fetch(`/api/v1/news?${params.toString()}`, { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }: { ok: boolean; json: { data?: NewsPage; error?: { message: string } } }) => {
        if (!active) return;
        if (!ok || !json.data) {
          setError(json.error?.message ?? 'Unable to load the current news window.');
          return;
        }
        setError(null);
        setLiveCount(0);
        setPage(json.data);
      })
      .catch(() => {
        if (active) setError('Unable to refresh feed.');
      });
    return () => {
      active = false;
    };
  }, [category, sourceId, tier, language, didInteract]);

  // Listen to SSE feed updates for live arrival notice
  useEffect(() => {
    const es = new EventSource(`/api/v1/news/stream?cursor=${initialPage.feedSeq}`);
    es.addEventListener('news.batch', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { count?: number; seq?: number };
        if (typeof data.seq === 'number' && data.seq > page.feedSeq) {
          setLiveCount((c) => c + (data.count ?? 1));
        }
      } catch {
        // Ignore malformed SSE event chunks.
      }
    });
    return () => {
      es.close();
    };
  }, [initialPage.feedSeq, page.feedSeq]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetFilters = () => {
    setDidInteract(true);
    setCategory('');
    setSourceId('');
    setTier('');
    setLanguage('');
  };

  const leadStory: Article | undefined = page.items[0];
  const secondaryStories = page.items.slice(1, 4);
  const archiveStories = page.items.slice(4);

  return (
    <div className="space-y-10">
      {/* Masthead & Level-1 Filter Toggle */}
      <section className="border-b border-[#1c1917]/20 pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl lg:text-[2.75rem] text-balance">
              Live Edition
            </h1>
            <p className="mt-1.5 text-sm text-[#57534e]">
              <span className="whitespace-nowrap">{page.totalCached} dispatches</span>
              <span aria-hidden="true" className="mx-2 text-[#a8a29e]">·</span>
              <span className="whitespace-nowrap">{sources.length} sources</span>
              <span aria-hidden="true" className="mx-2 text-[#a8a29e]">·</span>
              <span className="whitespace-nowrap">30m fresh window</span>
              {page.isStale && (
                <>
                  <span aria-hidden="true" className="mx-2 text-[#a8a29e]">·</span>
                  <span className="font-medium text-[#9a3412] whitespace-nowrap">Stale cache</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {liveCount > 0 && (
              <button
                type="button"
                onClick={() => void fetchFeed()}
                className="inline-flex items-center gap-2 border border-[#1e3a8a] bg-[#1e3a8a] px-3.5 py-2 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#172554]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Load {liveCount} new {liveCount === 1 ? 'dispatch' : 'dispatches'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              className={`inline-flex items-center gap-2 border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filtersOpen || hasFilters
                  ? 'border-[#1c1917] bg-[#1c1917] text-[#fbf9f5]'
                  : 'border-[#d6cebe] bg-transparent text-[#1c1917] hover:border-[#1c1917]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters{hasFilters ? ' (Active)' : ''}
            </button>

            <button
              type="button"
              onClick={() => void fetchFeed()}
              disabled={loading}
              aria-label="Refresh feed"
              className="inline-flex items-center gap-2 border border-[#d6cebe] px-3.5 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:border-[#1c1917] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Progressive Disclosure Level 2: Topic Filters */}
        {filtersOpen && (
          <div className="mt-5 border-t border-[#e4dfd6] pt-4 space-y-4">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by topic">
              <button
                type="button"
                onClick={() => {
                  setDidInteract(true);
                  setCategory('');
                }}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  category === ''
                    ? 'bg-[#1c1917] text-[#fbf9f5]'
                    : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
                }`}
              >
                All topics
              </button>
              {TOPICS.map((topic) => (
                <button
                  key={topic.slug}
                  type="button"
                  onClick={() => {
                    setDidInteract(true);
                    setCategory(topic.slug);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    category === topic.slug
                      ? 'bg-[#1e3a8a] text-[#fbf9f5]'
                      : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
                  }`}
                >
                  {topic.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                aria-expanded={advancedOpen}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1e3a8a] hover:underline"
              >
                {advancedOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                More filters (source, tier, language)
              </button>

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-[#57534e] underline underline-offset-2 hover:text-[#1c1917]"
                >
                  Clear all filters
                </button>
              )}
            </div>

            {/* Progressive Disclosure Level 3: Source, Tier, Language */}
            {advancedOpen && (
              <div className="grid grid-cols-1 gap-4 border-t border-[#ebe6df] pt-4 sm:grid-cols-3">
                <label className="block text-xs text-[#57534e]">
                  <span className="mb-1 block font-medium text-[#1c1917]">Source</span>
                  <select
                    value={sourceId}
                    onChange={(e) => {
                      setDidInteract(true);
                      setSourceId(e.target.value);
                    }}
                    className="w-full border border-[#d6cebe] bg-[#fbf9f5] px-3 py-2 text-xs text-[#1c1917]"
                  >
                    <option value="">All sources</option>
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs text-[#57534e]">
                  <span className="mb-1 block font-medium text-[#1c1917]">Source Tier</span>
                  <select
                    value={tier}
                    onChange={(e) => {
                      setDidInteract(true);
                      setTier(e.target.value);
                    }}
                    className="w-full border border-[#d6cebe] bg-[#fbf9f5] px-3 py-2 text-xs text-[#1c1917]"
                  >
                    <option value="">All tiers</option>
                    <option value="tier1">Primary Wire (Tier 1)</option>
                    <option value="tier2">Verified Dispatch (Tier 2)</option>
                    <option value="tier3">Specialist Feed (Tier 3)</option>
                  </select>
                </label>

                <label className="block text-xs text-[#57534e]">
                  <span className="mb-1 block font-medium text-[#1c1917]">Language</span>
                  <select
                    value={language}
                    onChange={(e) => {
                      setDidInteract(true);
                      setLanguage(e.target.value);
                    }}
                    className="w-full border border-[#d6cebe] bg-[#fbf9f5] px-3 py-2 text-xs text-[#1c1917]"
                  >
                    <option value="">All languages</option>
                    <option value="en">English (en)</option>
                  </select>
                </label>
              </div>
            )}
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="border border-[#9a3412]/30 bg-[#9a3412]/5 px-4 py-3 text-sm text-[#9a3412]"
        >
          {error}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && page.items.length === 0 && (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12" aria-busy="true">
          <div className="space-y-4 lg:col-span-7">
            <div className="aspect-[16/9] w-full animate-pulse bg-[#e8e2d6]" />
            <div className="h-8 w-4/5 animate-pulse bg-[#e8e2d6]" />
            <div className="h-4 w-full animate-pulse bg-[#e8e2d6]" />
          </div>
          <div className="space-y-6 lg:col-span-5">
            {[1, 2, 3].map((k) => (
              <div key={k} className="space-y-2 border-b border-[#e4dfd6] pb-4">
                <div className="h-4 w-1/3 animate-pulse bg-[#e8e2d6]" />
                <div className="h-6 w-5/6 animate-pulse bg-[#e8e2d6]" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!loading && page.items.length === 0 && (
        <div className="border border-[#e4dfd6] bg-[#f4f0e8]/50 px-6 py-14 text-center">
          <h2 className="font-serif text-xl font-medium text-[#1c1917]">No matching dispatches</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#57534e]">
            No active articles in the current 60-minute cache window match your selected filters.
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-5 border border-[#1c1917] bg-[#1c1917] px-4 py-2 text-xs font-medium text-[#fbf9f5]"
            >
              Reset filters
            </button>
          )}
        </div>
      )}

      {/* Tier 1 (Lead Story) + Tier 2 (Secondary Features) */}
      {leadStory && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          aria-label="Lead and featured coverage"
          className="grid grid-cols-1 gap-8 border-b border-[#e4dfd6] pb-12 lg:grid-cols-12 lg:items-stretch"
        >
          {/* Lead Story */}
          <article className="group flex flex-col lg:col-span-7 lg:pr-6 lg:border-r lg:border-[#e4dfd6]">
            <Link href={`/article/${leadStory.id}`} className="block overflow-hidden">
              <ArticleImage
                src={leadStory.imageUrl}
                alt={leadStory.imageAlt ?? leadStory.title}
                aspectClass="aspect-[16/9]"
                category={leadStory.category}
                priority
              />
            </Link>

            <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534e]">
              <span className="font-medium capitalize text-[#1e3a8a]">{leadStory.category}</span>
              <span aria-hidden="true">·</span>
              <span>{leadStory.sourceName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatRelativeTime(leadStory.publishedAt)}</span>
              {leadStory.isStale && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#9a3412]">Stale</span>
                </>
              )}
            </div>

            <h2 className="mt-2 font-serif text-2xl font-medium leading-[1.18] tracking-tight text-[#1c1917] sm:text-3xl lg:text-[2.15rem] text-balance">
              <Link
                href={`/article/${leadStory.id}`}
                className="transition-colors hover:text-[#1e3a8a]"
              >
                {leadStory.title}
              </Link>
            </h2>

            <p className="mt-3 text-[15px] leading-relaxed text-[#44403c] max-w-[65ch]">
              {leadStory.summary}
            </p>

            <div className="mt-4 flex items-center gap-4 text-xs text-[#57534e]">
              <span>{leadStory.author ?? formatTierLabel(leadStory.sourceTier)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{leadStory.readingTimeMinutes} min read</span>
              <Link
                href={`/article/${leadStory.id}`}
                className="ml-auto font-medium text-[#1c1917] underline underline-offset-4 hover:text-[#1e3a8a]"
              >
                Read dispatch
              </Link>
            </div>
          </article>

          {/* Secondary Features */}
          <div className="flex flex-col divide-y divide-[#e4dfd6] lg:col-span-5">
            {secondaryStories.map((story) => (
              <article key={story.id} className="group py-5 first:pt-0 last:pb-0">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-start">
                  <div className="sm:col-span-8">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#57534e]">
                      <span className="font-medium capitalize text-[#1e3a8a]">{story.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(story.publishedAt)}
                      </span>
                    </div>
                    <h3 className="mt-1.5 font-serif text-lg font-medium leading-snug text-[#1c1917] text-balance">
                      <Link
                        href={`/article/${story.id}`}
                        className="transition-colors hover:text-[#1e3a8a]"
                      >
                        {story.title}
                      </Link>
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#57534e] line-clamp-2">
                      {story.summary}
                    </p>
                    <p className="mt-2 text-xs text-[#78716c]">
                      {story.sourceName}
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="tabular-nums">{story.readingTimeMinutes} min</span>
                    </p>
                  </div>
                  <Link href={`/article/${story.id}`} className="sm:col-span-4 block overflow-hidden">
                    <ArticleImage
                      src={story.imageUrl}
                      alt={story.imageAlt ?? story.title}
                      aspectClass="aspect-[4/3]"
                      category={story.category}
                    />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </motion.section>
      )}

      {/* Tier 3: Latest Wire Rows with Progressive Disclosure */}
      {archiveStories.length > 0 && (
        <section aria-label="Latest wire dispatches">
          <div className="mb-5 flex items-baseline justify-between border-b border-[#1c1917]/20 pb-2.5">
            <h2 className="font-serif text-xl font-medium text-[#1c1917]">Latest Wire</h2>
            <span className="font-mono text-xs tabular-nums text-[#78716c]">
              Showing {archiveStories.length} additional items
            </span>
          </div>

          <ul className="divide-y divide-[#e4dfd6]">
            {archiveStories.map((story) => {
              const expanded = expandedIds.has(story.id);
              return (
                <li key={story.id} className="py-5">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-start">
                    <div className="md:col-span-3 text-xs text-[#57534e]">
                      <p className="font-medium capitalize text-[#1e3a8a]">{story.category}</p>
                      <p className="mt-0.5 text-[#78716c]">{story.sourceName}</p>
                      <p className="mt-0.5 font-mono tabular-nums text-[#78716c]">
                        {formatRelativeTime(story.publishedAt)}
                      </p>
                    </div>

                    <div className="md:col-span-7">
                      <h3 className="font-serif text-lg font-medium leading-snug text-[#1c1917]">
                        <Link
                          href={`/article/${story.id}`}
                          className="transition-colors hover:text-[#1e3a8a]"
                        >
                          {story.title}
                        </Link>
                      </h3>

                      {expanded && (
                        <div className="mt-2.5 space-y-2 text-sm leading-relaxed text-[#44403c]">
                          <p>{story.summary}</p>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#78716c]">
                            <span>{story.author ?? formatTierLabel(story.sourceTier)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{story.readingTimeMinutes} min read</span>
                            <Link
                              href={`/article/${story.id}`}
                              className="font-medium text-[#1e3a8a] underline underline-offset-2"
                            >
                              Open full dispatch
                            </Link>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex md:col-span-2 md:justify-end">
                      <button
                        type="button"
                        onClick={() => toggleExpand(story.id)}
                        aria-expanded={expanded}
                        aria-label={expanded ? `Hide summary for ${story.title}` : `Show summary for ${story.title}`}
                        className="inline-flex items-center gap-1 border border-[#e4dfd6] px-3 py-1.5 text-xs font-medium text-[#44403c] transition-colors hover:border-[#1c1917] hover:text-[#1c1917] whitespace-nowrap"
                      >
                        {expanded ? 'Hide preview' : 'Preview'}
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {page.nextCursor && (
        <div className="flex justify-center pt-4">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchFeed({ cursor: page.nextCursor, append: true })}
            className="border border-[#1c1917] px-6 py-2.5 text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#1c1917] hover:text-[#fbf9f5] disabled:opacity-50"
          >
            {loading ? 'Loading more...' : 'Load older cached dispatches'}
          </button>
        </div>
      )}
    </div>
  );
}
