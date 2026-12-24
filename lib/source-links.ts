/**
 * Pure type-aware URL and source presentation helpers for RSS, JSON Feed,
 * Provider API, and standard web links.
 * Security: enforces strict URL scheme allowlists and escapes XML entities before previewing.
 */

import type { Article, SourceRecord } from './schemas';

export type LinkKind = 'rss' | 'json' | 'provider' | 'web';

export interface SourceTypeBehavior {
  label: string;
  shortAction: string;
  primaryAction: string;
  previewTabLabel: string;
  description: string;
}

const SOURCE_BEHAVIORS: Record<SourceRecord['type'], SourceTypeBehavior> = {
  rss: {
    label: 'RSS / Atom Feed',
    shortAction: 'Open reader',
    primaryAction: 'Open RSS feed reader',
    previewTabLabel: 'RSS Preview',
    description:
      'Parsed and sanitized syndication feed presented as a readable edition instead of raw XML.',
  },
  json: {
    label: 'JSON Feed',
    shortAction: 'Inspect feed',
    primaryAction: 'Inspect JSON feed',
    previewTabLabel: 'JSON Payload',
    description:
      'Structured JSON Feed dispatches normalized to the canonical Article schema.',
  },
  provider: {
    label: 'Provider API',
    shortAction: 'View API',
    primaryAction: 'View provider feed',
    previewTabLabel: 'API Contract',
    description:
      'Authenticated upstream provider integration. Credentials remain write-only and hidden.',
  },
};

export function getSourceTypeBehavior(type: SourceRecord['type']): SourceTypeBehavior {
  return SOURCE_BEHAVIORS[type];
}

export function classifyLinkKind(
  rawUrl: string,
  explicitType?: SourceRecord['type']
): LinkKind {
  if (explicitType) return explicitType;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'web';
  }
  const path = parsed.pathname.toLowerCase();
  const format = (parsed.searchParams.get('format') ?? '').toLowerCase();

  if (
    path.endsWith('.xml') ||
    path.endsWith('.rss') ||
    path.endsWith('.atom') ||
    path.includes('/rss') ||
    path.includes('/atom') ||
    format === 'rss' ||
    format === 'atom' ||
    format === 'xml'
  ) {
    return 'rss';
  }
  if (
    path.endsWith('.json') ||
    path.includes('/feed.json') ||
    format === 'json'
  ) {
    return 'json';
  }
  if (
    path.includes('/api/v1/') ||
    path.includes('/api/v2/') ||
    path.endsWith('/api') ||
    path.includes('/graphql')
  ) {
    return 'provider';
  }
  return 'web';
}

export function isPlaceholderHost(rawUrl: string): boolean {
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (
    host.endsWith('.example') ||
    host === 'example.com' ||
    host === 'example.org' ||
    host === 'example.net' ||
    host.endsWith('.example.com') ||
    host.endsWith('.example.org') ||
    host.endsWith('.example.net') ||
    host.endsWith('.test') ||
    host.endsWith('.invalid')
  );
}

export function safeExternalHref(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildRssPreviewXml(
  source: { id: string; name: string; category: string; language: string },
  articles: Article[]
): string {
  const itemsXml = articles
    .map((a) => {
      const pubDate = new Date(a.publishedAt).toUTCString();
      return [
        '    <item>',
        `      <title>${escapeXml(a.title)}</title>`,
        `      <link>${escapeXml(a.canonicalUrl)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(a.id)}</guid>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        `      <category>${escapeXml(a.category)}</category>`,
        `      <description>${escapeXml(a.summary)}</description>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeXml(source.name)}</title>`,
    `    <link>/sources/${escapeXml(source.id)}</link>`,
    `    <description>${escapeXml(`Normalized RSS preview for ${source.name} (ephemeral 60m cache)`)}</description>`,
    `    <language>${escapeXml(source.language)}</language>`,
    `    <category>${escapeXml(source.category)}</category>`,
    itemsXml,
    '  </channel>',
    '</rss>',
  ].join('\n');
}

export function buildJsonFeedPreview(
  source: { id: string; name: string; category: string },
  articles: Article[]
): string {
  const payload = {
    version: 'https://jsonfeed.org/version/1.1',
    title: source.name,
    home_page_url: `/sources/${source.id}`,
    feed_url: `/api/v1/news?source=${encodeURIComponent(source.id)}`,
    description: `Normalized ephemeral cache projection (${source.category})`,
    items: articles.map((a) => ({
      id: a.id,
      url: a.canonicalUrl,
      title: a.title,
      summary: a.summary,
      date_published: a.publishedAt,
      authors: a.author ? [{ name: a.author }] : [],
      tags: a.tags,
      language: a.language,
      _newslee: {
        tier: a.sourceTier,
        country: a.country,
        isStale: a.isStale,
        readingTimeMinutes: a.readingTimeMinutes,
      },
    })),
  };
  return JSON.stringify(payload, null, 2);
}
