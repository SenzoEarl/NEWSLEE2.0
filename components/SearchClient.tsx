/**
 * Live search client with country filtering and deterministic scoped recommendations.
 */

'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Search, SlidersHorizontal, X, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { classifyBreakingUrgency, formatBreakingUrgencyLabel } from '@/lib/breaking';
import type { CountrySummary, NewsPage, PublicSource } from '@/lib/schemas';
import { formatRelativeTime } from '@/lib/format';
import { COUNTRIES, DEFAULT_NEWS_LIMIT, TOPICS } from '@/lib/constants';
import { CountrySelect } from './CountrySelect';
import { PaginationBar } from './PaginationBar';

interface SearchClientProps {
  initialPage: NewsPage;
  initialCountries?: CountrySummary[];
  initialSources?: PublicSource[];
  renderedAtMs?: number;
}

interface RecommendationRow {
  articleId: string;
  score: number;
  reason: string;
}

const SEARCH_PAGE_SIZE = DEFAULT_NEWS_LIMIT;

export function SearchClient({
  initialPage,
  initialCountries,
  initialSources,
  renderedAtMs,
}: SearchClientProps) {
  const [query, setQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('');
  const [selectedSource, setSelectedSource] = useState('');
  const [breakingOnly, setBreakingOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [countries, setCountries] = useState<CountrySummary[]>(() =>
    initialCountries && initialCountries.length > 0
      ? initialCountries
      : COUNTRIES.map((c) => ({ ...c, articleCount: 0, sourceCount: 0 }))
  );
  const [sources, setSources] = useState<PublicSource[]>(() => initialSources ?? []);
  const [page, setPage] = useState<NewsPage>(initialPage);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationRow[]>([]);
  const [recMode, setRecMode] = useState<string | null>(null);
  const [recLoading, setRecLoading] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => renderedAtMs ?? 0);
  const results = page.items;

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

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/v1/countries', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)),
      fetch('/api/v1/sources', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)),
    ])
      .then(
        ([cJson, sJson]: [
          { data?: { countries: CountrySummary[] } } | null,
          { data?: { sources: PublicSource[] } } | null,
        ]) => {
          if (!active) return;
          if (cJson?.data?.countries) setCountries(cJson.data.countries);
          if (sJson?.data?.sources) setSources(sJson.data.sources);
        }
      )
      .catch(() => {
        // Keep initial SSR/fallback country & source lists when momentarily unavailable.
      });
    return () => {
      active = false;
    };
  }, []);

  const runSearch = async (
    term: string,
    category: string,
    country: string,
    breaking = breakingOnly,
    source = selectedSource,
    cursor: string | null = null,
    resetPage = true
  ): Promise<NewsPage | null> => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(SEARCH_PAGE_SIZE), sort: 'breaking' });
      if (term.trim()) params.set('q', term.trim());
      if (category) params.set('category', category);
      if (country) params.set('country', country);
      if (source) params.set('source', source);
      if (breaking) params.set('breaking', '1');
      if (cursor) params.set('cursor', cursor);
      const res = await fetch(`/api/v1/news?${params.toString()}`, { cache: 'no-store' });
      const json = (await res.json()) as {
        data?: NewsPage;
        error?: { message: string };
      };
      if (!res.ok || !json.data) {
        throw new Error(json.error?.message ?? 'Search failed.');
      }
      setPage(json.data);
      if (resetPage) {
        setCursorHistory([null]);
        setPageNumber(1);
      }
      return json.data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search.');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleNextPage = async () => {
    if (!page.nextCursor || loading) return;
    const nextCursor = page.nextCursor;
    const loaded = await runSearch(
      query,
      selectedTopic,
      selectedCountry,
      breakingOnly,
      selectedSource,
      nextCursor,
      false
    );
    if (loaded) {
      setCursorHistory((prev) => {
        const updated = prev.slice(0, pageNumber);
        updated[pageNumber] = nextCursor;
        return updated;
      });
      setPageNumber((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePreviousPage = async () => {
    if (pageNumber <= 1 || loading) return;
    const prevPage = pageNumber - 1;
    const prevCursor = cursorHistory[prevPage - 1] ?? null;
    const loaded = await runSearch(
      query,
      selectedTopic,
      selectedCountry,
      breakingOnly,
      selectedSource,
      prevCursor,
      false
    );
    if (loaded) {
      setPageNumber(prevPage);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query, selectedTopic, selectedCountry, breakingOnly, selectedSource);
  };

  const clearAllFilters = () => {
    setSelectedCountry('');
    setSelectedTopic('');
    setSelectedSource('');
    setBreakingOnly(false);
    void runSearch(query, '', '', false, '');
  };

  const activeFilterTokens: Array<{ key: string; label: string; clear: () => void }> = [];
  if (selectedCountry) {
    const match = countries.find((c) => c.code === selectedCountry);
    activeFilterTokens.push({
      key: 'country',
      label: `Country: ${match ? `${match.name} (${match.code.toUpperCase()})` : selectedCountry.toUpperCase()}`,
      clear: () => {
        setSelectedCountry('');
        void runSearch(query, selectedTopic, '', breakingOnly, selectedSource);
      },
    });
  }
  if (selectedSource) {
    const match = sources.find((s) => s.id === selectedSource);
    activeFilterTokens.push({
      key: 'source',
      label: `Wire: ${match ? match.name : selectedSource}`,
      clear: () => {
        setSelectedSource('');
        void runSearch(query, selectedTopic, selectedCountry, breakingOnly, '');
      },
    });
  }
  if (selectedTopic) {
    const match = TOPICS.find((t) => t.slug === selectedTopic);
    activeFilterTokens.push({
      key: 'topic',
      label: `Topic: ${match ? match.label : selectedTopic}`,
      clear: () => {
        setSelectedTopic('');
        void runSearch(query, '', selectedCountry, breakingOnly, selectedSource);
      },
    });
  }
  if (breakingOnly) {
    activeFilterTokens.push({
      key: 'breaking',
      label: 'Breaking alerts only',
      clear: () => {
        setBreakingOnly(false);
        void runSearch(query, selectedTopic, selectedCountry, false, selectedSource);
      },
    });
  }
  const activeFilterCount = activeFilterTokens.length;

  const loadRecommendations = async () => {
    setRecLoading(true);
    try {
      const res = await fetch('/api/v1/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articleIds: results.slice(0, 12).map((a) => a.id),
          focusTopics: selectedTopic ? [selectedTopic] : ['markets', 'law'],
          limit: 4,
        }),
      });
      const json = (await res.json()) as {
        data?: { mode: string; items: RecommendationRow[] };
      };
      if (res.ok && json.data) {
        setRecommendations(json.data.items);
        setRecMode(json.data.mode);
      }
    } finally {
      setRecLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-8">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <label htmlFor="search-input" className="sr-only">
              Search active dispatches
            </label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716c]" />
              <input
                id="search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search headlines, sources, or topics (e.g. central bank, appellate)..."
                className="w-full border border-[#d6cebe] bg-white py-2.5 pl-10 pr-4 text-sm text-[#1c1917] placeholder:text-[#a8a29e]"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setFiltersOpen((prev) => !prev)}
                aria-expanded={filtersOpen}
                aria-controls="search-filters-panel"
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 border px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  filtersOpen || activeFilterCount > 0
                    ? 'border-[#1c1917] bg-[#1c1917] text-[#fbf9f5]'
                    : 'border-[#d6cebe] bg-white text-[#1c1917] hover:border-[#1c1917]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </button>

              <button
                type="submit"
                disabled={loading}
                className="flex-1 sm:flex-none border border-[#1c1917] bg-[#1c1917] px-6 py-2.5 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#1e3a8a] hover:border-[#1e3a8a] disabled:opacity-50 whitespace-nowrap"
              >
                {loading ? 'Searching...' : 'Search'}
              </button>
            </div>
          </div>

          {activeFilterTokens.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-1 text-xs"
              aria-label="Active search filters"
            >
              <span className="font-medium text-[#57534e]">Active:</span>
              {activeFilterTokens.map((token) => (
                <button
                  key={token.key}
                  type="button"
                  onClick={token.clear}
                  className="inline-flex items-center gap-1 border border-[#d6cebe] bg-white px-2 py-0.5 text-xs text-[#1c1917] transition-colors hover:border-[#9a3412] hover:text-[#9a3412]"
                >
                  <span>{token.label}</span>
                  <X className="h-3 w-3 opacity-70" aria-hidden="true" />
                  <span className="sr-only">Remove filter</span>
                </button>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                className="ml-1 text-xs text-[#57534e] underline underline-offset-2 hover:text-[#1c1917]"
              >
                Clear all
              </button>
            </div>
          )}

          {filtersOpen && (
            <motion.div
              id="search-filters-panel"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4 border border-[#e4dfd6] bg-[#f4f0e8]/45 px-4 py-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <CountrySelect
                  id="search-country-filter"
                  label="Country"
                  value={selectedCountry}
                  onChange={(next) => {
                    setSelectedCountry(next);
                    void runSearch(query, selectedTopic, next, breakingOnly, selectedSource);
                  }}
                  countries={countries}
                />

                <label className="block text-xs text-[#57534e]">
                  <span className="mb-1 flex items-center justify-between font-medium text-[#1c1917]">
                    <span>Wire / Source</span>
                    <span className="font-mono text-[11px] font-normal tabular-nums text-[#78716c]">
                      {sources.length} total
                    </span>
                  </span>
                  <select
                    value={selectedSource}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSelectedSource(next);
                      void runSearch(query, selectedTopic, selectedCountry, breakingOnly, next);
                    }}
                    className="w-full border border-[#d6cebe] bg-white px-3 py-2 text-xs text-[#1c1917] transition-colors hover:border-[#1c1917] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a8a]"
                  >
                    <option value="">All wires ({sources.length})</option>
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} [{s.country.toUpperCase()}] · {s.articleCount}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs text-[#57534e]">
                  <span className="mb-1 block font-medium text-[#1c1917]">Topic</span>
                  <select
                    value={selectedTopic}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSelectedTopic(next);
                      void runSearch(query, next, selectedCountry, breakingOnly, selectedSource);
                    }}
                    className="w-full border border-[#d6cebe] bg-white px-3 py-2 text-xs text-[#1c1917] transition-colors hover:border-[#1c1917] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a8a]"
                  >
                    <option value="">All topics ({TOPICS.length})</option>
                    {TOPICS.map((t) => (
                      <option key={t.slug} value={t.slug}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e4dfd6]/80 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    const next = !breakingOnly;
                    setBreakingOnly(next);
                    void runSearch(query, selectedTopic, selectedCountry, next, selectedSource);
                  }}
                  aria-pressed={breakingOnly}
                  className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    breakingOnly
                      ? 'border-[#9a3412] bg-[#9a3412] text-[#fbf9f5]'
                      : 'border-[#d6cebe] bg-white text-[#1c1917] hover:border-[#9a3412]'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  Breaking alerts only
                </button>

                <div className="flex items-center gap-4">
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="text-xs text-[#57534e] underline underline-offset-2 hover:text-[#1c1917]"
                    >
                      Clear all filters
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(false)}
                    className="text-xs font-medium text-[#1c1917] hover:text-[#1e3a8a]"
                  >
                    Hide filters
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </form>

        {error && (
          <div role="alert" className="border border-[#9a3412]/30 bg-[#9a3412]/5 px-4 py-3 text-sm text-[#9a3412]">
            {error}
          </div>
        )}

        <div className="border-t border-[#e4dfd6] pt-4">
          <p className="mb-4 text-xs text-[#78716c] tabular-nums">
            {page.totalMatched} {page.totalMatched === 1 ? 'bulletin' : 'bulletins'} in the active 60-minute breaking window
          </p>

          {results.length === 0 ? (
            <div className="border border-[#e4dfd6] bg-[#f4f0e8]/50 px-6 py-12 text-center">
              <p className="font-serif text-lg text-[#1c1917]">No matching breaking bulletins</p>
              <p className="mt-1 text-sm text-[#57534e]">
                Try a broader term or clear the topic, breaking, and country filters.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#e4dfd6]">
              {results.map((article) => {
                const urgency = classifyBreakingUrgency(
                  article,
                  nowMs || Date.parse(article.publishedAt)
                );
                return (
                <li key={article.id} className="py-5">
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
                    <span className="font-medium capitalize text-[#1e3a8a]">{article.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono uppercase text-[#1c1917]">{article.country}</span>
                    <span aria-hidden="true">·</span>
                    <span>{article.sourceName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatRelativeTime(article.publishedAt, nowMs || Date.parse(article.publishedAt))}
                    </span>
                  </div>
                  <h2 className="mt-1.5 font-serif text-xl font-medium text-[#1c1917]">
                    <Link
                      href={`/article/${article.id}`}
                      className="transition-colors hover:text-[#1e3a8a]"
                    >
                      {article.title}
                    </Link>
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#44403c] max-w-[65ch]">
                    {article.summary}
                  </p>
                </li>
                );
              })}
            </ul>
          )}

          <div className="mt-6">
            <PaginationBar
              pageNumber={pageNumber}
              pageSize={SEARCH_PAGE_SIZE}
              itemCount={results.length}
              totalItems={page.totalMatched}
              hasPrevious={pageNumber > 1}
              hasNext={Boolean(page.nextCursor)}
              loading={loading}
              itemLabel="matching bulletins"
              onPrevious={() => void handlePreviousPage()}
              onNext={() => void handleNextPage()}
            />
          </div>
        </div>
      </div>

      {/* Scoped Ranking Rail */}
      <aside className="space-y-4 lg:col-span-4 lg:border-l lg:border-[#e4dfd6] lg:pl-8">
        <div>
          <h2 className="font-serif text-lg font-medium text-[#1c1917]">Breaking Ranker</h2>
          <p className="mt-1 text-xs leading-relaxed text-[#57534e]">
            Ranks only the articles currently returned above using recency, source tier, and topic
            overlap. Never invents stories or external links.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRecommendations()}
          disabled={recLoading || results.length === 0}
          className="w-full border border-[#1c1917] px-4 py-2 text-xs font-medium text-[#1c1917] transition-colors hover:bg-[#1c1917] hover:text-[#fbf9f5] disabled:opacity-50"
        >
          {recLoading ? 'Ranking...' : 'Rank current results'}
        </button>

        {recommendations.length > 0 && (
          <div className="space-y-3 border-t border-[#e4dfd6] pt-4">
            <p className="font-mono text-xs text-[#78716c]">
              Mode: {recMode === 'ai' ? 'AI-assisted' : 'Deterministic fallback'}
            </p>
            <ol className="divide-y divide-[#ebe6df]">
              {recommendations.map((rec, idx) => {
                const match = results.find((a) => a.id === rec.articleId);
                if (!match) return null;
                return (
                  <li key={rec.articleId} className="py-3">
                    <div className="flex items-center justify-between text-xs text-[#78716c]">
                      <span className="font-mono tabular-nums">0{idx + 1}</span>
                      <span className="font-mono tabular-nums">Score {rec.score}</span>
                    </div>
                    <Link
                      href={`/article/${match.id}`}
                      className="mt-1 block font-serif text-sm font-medium leading-snug text-[#1c1917] hover:text-[#1e3a8a]"
                    >
                      {match.title}
                    </Link>
                    <p className="mt-1 text-xs text-[#57534e]">{rec.reason}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </aside>
    </div>
  );
}
