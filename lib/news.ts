/**
 * Public news query service backed solely by the ephemeral TTL cache.
 * Supports cursor pagination, multi-faceted filtering, ETag computation,
 * and public source registry projection.
 */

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

  filtered.sort((a, b) => {
    const diff = Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    return diff !== 0 ? diff : b.id.localeCompare(a.id);
  });

  if (input.cursor) {
    const decoded = decodeCursor(input.cursor);
    if (decoded) {
      const cursorMs = Date.parse(decoded.publishedAt);
      filtered = filtered.filter((a) => {
        const ms = Date.parse(a.publishedAt);
        if (ms < cursorMs) return true;
        if (ms === cursorMs && a.id < decoded.id) return true;
        return false;
      });
    }
  }

  const pageItems = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  const last = pageItems[pageItems.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(last.publishedAt, last.id) : null;

  return {
    items: pageItems,
    nextCursor,
    totalCached: all.length,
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
  const sig = `${page.feedSeq}:${page.items.map((i) => i.id).join(',')}:${page.isStale}`;
  return `"${sha256Hex(sig).slice(0, 20)}"`;
}

export function listPublicSources(): PublicSource[] {
  const store = getStore();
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
      articleCount: s.articleCount,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getPublicSourceById(id: string): PublicSource | null {
  if (!id || id.length > 64) return null;
  const s = getStore().sources.get(id);
  if (!s) return null;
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
    articleCount: s.articleCount,
  };
}
