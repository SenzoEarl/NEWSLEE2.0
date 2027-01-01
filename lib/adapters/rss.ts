/**
 * Hardened RSS 2.0 and Atom feed adapter using SafeFetcher and parseSafeXml.
 */

import { safeFetcher } from '../safe-fetch';
import { assertSafeUrl } from '../ssrf';
import { parseSafeXml } from '../xml';
import { normalizeFeedItem } from '../normalize';
import type { Article, SourceRecord } from '../schemas';
import type { FetchAdapterResult, RawFeedItem, SourceAdapter } from './types';

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function extractText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && '#text' in value) {
    return String((value as { '#text': unknown })['#text'] ?? '');
  }
  return '';
}

function extractAtomLink(linkNode: unknown): string {
  for (const link of asArray(linkNode)) {
    if (typeof link === 'string') return link;
    if (link && typeof link === 'object') {
      const rec = link as Record<string, unknown>;
      const href = rec['@_href'];
      const rel = rec['@_rel'];
      if (typeof href === 'string' && (!rel || rel === 'alternate')) {
        return href;
      }
    }
  }
  return '';
}

function decodeAttrUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replaceAll('&amp;', '&');
  return trimmed || null;
}

function pickBestMediaUrl(node: unknown): string | null {
  const candidates = asArray(node);
  let bestUrl: string | null = null;
  let bestScore = -1;

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const rec = candidate as Record<string, unknown>;
    const url = decodeAttrUrl(rec['@_url']);
    if (!url) continue;
    const medium = typeof rec['@_medium'] === 'string' ? rec['@_medium'].toLowerCase() : '';
    const mime = typeof rec['@_type'] === 'string' ? rec['@_type'].toLowerCase() : '';
    if (medium === 'video' || medium === 'audio') continue;
    if (mime && !mime.startsWith('image/')) continue;

    const width = Number(rec['@_width'] ?? 0);
    const height = Number(rec['@_height'] ?? 0);
    const isLandscape = width > 0 && height > 0 && width >= height;
    const score = (Number.isFinite(width) ? width : 0) + (isLandscape ? 1000 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestUrl = url;
    }
  }

  return bestUrl;
}

function extractRssImageUrl(raw: Record<string, unknown>): string | null {
  const group = raw['media:group'] as Record<string, unknown> | undefined;
  return (
    pickBestMediaUrl(raw['media:content']) ??
    pickBestMediaUrl(group?.['media:content']) ??
    pickBestMediaUrl(raw['media:thumbnail']) ??
    pickBestMediaUrl(group?.['media:thumbnail']) ??
    pickBestMediaUrl(raw.enclosure) ??
    null
  );
}

export function extractRssItemsFromXml(xml: string): RawFeedItem[] {
  const doc = parseSafeXml(xml);
  const items: RawFeedItem[] = [];

  const rssChannel = (doc.rss as Record<string, unknown> | undefined)?.channel as
    | Record<string, unknown>
    | undefined;
  if (rssChannel) {
    for (const raw of asArray(rssChannel.item as Record<string, unknown> | Record<string, unknown>[])) {
      const url = extractText(raw.link) || extractText(raw.guid);
      const title = extractText(raw.title);
      if (!url || !title) continue;
      items.push({
        title,
        url,
        summary: extractText(raw.description),
        contentHtml: extractText(raw['content:encoded']) || extractText(raw.description),
        imageUrl: extractRssImageUrl(raw),
        author: extractText(raw['dc:creator']) || extractText(raw.author) || null,
        category: extractText(asArray(raw.category)[0]) || null,
        publishedAt: extractText(raw.pubDate) || null,
      });
    }
    return items;
  }

  const feed = doc.feed as Record<string, unknown> | undefined;
  if (feed) {
    for (const entry of asArray(feed.entry as Record<string, unknown> | Record<string, unknown>[])) {
      const url = extractAtomLink(entry.link);
      const title = extractText(entry.title);
      if (!url || !title) continue;
      const authorObj = entry.author as Record<string, unknown> | undefined;
      items.push({
        title,
        url,
        summary: extractText(entry.summary),
        contentHtml: extractText(entry.content) || extractText(entry.summary),
        imageUrl: extractRssImageUrl(entry),
        author: authorObj ? extractText(authorObj.name) || null : null,
        publishedAt: extractText(entry.published) || extractText(entry.updated) || null,
      });
    }
  }

  return items;
}

export class RssSourceAdapter implements SourceAdapter {
  public readonly type = 'rss' as const;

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
      items: extractRssItemsFromXml(res.body),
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
        // Skip individual malformed feed entries rather than failing the whole source.
      }
    }
    return out;
  }
}
