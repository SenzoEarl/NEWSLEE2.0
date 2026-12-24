/**
 * Hardened JSON Feed (v1.1) and generic array feed adapter.
 */

import { safeFetcher } from '../safe-fetch';
import { assertSafeUrl } from '../ssrf';
import { parseSafeJson } from '../xml';
import { normalizeFeedItem } from '../normalize';
import type { Article, SourceRecord } from '../schemas';
import type { FetchAdapterResult, RawFeedItem, SourceAdapter } from './types';

function readString(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

export function extractItemsFromJsonFeed(raw: string): RawFeedItem[] {
  const parsed = parseSafeJson(raw);
  let candidates: unknown[] = [];

  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.items)) candidates = obj.items;
    else if (Array.isArray(obj.articles)) candidates = obj.articles;
    else if (Array.isArray(obj.data)) candidates = obj.data;
  }

  const items: RawFeedItem[] = [];
  for (const entry of candidates) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const url = readString(rec, 'url') ?? readString(rec, 'link');
    const title = readString(rec, 'title');
    if (!url || !title) continue;
    const authors = Array.isArray(rec.authors) ? rec.authors : [];
    const firstAuthor =
      authors[0] && typeof authors[0] === 'object'
        ? readString(authors[0] as Record<string, unknown>, 'name')
        : null;
    const sourceObj =
      rec.source && typeof rec.source === 'object'
        ? (rec.source as Record<string, unknown>)
        : null;
    const sourceName = sourceObj ? readString(sourceObj, 'name') : (typeof rec.source === 'string' ? rec.source : null);

    items.push({
      title,
      url,
      summary: readString(rec, 'summary') ?? readString(rec, 'description'),
      contentHtml:
        readString(rec, 'content_html') ??
        readString(rec, 'content_text') ??
        readString(rec, 'content') ??
        readString(rec, 'summary') ??
        readString(rec, 'description'),
      imageUrl:
        readString(rec, 'image') ??
        readString(rec, 'banner_image') ??
        readString(rec, 'urlToImage'),
      author: firstAuthor ?? readString(rec, 'author') ?? sourceName,
      category: readString(rec, 'category'),
      country: readString(rec, 'country'),
      tags: Array.isArray(rec.tags)
        ? rec.tags.filter((t): t is string => typeof t === 'string')
        : sourceName
          ? [sourceName]
          : [],
      publishedAt: readString(rec, 'date_published') ?? readString(rec, 'publishedAt') ?? readString(rec, 'published_at'),
    });
  }

  return items;
}

export class JsonSourceAdapter implements SourceAdapter {
  public readonly type = 'json' as const;

  public async validate(source: Pick<SourceRecord, 'url' | 'type'>): Promise<void> {
    await assertSafeUrl(source.url, { allowDevLocalhost: process.env.NODE_ENV !== 'production' });
  }

  public async fetch(source: SourceRecord, headers?: Record<string, string>): Promise<FetchAdapterResult> {
    const res = await safeFetcher.fetchText({
      url: source.url,
      headers: { ...source.headers, ...headers },
      etag: source.etag,
      lastModified: source.lastModified,
    });
    if (res.notModified) {
      return { items: [], notModified: true, etag: res.etag, lastModified: res.lastModified };
    }
    return {
      items: extractItemsFromJsonFeed(res.body),
      notModified: false,
      etag: res.etag,
      lastModified: res.lastModified,
    };
  }

  public parse(rawItems: RawFeedItem[], source: SourceRecord): Article[] {
    const fetchedAt = new Date().toISOString();
    const out: Article[] = [];
    for (const item of rawItems) {
      try {
        out.push(normalizeFeedItem(item, source, fetchedAt));
      } catch {
        // Skip invalid entries without failing the entire feed.
      }
    }
    return out;
  }
}
