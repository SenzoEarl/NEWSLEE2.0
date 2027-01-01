/**
 * Live search client with country filtering and deterministic scoped recommendations.
 */

'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { classifyBreakingUrgency, formatBreakingUrgencyLabel } from '@/lib/breaking';
import type { CountrySummary, NewsPage } from '@/lib/schemas';
import { formatRelativeTime } from '@/lib/format';
import { COUNTRIES, DEFAULT_NEWS_LIMIT, TOPICS } from '@/lib/constants';
import { PaginationBar } from './PaginationBar';

interface SearchClientProps {
  initialPage: NewsPage;
  renderedAtMs?: number;
}

interface RecommendationRow {
  articleId: string;
  score: number;
  reason: string;
}

const SEARCH_PAGE_SIZE = DEFAULT_NEWS_LIMIT;

export function SearchClient({ initialPage, renderedAtMs }: SearchClientProps) {
  const [query, setQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('');
  const [breakingOnly, setBreakingOnly] = useState(false);
  const [countries, setCountries] = useState<CountrySummary[]>(() =>
    COUNTRIES.map((c) => ({ ...c, articleCount: 0, sourceCount: 0 }))
  );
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
    fetch('/api/v1/countries', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json: { data?: { countries: CountrySummary[] } }) => {
        if (active && json.data?.countries) {
          setCountries(json.data.countries);
        }
      })
      .catch(() => {
        // Keep static country fallback if countries API is momentarily unavailable.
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
    const loaded = await runSearch(query, selectedTopic, selectedCountry, breakingOnly, nextCursor, false);
    if (loaded) {
      setCursorHistory((prev) => {
        const updated = prev.slice(0, pageNumber);
        updated[pageNumber] = nextCursor;
        return updated;
      });
      setPageNumber((prev) => prev + 1);
    }
  };

  const handlePreviousPage = async () => {
    if (pageNumber <= 1 || loading) return;
    const prevPage = pageNumber - 1;
    const prevCursor = cursorHistory[prevPage - 1] ?? null;
    const loaded = await runSearch(query, selectedTopic, selectedCountry, breakingOnly, prevCursor, false);
    if (loaded) {
      setPageNumber(prevPage);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query, selectedTopic, selectedCountry, breakingOnly);
  };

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
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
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

            <label className="flex items-center">
              <span className="sr-only">Filter by country</span>
              <select
                aria-label="Filter by country"
                value={selectedCountry}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedCountry(next);
                  void runSearch(query, selectedTopic, next);
                }}
                className="h-full border border-[#d6cebe] bg-white px-3 py-2.5 text-xs text-[#1c1917]"
              >
                <option value="">All countries</option>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="border border-[#1c1917] bg-[#1c1917] px-6 py-2.5 text-xs font-medium text-[#fbf9f5] transition-colors hover:bg-[#1e3a8a] hover:border-[#1e3a8a] disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? 'Searching...' : 'Search'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Topic filter">
            <button
              type="button"
              onClick={() => {
                setSelectedTopic('');
                void runSearch(query, '', selectedCountry);
              }}
              className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedTopic === ''
                  ? 'bg-[#1c1917] text-[#fbf9f5]'
                  : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
              }`}
            >
              All
            </button>
            {TOPICS.map((t) => (
              <button
                key={t.slug}
                type="button"
                onClick={() => {
                  setSelectedTopic(t.slug);
                  void runSearch(query, t.slug, selectedCountry);
                }}
                className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedTopic === t.slug
                    ? 'bg-[#1e3a8a] text-[#fbf9f5]'
                    : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
                }`}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const next = !breakingOnly;
                setBreakingOnly(next);
                void runSearch(query, selectedTopic, selectedCountry, next);
              }}
              aria-pressed={breakingOnly}
              className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                breakingOnly
                  ? 'bg-[#9a3412] text-[#fbf9f5]'
                  : 'bg-[#efeae0] text-[#44403c] hover:bg-[#e4dfd6]'
              }`}
            >
              Breaking alerts only
            </button>
          </div>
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
