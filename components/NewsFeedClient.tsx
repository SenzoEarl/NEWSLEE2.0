/**
 * Interactive 3-tier editorial broadsheet feed with real-time multi-source sync and country filtering.
 * Progressive disclosure:
 *  - Level 1: Masthead, live auto-update toggle, country & active feeds bars.
 *  - Level 2: Topic selector + expandable archive dispatch summaries.
 *  - Level 3: Source, tier, and language advanced filters + full article reader link.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { ChevronDown, ChevronUp, Globe2, Radio, RefreshCw, SlidersHorizontal, Zap } from 'lucide-react';
import {
  classifyBreakingUrgency,
  formatBreakingUrgencyLabel,
  summarizeBreakingCounts,
} from '@/lib/breaking';
import type { Article, CountrySummary, NewsPage, PublicSource } from '@/lib/schemas';
import { DEFAULT_NEWS_LIMIT, LIVE_SYNC_INTERVAL_MS, TOPICS } from '@/lib/constants';
import { formatRelativeTime, formatTierLabel } from '@/lib/format';
import { ArticleImage } from './ArticleImage';
import { PaginationBar } from './PaginationBar';

interface NewsFeedClientProps {
  initialPage: NewsPage;
  initialSources: PublicSource[];
  initialCountries: CountrySummary[];
  renderedAtMs?: number;
}

const HOME_FEED_LIMIT = DEFAULT_NEWS_LIMIT;

function selectDiverseHeroStories(
  items: Article[],
  diverseBySource: boolean
): {
  leadStory: Article | undefined;
  secondaryStories: Article[];
  archiveStories: Article[];
} {
  if (!diverseBySource || items.length <= 4) {
    return {
      leadStory: items[0],
      secondaryStories: items.slice(1, 4),
      archiveStories: items.slice(4),
    };
  }

  const hero: Article[] = [];
  const seenSources = new Set<string>();
  const usedIds = new Set<string>();

  for (const item of items) {
    if (hero.length >= 4) break;
    if (!seenSources.has(item.sourceId)) {
      seenSources.add(item.sourceId);
      usedIds.add(item.id);
      hero.push(item);
    }
  }

  for (const item of items) {
    if (hero.length >= 4) break;
    if (!usedIds.has(item.id)) {
      usedIds.add(item.id);
      hero.push(item);
    }
  }

  if (hero.length > 1 && !hero[0]?.imageUrl) {
    const firstWithImageIdx = hero.findIndex((item) => Boolean(item.imageUrl));
    if (firstWithImageIdx > 0) {
      const [visualLead] = hero.splice(firstWithImageIdx, 1);
      if (visualLead) {
        hero.unshift(visualLead);
      }
    }
  }

  return {
    leadStory: hero[0],
    secondaryStories: hero.slice(1, 4),
    archiveStories: items.filter((item) => !usedIds.has(item.id)),
  };
}

export function NewsFeedClient({
  initialPage,
  initialSources,
  initialCountries,
  renderedAtMs,
}: NewsFeedClientProps) {
  const [page, setPage] = useState<NewsPage>(initialPage);
  const [sources, setSources] = useState<PublicSource[]>(initialSources);
  const [countries, setCountries] = useState<CountrySummary[]>(initialCountries);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveMode, setLiveMode] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => renderedAtMs ?? 0);

  // Cursor-based pagination state (index 0 is always page 1's null cursor)
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
  const [pageNumber, setPageNumber] = useState(1);

  // Progressive disclosure level 2 & 3 for filters
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Active filter values
  const [breakingOnly, setBreakingOnly] = useState(false);
  const [country, setCountry] = useState('');
  const [category, setCategory] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [tier, setTier] = useState('');
  const [language, setLanguage] = useState('');

  // Expanded summaries for compact archive cards (level 2 disclosure)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [liveCount, setLiveCount] = useState(0);

  const feedTopRef = useRef<HTMLDivElement>(null);
  const feedSeqRef = useRef(initialPage.feedSeq);
  useEffect(() => {
    feedSeqRef.current = page.feedSeq;
  }, [page.feedSeq]);

  const liveModeRef = useRef(liveMode);
  useEffect(() => {
    liveModeRef.current = liveMode;
  }, [liveMode]);

  const pageNumberRef = useRef(pageNumber);
  useEffect(() => {
    pageNumberRef.current = pageNumber;
  }, [pageNumber]);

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

  const refreshMeta = useCallback(async () => {
    try {
      const [countriesRes, sourcesRes] = await Promise.all([
        fetch('/api/v1/countries', { cache: 'no-store' }),
        fetch('/api/v1/sources', { cache: 'no-store' }),
      ]);
      if (countriesRes.ok) {
        const json = (await countriesRes.json()) as { data?: { countries: CountrySummary[] } };
        if (json.data?.countries) {
          setCountries(json.data.countries);
        }
      }
      if (sourcesRes.ok) {
        const json = (await sourcesRes.json()) as { data?: { sources: PublicSource[] } };
        if (json.data?.sources) {
          setSources(json.data.sources);
        }
      }
    } catch {
      // Keep last known metadata when transient request fails.
    }
  }, []);

  const fetchFeed = useCallback(
    async (opts?: { cursor?: string | null; resetPage?: boolean; silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('limit', String(HOME_FEED_LIMIT));
        params.set('sort', 'breaking');
        if (breakingOnly) params.set('breaking', '1');
        if (country) params.set('country', country);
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
          throw new Error(json.error?.message ?? 'Unable to load the current breaking news window.');
        }
        setLiveCount(0);
        if (opts?.resetPage) {
          setCursorHistory([null]);
          setPageNumber(1);
        }
        setPage(json.data);
        return json.data;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to refresh breaking wire.');
        return null;
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [breakingOnly, country, category, sourceId, tier, language]
  );

  const triggerLiveSync = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setSyncing(true);
      try {
        const res = await fetch('/api/v1/news/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const json = (await res.json()) as {
          data?: {
            skipped: boolean;
            syncedSources: number;
            newArticles: number;
            feedSeq: number;
            syncedAt: string;
          };
        };
        if (res.ok && json.data) {
          setLastSyncedAt(json.data.syncedAt);
          const hasNew = json.data.newArticles > 0 || json.data.feedSeq > feedSeqRef.current;
          if (hasNew) {
            if (pageNumberRef.current === 1) {
              await Promise.all([
                fetchFeed({ resetPage: true, silent: Boolean(opts?.silent) }),
                refreshMeta(),
              ]);
            } else {
              setLiveCount((prev) => prev + Math.max(1, json.data!.newArticles));
              await refreshMeta();
            }
          } else if (!opts?.silent) {
            await Promise.all([
              fetchFeed({ resetPage: true, silent: false }),
              refreshMeta(),
            ]);
          }
        }
      } catch {
        // Keep current cached edition visible if live sync encounters transient error.
      } finally {
        if (!opts?.silent) setSyncing(false);
      }
    },
    [fetchFeed, refreshMeta]
  );

  // Sync filters when changed (skip redundant initial mount fetch)
  const hasFilters = Boolean(breakingOnly || country || category || sourceId || tier || language);
  const [didInteract, setDidInteract] = useState(false);

  useEffect(() => {
    if (!didInteract) return;
    let active = true;
    const params = new URLSearchParams();
    params.set('limit', String(HOME_FEED_LIMIT));
    params.set('sort', 'breaking');
    if (breakingOnly) params.set('breaking', '1');
    if (country) params.set('country', country);
    if (category) params.set('category', category);
    if (sourceId) params.set('source', sourceId);
    if (tier) params.set('tier', tier);
    if (language) params.set('language', language);

    fetch(`/api/v1/news?${params.toString()}`, { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }: { ok: boolean; json: { data?: NewsPage; error?: { message: string } } }) => {
        if (!active) return;
        if (!ok || !json.data) {
          setError(json.error?.message ?? 'Unable to load the current breaking news window.');
          return;
        }
        setError(null);
        setLiveCount(0);
        setCursorHistory([null]);
        setPageNumber(1);
        setPage(json.data);
      })
      .catch(() => {
        if (active) setError('Unable to refresh breaking wire.');
      });
    return () => {
      active = false;
    };
  }, [breakingOnly, country, category, sourceId, tier, language, didInteract]);

  // Continuous live synchronization across all active sources and feeds
  useEffect(() => {
    if (!liveMode) return;
    const initialTimer = window.setTimeout(() => {
      void triggerLiveSync({ silent: true });
    }, 150);
    const intervalTimer = window.setInterval(() => {
      void triggerLiveSync({ silent: true });
    }, LIVE_SYNC_INTERVAL_MS);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalTimer);
    };
  }, [liveMode, triggerLiveSync]);

  // Listen to SSE feed updates; auto-apply on page 1 when Live mode is enabled, otherwise show arrival banner
  useEffect(() => {
    const es = new EventSource(`/api/v1/news/stream?cursor=${initialPage.feedSeq}`);
    es.addEventListener('news.batch', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { count?: number; seq?: number };
        if (typeof data.seq === 'number' && data.seq > feedSeqRef.current) {
          if (liveModeRef.current && pageNumberRef.current === 1) {
            void fetchFeed({ resetPage: true, silent: true });
            void refreshMeta();
          } else {
            setLiveCount((c) => c + (data.count ?? 1));
            void refreshMeta();
          }
        }
      } catch {
        // Ignore malformed SSE event chunks.
      }
    });
    return () => {
      es.close();
    };
  }, [initialPage.feedSeq, fetchFeed, refreshMeta]);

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
    setBreakingOnly(false);
    setCountry('');
    setCategory('');
    setSourceId('');
    setTier('');
    setLanguage('');
  };

  const handleNextPage = async () => {
    if (!page.nextCursor || loading) return;
    const nextCursor = page.nextCursor;
    const nextPage = pageNumber + 1;
    const loaded = await fetchFeed({ cursor: nextCursor });
    if (loaded) {
      setCursorHistory((prev) => {
        const updated = prev.slice(0, pageNumber);
        updated[pageNumber] = nextCursor;
        return updated;
      });
      setPageNumber(nextPage);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePreviousPage = async () => {
    if (pageNumber <= 1 || loading) return;
    const prevPage = pageNumber - 1;
    const prevCursor = cursorHistory[prevPage - 1] ?? null;
    const loaded = await fetchFeed({ cursor: prevCursor });
    if (loaded) {
      setPageNumber(prevPage);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const activeCountries = countries.filter((c) => c.articleCount > 0 || c.sourceCount > 0);
  const activeSourceCount = sources.filter((s) => s.articleCount > 0).length;
  const isFirstPage = pageNumber === 1;
  const { leadStory, secondaryStories, archiveStories } = isFirstPage
    ? selectDiverseHeroStories(page.items, !sourceId && !country)
    : { leadStory: undefined, secondaryStories: [] as Article[], archiveStories: page.items };
  const activeNowMs = nowMs || (page.items[0] ? Date.parse(page.items[0].publishedAt) : 0);
  const breakingSummary = summarizeBreakingCounts(page.items, activeNowMs);
  const latestFlash = page.items.find(
    (item) => classifyBreakingUrgency(item, activeNowMs) === 'flash'
  );
  const leadUrgency = leadStory ? classifyBreakingUrgency(leadStory, activeNowMs) : 'standard';

  return (
    <div ref={feedTopRef} className="space-y-8 scroll-mt-24">
      {/* Masthead & Live Controls */}
      <section className="border-b border-[#1c1917]/20 pb-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
          <div className="min-w-0 flex-1">
            <h1 className="font-serif text-3xl font-medium tracking-tight text-[#1c1917] sm:text-4xl lg:text-[2.75rem] text-balance">
              Breaking News
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#57534e]">
              {isFirstPage ? (
                <span className="font-medium text-[#9a3412] tabular-nums whitespace-nowrap">
                  {breakingSummary.flashCount} flash {breakingSummary.flashCount === 1 ? 'alert' : 'alerts'}
                </span>
              ) : (
                <span className="font-medium text-[#1c1917] tabular-nums whitespace-nowrap">
                  Page {pageNumber} of {Math.max(1, Math.ceil(page.totalMatched / HOME_FEED_LIMIT))}
                </span>
              )}
              <span className="inline-flex items-center gap-2 tabular-nums whitespace-nowrap">
                <span aria-hidden="true" className="text-[#a8a29e]">·</span>
                {page.totalCached} live items
              </span>
              <span className="inline-flex items-center gap-2 tabular-nums whitespace-nowrap">
                <span aria-hidden="true" className="text-[#a8a29e]">·</span>
                {activeSourceCount}/{sources.length} wires live
              </span>
              <span className="inline-flex items-center gap-2 tabular-nums whitespace-nowrap">
                <span aria-hidden="true" className="text-[#a8a29e]">·</span>
                {activeCountries.length} regions
              </span>
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span aria-hidden="true" className="text-[#a8a29e]">·</span>
                30m fresh
              </span>
              {lastSyncedAt && (
                <span className="font-mono text-xs tabular-nums text-[#78716c] whitespace-nowrap">
                  Synced {formatRelativeTime(lastSyncedAt, nowMs || Date.parse(lastSyncedAt))}
                </span>
              )}
              {page.isStale && (
                <span className="font-medium text-[#9a3412] whitespace-nowrap">
                  Stale cache
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
            {liveCount > 0 && (
              <button
                type="button"
                onClick={() => void fetchFeed({ resetPage: true })}
                className="inline-flex items-center gap-1.5 border border-[#9a3412] bg-[#9a3412] px-3 py-1.5 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#7c2d12] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Load {liveCount} {liveCount === 1 ? 'bulletin' : 'bulletins'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setDidInteract(true);
                setBreakingOnly((prev) => !prev);
              }}
              aria-pressed={breakingOnly}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                breakingOnly
                  ? 'border-[#9a3412] bg-[#9a3412] text-[#fbf9f5]'
                  : 'border-[#d6cebe] bg-transparent text-[#1c1917] hover:border-[#9a3412]'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              Breaking only
            </button>

            <button
              type="button"
              onClick={() => setLiveMode((prev) => !prev)}
              aria-pressed={liveMode}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                liveMode
                  ? 'border-[#1e3a8a] bg-[#1e3a8a]/10 text-[#1e3a8a]'
                  : 'border-[#d6cebe] bg-transparent text-[#57534e] hover:border-[#1c1917] hover:text-[#1c1917]'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              {liveMode ? 'Live sync: On' : 'Live sync: Paused'}
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
              onClick={() => void triggerLiveSync({ silent: false })}
              disabled={loading || syncing}
              aria-label="Sync and refresh all breaking wires"
              className="inline-flex items-center gap-1.5 border border-[#d6cebe] px-3 py-1.5 text-xs font-medium text-[#1c1917] transition-colors hover:border-[#1c1917] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading || syncing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Always-accessible Country Filter Bar & Active Feeds Strip */}
        <div className="mt-5 space-y-3 border-t border-[#e4dfd6] pt-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534e]">
                <Globe2 className="h-3.5 w-3.5 text-[#1e3a8a]" />
                Countries ({activeCountries.length} live)
              </span>
              <label className="flex items-center gap-2 text-xs text-[#57534e]">
                <span className="sr-only">Select any country</span>
                <select
                  aria-label="Select any country"
                  value={country}
                  onChange={(e) => {
                    setDidInteract(true);
                    setCountry(e.target.value);
                  }}
                  className="border border-[#d6cebe] bg-[#fbf9f5] px-2.5 py-1 text-xs text-[#1c1917]"
                >
                  <option value="">All countries ({countries.length})</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code.toUpperCase()}){c.articleCount > 0 ? ` · ${c.articleCount}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by country">
              <button
                type="button"
                onClick={() => {
                  setDidInteract(true);
                  setCountry('');
                }}
                className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  country === ''
                    ? 'bg-[#1c1917] text-[#fbf9f5]'
                    : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
                }`}
              >
                All countries
              </button>
              {activeCountries.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => {
                    setDidInteract(true);
                    setCountry(c.code);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    country === c.code
                      ? 'bg-[#1e3a8a] text-[#fbf9f5]'
                      : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
                  }`}
                >
                  <span className="font-mono uppercase">{c.code}</span>
                  <span className="mx-1 opacity-60">·</span>
                  <span>{c.code === 'global' ? 'Global' : c.name}</span>
                  {c.articleCount > 0 && (
                    <span className="ml-1.5 font-mono text-[11px] opacity-75">
                      ({c.articleCount})
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* All active wires strip */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Filter by breaking wire">
            <span className="mr-1 font-medium text-[#57534e]">Wires:</span>
            <button
              type="button"
              onClick={() => {
                setDidInteract(true);
                setSourceId('');
              }}
              className={`border px-2 py-0.5 text-xs transition-colors whitespace-nowrap ${
                sourceId === ''
                  ? 'border-[#1c1917] bg-[#1c1917] text-[#fbf9f5]'
                  : 'border-[#e4dfd6] bg-white text-[#44403c] hover:border-[#1c1917]'
              }`}
            >
              All wires ({sources.length})
            </button>
            {sources.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setDidInteract(true);
                  setSourceId(s.id);
                }}
                className={`border px-2 py-0.5 text-xs transition-colors whitespace-nowrap ${
                  sourceId === s.id
                    ? 'border-[#1e3a8a] bg-[#1e3a8a] text-[#fbf9f5]'
                    : 'border-[#e4dfd6] bg-white text-[#44403c] hover:border-[#1c1917]'
                }`}
              >
                <span>{s.name}</span>
                <span className="ml-1 font-mono text-[10px] uppercase opacity-75">
                  [{s.country}]
                </span>
                <span className="ml-1 font-mono text-[10px] tabular-nums opacity-70">
                  ({s.articleCount})
                </span>
              </button>
            ))}
          </div>

          {latestFlash && (
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 border-t border-[#e4dfd6] pt-3 text-xs">
              <span className="font-semibold text-[#9a3412] whitespace-nowrap">Flash alert</span>
              <span aria-hidden="true" className="text-[#a8a29e]">·</span>
              <Link
                href={`/article/${latestFlash.id}`}
                className="font-serif text-sm font-medium text-[#1c1917] transition-colors hover:text-[#1e3a8a]"
              >
                {latestFlash.title}
              </Link>
              <span aria-hidden="true" className="text-[#a8a29e]">·</span>
              <span className="font-mono text-[11px] uppercase text-[#57534e]">{latestFlash.country}</span>
              <span aria-hidden="true" className="text-[#a8a29e]">·</span>
              <span className="font-mono text-[11px] tabular-nums text-[#78716c]">
                {formatRelativeTime(latestFlash.publishedAt, nowMs || Date.parse(latestFlash.publishedAt))}
              </span>
            </div>
          )}
        </div>

        {/* Progressive Disclosure Level 2: Topic Filters */}
        {filtersOpen && (
          <div className="mt-4 border-t border-[#e4dfd6] pt-4 space-y-4">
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
                        {s.name} ({s.country.toUpperCase()})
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
          <h2 className="font-serif text-xl font-medium text-[#1c1917]">No matching breaking bulletins</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#57534e]">
            No active breaking dispatches in the current 60-minute cache window match your selected filters.
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-5 border border-[#1c1917] bg-[#1c1917] px-4 py-2 text-xs font-medium text-[#fbf9f5]"
            >
              Reset filters
            </button>
          ) : (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void triggerLiveSync({ silent: false })}
              className="mt-5 inline-flex items-center gap-1.5 border border-[#1c1917] bg-[#1c1917] px-4 py-2 text-xs font-medium text-[#fbf9f5] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing wires...' : 'Sync live wires'}
            </button>
          )}
        </div>
      )}

      {/* Tier 1 (Lead Story) + Tier 2 (Secondary Features) */}
      {leadStory && (
        <motion.section
          initial={false}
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
              {leadUrgency !== 'standard' && (
                <>
                  <span
                    className={`font-semibold ${
                      leadUrgency === 'flash' ? 'text-[#9a3412]' : 'text-[#1e3a8a]'
                    }`}
                  >
                    {formatBreakingUrgencyLabel(leadUrgency)}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-medium capitalize text-[#1e3a8a]">{leadStory.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono uppercase text-[#1c1917]">{leadStory.country}</span>
              <span aria-hidden="true">·</span>
              <span>{leadStory.sourceName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatRelativeTime(leadStory.publishedAt, nowMs || Date.parse(leadStory.publishedAt))}
              </span>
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
            {secondaryStories.map((story) => {
              const urgency = classifyBreakingUrgency(story, activeNowMs);
              return (
              <article key={story.id} className="group py-5 first:pt-0 last:pb-0">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-start">
                  <div className="sm:col-span-8">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#57534e]">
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
                      <span className="font-medium capitalize text-[#1e3a8a]">{story.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono uppercase text-[#1c1917]">{story.country}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(story.publishedAt, nowMs || Date.parse(story.publishedAt))}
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
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Tier 3: Latest Breaking Rows with Progressive Disclosure */}
      {archiveStories.length > 0 && (
        <section aria-label={isFirstPage ? 'Latest breaking bulletins' : `Breaking bulletins page ${pageNumber}`}>
          <div className="mb-5 flex items-baseline justify-between border-b border-[#1c1917]/20 pb-2.5">
            <h2 className="font-serif text-xl font-medium text-[#1c1917]">
              {isFirstPage ? 'Latest Breaking Bulletins' : `Breaking Bulletins — Page ${pageNumber}`}
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#78716c]">
              {isFirstPage
                ? `${archiveStories.length} more on this page`
                : `${archiveStories.length} bulletins on this page`}
            </span>
          </div>

          <ul className="divide-y divide-[#e4dfd6]">
            {archiveStories.map((story) => {
              const expanded = expandedIds.has(story.id);
              const urgency = classifyBreakingUrgency(story, activeNowMs);
              return (
                <li key={story.id} className="py-5">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-start">
                    <div className="md:col-span-3 text-xs text-[#57534e]">
                      <p className="font-medium capitalize text-[#1e3a8a]">
                        {urgency !== 'standard' && (
                          <>
                            <span
                              className={`font-semibold normal-case ${
                                urgency === 'flash' ? 'text-[#9a3412]' : 'text-[#1e3a8a]'
                              }`}
                            >
                              {formatBreakingUrgencyLabel(urgency)}
                            </span>
                            <span aria-hidden="true" className="mx-1.5 text-[#a8a29e]">·</span>
                          </>
                        )}
                        {story.category}
                        <span aria-hidden="true" className="mx-1.5 text-[#a8a29e]">·</span>
                        <span className="font-mono uppercase text-[#1c1917]">{story.country}</span>
                      </p>
                      <p className="mt-0.5 text-[#78716c]">{story.sourceName}</p>
                      <p className="mt-0.5 font-mono tabular-nums text-[#78716c]">
                        {formatRelativeTime(story.publishedAt, nowMs || Date.parse(story.publishedAt))}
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

      <PaginationBar
        pageNumber={pageNumber}
        pageSize={HOME_FEED_LIMIT}
        itemCount={page.items.length}
        totalItems={page.totalMatched}
        hasPrevious={pageNumber > 1}
        hasNext={Boolean(page.nextCursor)}
        loading={loading}
        itemLabel="live bulletins"
        onPrevious={() => void handlePreviousPage()}
        onNext={() => void handleNextPage()}
      />
    </div>
  );
}
