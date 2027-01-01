/**
 * URL canonicalization, article normalization, reading-time calculation,
 * and cursor encoding/decoding helpers.
 */

import { TRACKING_QUERY_PARAMS } from './constants';
import { sanitizeHtml, stripHtmlToText } from './sanitize';
import { computeArticleId } from './dedupe';
import type { Article, SourceRecord } from './schemas';
import type { RawFeedItem } from './adapters/types';

export function normalizeCanonicalUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS canonical URLs are permitted.');
  }
  parsed.hash = '';
  const keysToDelete: string[] = [];
  parsed.searchParams.forEach((_, key) => {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
      keysToDelete.push(key);
    }
  });
  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }
  parsed.hostname = parsed.hostname.toLowerCase();
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }
  return parsed.toString();
}

export function sanitizeImageUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim().replaceAll('&amp;', '&');
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function estimateReadingTimeMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.min(60, Math.ceil(words / 220)));
}

export function parsePublishedAt(rawDate: string | null | undefined): string {
  if (!rawDate) return new Date().toISOString();
  const timestamp = Date.parse(rawDate);
  if (!Number.isFinite(timestamp)) return new Date().toISOString();
  return new Date(timestamp).toISOString();
}

export function normalizeFeedItem(
  item: RawFeedItem,
  source: Pick<SourceRecord, 'id' | 'name' | 'tier' | 'category' | 'language'> & { country?: string },
  fetchedAtIso = new Date().toISOString()
): Article {
  const canonicalUrl = normalizeCanonicalUrl(item.url);
  const title = stripHtmlToText(item.title, 300) || 'Untitled dispatch';
  const rawHtml = item.contentHtml ?? item.summary ?? '';
  const contentHtml = sanitizeHtml(rawHtml) || `<p>${stripHtmlToText(item.summary ?? title, 1000)}</p>`;
  const summarySource = item.summary ?? contentHtml;
  const summary = stripHtmlToText(summarySource, 380);
  const fullText = stripHtmlToText(contentHtml, 10_000);
  const rawCountry = (item.country ?? source.country ?? 'global').trim().toLowerCase();
  const normalizedCountry = rawCountry === 'uk' ? 'gb' : rawCountry || 'global';

  return {
    id: computeArticleId(canonicalUrl, source.id),
    sourceId: source.id,
    sourceName: source.name,
    sourceTier: source.tier,
    title,
    summary,
    contentHtml,
    canonicalUrl,
    imageUrl: sanitizeImageUrl(item.imageUrl),
    imageAlt: item.imageAlt ? stripHtmlToText(item.imageAlt, 240) : title,
    author: item.author ? stripHtmlToText(item.author, 140) : null,
    category: (item.category ?? source.category).toLowerCase(),
    tags: (item.tags ?? [])
      .map((t) => stripHtmlToText(t, 40).toLowerCase())
      .filter(Boolean)
      .slice(0, 12),
    language: source.language,
    country: normalizedCountry,
    publishedAt: parsePublishedAt(item.publishedAt),
    fetchedAt: fetchedAtIso,
    readingTimeMinutes: estimateReadingTimeMinutes(`${summary} ${fullText}`),
    isStale: false,
  };
}

export interface DecodedCursor {
  publishedAt: string;
  id: string;
  urgencyRank?: 0 | 1 | 2;
}

export function encodeCursor(
  publishedAtIso: string,
  articleId: string,
  urgencyRank?: 0 | 1 | 2
): string {
  const payload =
    urgencyRank === undefined
      ? JSON.stringify({ p: publishedAtIso, i: articleId })
      : JSON.stringify({ p: publishedAtIso, i: articleId, u: urgencyRank });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): DecodedCursor | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'p' in parsed &&
      'i' in parsed &&
      typeof (parsed as { p: unknown }).p === 'string' &&
      typeof (parsed as { i: unknown }).i === 'string'
    ) {
      const p = (parsed as { p: string }).p;
      const i = (parsed as { i: string }).i;
      if (Number.isFinite(Date.parse(p)) && /^[a-f0-9]{64}$/.test(i)) {
        const u = (parsed as { u?: unknown }).u;
        if (u === 0 || u === 1 || u === 2) {
          return { publishedAt: p, id: i, urgencyRank: u };
        }
        return { publishedAt: p, id: i };
      }
    }
    return null;
  } catch {
    return null;
  }
}
