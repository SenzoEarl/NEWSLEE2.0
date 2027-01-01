/**
 * Public news query service backed solely by the ephemeral TTL cache.
 * Supports cursor pagination, multi-faceted filtering, ETag computation,
 * and public source registry projection.
 */

import {
  classifyBreakingUrgency,
  compareBreakingPriority,
  getUrgencyRank,
  isBreakingArticle,
} from './breaking';
import {
  CACHE_FRESH_SECONDS,
  CACHE_TOTAL_TTL_SECONDS,
  DEFAULT_NEWS_LIMIT,
  MAX_NEWS_LIMIT,
} from './constants';
import { sha256Hex } from './crypto';
import { decodeCursor, encodeCursor } from './normalize';
import type { Article, NewsPage, NewsQuery, PublicSource } from './schemas';
import { getStore, readCachedArticleById, readCachedArticles } from './store';

export function queryNews(input: Partial<NewsQuery>, nowMs = Date.now()): NewsPage {
  const limit = Math.min(MAX_NEWS_LIMIT, Math.max(1, input.limit ?? DEFAULT_NEWS_LIMIT));
  const all = readCachedArticles(nowMs);
  const store = getStore();

  let filtered = all;
  if (input.source) {
    filtered = filtered.filter((a) => a.sourceId === input.source);
  }
  if (input.category) {
    const cat = input.category.toLowerCase();
    filtered = filtered.filter((a) => a.category.toLowerCase() === cat);
  }
  if (input.tier) {
    filtered = filtered.filter((a) => a.sourceTier === input.tier);
  }
  if (input.language) {
    const lang = input.language.toLowerCase();
    filtered = filtered.filter((a) => a.language.toLowerCase() === lang);
  }
  if (input.country) {
    const rawCountry = input.country.trim().toLowerCase();
    const country = rawCountry === 'uk' ? 'gb' : rawCountry;
    filtered = filtered.filter((a) => a.country.toLowerCase() === country);
  }
  if (input.breaking === '1' || input.breaking === 'true') {
    filtered = filtered.filter((a) => isBreakingArticle(a, nowMs));
  }
  if (input.since) {
    const sinceMs = Date.parse(input.since);
    if (Number.isFinite(sinceMs)) {
      filtered = filtered.filter((a) => Date.parse(a.publishedAt) >= sinceMs);
    }
  }
  if (input.q) {
    const term = input.q.toLowerCase();
    filtered = filtered.filter(
      (a) =>
        a.title.toLowerCase().includes(term) ||
        a.summary.toLowerCase().includes(term) ||
        a.sourceName.toLowerCase().includes(term) ||
        a.country.toLowerCase().includes(term) ||
        a.tags.some((t) => t.toLowerCase().includes(term))
    );
  }

  const isBreakingSort = input.sort === 'breaking';
  if (isBreakingSort) {
    filtered.sort((a, b) => compareBreakingPriority(a, b, nowMs));
  } else {
    filtered.sort((a, b) => {
      const diff = Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
  }

  const totalMatched = filtered.length;

  if (input.cursor) {
    const decoded = decodeCursor(input.cursor);
    if (decoded) {
      const cursorMs = Date.parse(decoded.publishedAt);
      if (isBreakingSort && decoded.urgencyRank !== undefined) {
        filtered = filtered.filter((a) => {
          const rank = getUrgencyRank(classifyBreakingUrgency(a, nowMs));
          if (rank < decoded.urgencyRank!) return true;
          if (rank > decoded.urgencyRank!) return false;
          const ms = Date.parse(a.publishedAt);
          if (ms < cursorMs) return true;
          if (ms === cursorMs && a.id < decoded.id) return true;
          return false;
        });
      } else {
        filtered = filtered.filter((a) => {
          const ms = Date.parse(a.publishedAt);
          if (ms < cursorMs) return true;
          if (ms === cursorMs && a.id < decoded.id) return true;
          return false;
        });
      }
    }
  }

  const pageItems = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  const last = pageItems[pageItems.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor(
          last.publishedAt,
          last.id,
          isBreakingSort ? getUrgencyRank(classifyBreakingUrgency(last, nowMs)) : undefined
        )
      : null;

  return {
    items: pageItems,
    nextCursor,
    totalCached: all.length,
    totalMatched,
    isStale: pageItems.some((a) => a.isStale),
    cacheFreshSeconds: CACHE_FRESH_SECONDS,
    cacheTtlSeconds: CACHE_TOTAL_TTL_SECONDS,
    feedSeq: store.feedSeq,
  };
}

export function getNewsById(id: string): Article | null {
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  return readCachedArticleById(id);
}

export function computeNewsEtag(page: NewsPage): string {
  const sig = `${page.feedSeq}:${page.totalMatched}:${page.items.map((i) => i.id).join(',')}:${page.isStale}`;
  return `"${sha256Hex(sig).slice(0, 20)}"`;
}

export function listPublicSources(nowMs = Date.now()): PublicSource[] {
  const store = getStore();
  const counts = new Map<string, number>();
  for (const article of readCachedArticles(nowMs)) {
    counts.set(article.sourceId, (counts.get(article.sourceId) ?? 0) + 1);
  }
  return Array.from(store.sources.values())
    .map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      tier: s.tier,
      category: s.category,
      language: s.language,
      country: s.country,
      enabled: s.enabled,
      lastFetchAt: s.lastFetchAt,
      lastStatus: s.lastStatus,
      articleCount: counts.get(s.id) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getPublicSourceById(id: string, nowMs = Date.now()): PublicSource | null {
  if (!id || id.length > 64) return null;
  const s = getStore().sources.get(id);
  if (!s) return null;
  const liveCount = readCachedArticles(nowMs).filter((a) => a.sourceId === s.id).length;
  return {
    id: s.id,
    name: s.name,
    type: s.type,
    tier: s.tier,
    category: s.category,
    language: s.language,
    country: s.country,
    enabled: s.enabled,
    lastFetchAt: s.lastFetchAt,
    lastStatus: s.lastStatus,
    articleCount: liveCount,
  };
}
