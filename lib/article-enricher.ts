/**
 * Dynamic full-article body extraction via SafeFetcher.
 * Security: all outbound HTTP passes strictly through SafeFetcher (SSRF-safe, size-capped,
 * timeout-guarded, redirect-validated). Extracted HTML is sanitized with DOMPurify before
 * caching. Never persists article content to Postgres, disk, or logs.
 */

import {
  ARTICLE_ENRICH_MAX_BYTES,
  ARTICLE_ENRICH_MAX_HTML_CHARS,
  ARTICLE_ENRICH_TIMEOUT_MS,
} from './constants';
import { logEvent } from './logger';
import { estimateReadingTimeMinutes } from './normalize';
import { safeFetcher } from './safe-fetch';
import { sanitizeHtml, stripHtmlToText } from './sanitize';
import type { Article } from './schemas';
import {
  getCachedArticleEnrichment,
  setCachedArticleEnrichment,
  type CachedArticleEnrichment,
} from './store';

const inFlightEnrichments = new Map<string, Promise<CachedArticleEnrichment>>();

const ARTICLE_SCHEMA_TYPES = new Set([
  'article',
  'newsarticle',
  'reportagenewsarticle',
  'analysisnewsarticle',
  'opinionnewsarticle',
  'blogposting',
]);

const BOILERPLATE_PATTERNS: RegExp[] = [
  /^(subscribe|sign up|log in|create an account|register now)\b/i,
  /\b(accept (all )?cookies|cookie policy|privacy policy|terms (of use|and conditions))\b/i,
  /\b(all rights reserved|©\s*\d{4}|copyright\s+\d{4})\b/i,
  /\b(follow us on|share this (article|story)|copy link|whatsapp|telegram|newsletter)\b/i,
  /\b(read more|related stories|more on this story|you may also like|recommended for you)\b/i,
  /\b(this browser is no longer supported|enable javascript|advertisement|sponsored content)\b/i,
  /\b(bbc is not responsible for the content of external sites|external link)\b/i,
  /^(image source|image caption|photo by|credit:|caption:)\b/i,
  /\b(sign up for our|get the latest news|download our app|listen to our podcast)\b/i,
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&apos;|&#0*39;|&#x0*27;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '…')
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number(dec);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function escapeHtmlText(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function isBoilerplateText(text: string, normalizedTitle: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 35) return true;
  if (normalizedTitle && trimmed.toLowerCase() === normalizedTitle) return true;
  for (const pattern of BOILERPLATE_PATTERNS) {
    if (pattern.test(trimmed)) return true;
  }
  const letters = trimmed.replace(/[^a-zA-Z\u00C0-\u024F]/g, '').length;
  if (trimmed.length > 0 && letters / trimmed.length < 0.45) return true;
  return false;
}

function isArticleJsonLdType(value: unknown): boolean {
  if (typeof value === 'string') {
    return ARTICLE_SCHEMA_TYPES.has(value.toLowerCase());
  }
  if (Array.isArray(value)) {
    return value.some((item) => typeof item === 'string' && ARTICLE_SCHEMA_TYPES.has(item.toLowerCase()));
  }
  return false;
}

function findArticleBodyInNode(node: unknown, depth = 0): string | null {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (Array.isArray(node)) {
    let best: string | null = null;
    for (const item of node) {
      const candidate = findArticleBodyInNode(item, depth + 1);
      if (candidate && (!best || candidate.length > best.length)) {
        best = candidate;
      }
    }
    return best;
  }
  const record = node as Record<string, unknown>;
  if (isArticleJsonLdType(record['@type']) && typeof record.articleBody === 'string') {
    const cleaned = decodeHtmlEntities(record.articleBody).replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 220) {
      return cleaned;
    }
  }
  if (record['@graph']) {
    const fromGraph = findArticleBodyInNode(record['@graph'], depth + 1);
    if (fromGraph) return fromGraph;
  }
  return null;
}

function extractJsonLdArticleBody(html: string): string | null {
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let best: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    const raw = match[1]?.trim();
    if (!raw || raw.length > 400_000) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      const candidate = findArticleBodyInNode(parsed);
      if (candidate && (!best || candidate.length > best.length)) {
        best = candidate;
      }
    } catch {
      // Ignore malformed third-party JSON-LD blocks.
    }
  }
  return best;
}

function plainTextBodyToParagraphHtml(bodyText: string, normalizedTitle: string): string {
  const normalized = bodyText.replace(/\r\n/g, '\n').trim();
  const explicitParas = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => !isBoilerplateText(p, normalizedTitle));

  if (explicitParas.length >= 2) {
    return explicitParas.map((p) => `<p>${escapeHtmlText(p)}</p>`).join('\n');
  }

  // Group single-block JSON-LD articleBody into readable ~3-sentence paragraphs.
  const sentences = normalized
    .replace(/\s+/g, ' ')
    .match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [normalized];
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    current.push(sentence);
    currentLen += sentence.length;
    if (current.length >= 3 || currentLen >= 340) {
      chunks.push(current.join(' '));
      current = [];
      currentLen = 0;
    }
  }
  if (current.length > 0) chunks.push(current.join(' '));

  return chunks
    .filter((c) => !isBoilerplateText(c, normalizedTitle))
    .map((c) => `<p>${escapeHtmlText(c)}</p>`)
    .join('\n');
}

function stripNonContentElements(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|math|iframe|object|embed|form|button|select|textarea|nav|header|footer|aside|menu|dialog)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<figure[^>]*>[\s\S]*?<\/figure>/gi, ' ');
}

function extractScopedContainer(html: string): string {
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (articleMatch?.[1] && articleMatch[1].length >= 400) {
    return articleMatch[1];
  }
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch?.[1] && mainMatch[1].length >= 400) {
    return mainMatch[1];
  }
  const roleMainMatch = html.match(/<div[^>]*role=["']main["'][^>]*>([\s\S]*?)<\/div>/i);
  if (roleMainMatch?.[1] && roleMainMatch[1].length >= 400) {
    return roleMainMatch[1];
  }
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return bodyMatch?.[1] ?? html;
}

function extractBlocksFromContainer(containerHtml: string, normalizedTitle: string): {
  html: string;
  plainText: string;
} {
  const cleaned = stripNonContentElements(containerHtml);
  const blockRegex = /<(p|h2|h3|h4|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const blocks: Array<{ tag: string; html: string; text: string }> = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(cleaned)) !== null) {
    const tag = (match[1] ?? 'p').toLowerCase();
    const innerRaw = match[2] ?? '';
    const innerPlain = decodeHtmlEntities(innerRaw.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

    if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
      if (innerPlain.length < 4 || innerPlain.length > 140) continue;
      if (innerPlain.toLowerCase() === normalizedTitle) continue;
      if (BOILERPLATE_PATTERNS.some((p) => p.test(innerPlain))) continue;
      const dedupeKey = innerPlain.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      blocks.push({ tag, html: `<${tag}>${escapeHtmlText(innerPlain)}</${tag}>`, text: innerPlain });
      continue;
    }

    if (isBoilerplateText(innerPlain, normalizedTitle)) continue;
    const dedupeKey = innerPlain.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const safeInline = sanitizeHtml(innerRaw);
    const blockHtml =
      safeInline && tag === 'p' ? `<p>${safeInline}</p>` : `<${tag}>${escapeHtmlText(innerPlain)}</${tag}>`;
    blocks.push({ tag, html: blockHtml, text: innerPlain });
  }

  // Drop trailing headings with no body copy underneath (typically related-story teasers).
  while (
    blocks.length > 0 &&
    (blocks[blocks.length - 1]?.tag === 'h2' ||
      blocks[blocks.length - 1]?.tag === 'h3' ||
      blocks[blocks.length - 1]?.tag === 'h4')
  ) {
    blocks.pop();
  }

  const joinedHtml = blocks.map((b) => b.html).join('\n').slice(0, ARTICLE_ENRICH_MAX_HTML_CHARS);
  return {
    html: sanitizeHtml(joinedHtml),
    plainText: blocks.map((b) => b.text).join('\n\n'),
  };
}

function capHtmlSafely(html: string, maxChars = ARTICLE_ENRICH_MAX_HTML_CHARS): string {
  if (html.length <= maxChars) return html;
  const slice = html.slice(0, maxChars);
  const lastClose = slice.lastIndexOf('</p>');
  if (lastClose > maxChars * 0.6) {
    return slice.slice(0, lastClose + 4);
  }
  return slice;
}

export function extractFullArticleHtml(
  rawHtml: string,
  title: string,
  fallbackHtml: string
): {
  contentHtml: string;
  plainText: string;
  usedPublisherBody: boolean;
} {
  const normalizedTitle = stripHtmlToText(title, 300).toLowerCase();
  const safeFallbackHtml = sanitizeHtml(fallbackHtml);
  const fallbackPlain = stripHtmlToText(safeFallbackHtml, 20_000);

  if (!rawHtml || rawHtml.trim().length < 200) {
    return { contentHtml: safeFallbackHtml, plainText: fallbackPlain, usedPublisherBody: false };
  }

  const jsonLdBody = extractJsonLdArticleBody(rawHtml);
  const jsonLdHtml = jsonLdBody
    ? sanitizeHtml(capHtmlSafely(plainTextBodyToParagraphHtml(jsonLdBody, normalizedTitle)))
    : '';
  const jsonLdPlain = jsonLdHtml ? stripHtmlToText(jsonLdHtml, 30_000) : '';

  const scoped = extractScopedContainer(rawHtml);
  const domResult = extractBlocksFromContainer(scoped, normalizedTitle);

  const bestCandidate =
    domResult.plainText.length >= jsonLdPlain.length
      ? { html: capHtmlSafely(domResult.html), plain: domResult.plainText }
      : { html: capHtmlSafely(jsonLdHtml), plain: jsonLdPlain };

  const sanitizedBest = sanitizeHtml(bestCandidate.html);
  const isMeaningfullyLonger =
    bestCandidate.plain.length >= 220 &&
    bestCandidate.plain.length > fallbackPlain.length + 100;

  if (!isMeaningfullyLonger || !sanitizedBest) {
    return {
      contentHtml: safeFallbackHtml,
      plainText: fallbackPlain,
      usedPublisherBody: false,
    };
  }

  return {
    contentHtml: sanitizedBest,
    plainText: stripHtmlToText(sanitizedBest, 30_000),
    usedPublisherBody: true,
  };
}

function buildExcerptFallback(article: Article, reason: string): CachedArticleEnrichment {
  const contentHtml = sanitizeHtml(article.contentHtml) || `<p>${escapeHtmlText(article.summary)}</p>`;
  const plainText = stripHtmlToText(contentHtml, 30_000) || article.summary;
  const wordCount = countWords(plainText);
  return {
    articleId: article.id,
    contentHtml,
    plainText,
    contentSource: 'feed_excerpt',
    fullTextAvailable: false,
    readingTimeMinutes: estimateReadingTimeMinutes(`${article.summary} ${plainText}`),
    wordCount,
    excerptReason: reason,
  };
}

async function fetchAndEnrichArticle(
  article: Article,
  correlationId: string
): Promise<CachedArticleEnrichment> {
  try {
    const response = await safeFetcher.fetchText({
      url: article.canonicalUrl,
      timeoutMs: ARTICLE_ENRICH_TIMEOUT_MS,
      maxBytes: ARTICLE_ENRICH_MAX_BYTES,
      maxRetries: 1,
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': `${article.language || 'en'},en;q=0.8`,
      },
    });

    const contentType = response.contentType.toLowerCase();
    if (contentType && !contentType.includes('html') && !contentType.includes('text')) {
      return buildExcerptFallback(article, 'Publisher did not return a readable HTML article page.');
    }

    const extracted = extractFullArticleHtml(response.body, article.title, article.contentHtml);
    if (!extracted.usedPublisherBody) {
      return buildExcerptFallback(
        article,
        'Publisher returned limited preview text; showing the syndicated feed excerpt.'
      );
    }

    const wordCount = countWords(extracted.plainText);
    const enriched: CachedArticleEnrichment = {
      articleId: article.id,
      contentHtml: extracted.contentHtml,
      plainText: extracted.plainText,
      contentSource: 'publisher',
      fullTextAvailable: true,
      readingTimeMinutes: estimateReadingTimeMinutes(extracted.plainText),
      wordCount,
      excerptReason: null,
    };

    logEvent('info', 'article_enriched_from_publisher', correlationId, {
      sourceId: article.sourceId,
      wordCount,
    });
    return enriched;
  } catch (err) {
    const reason =
      err instanceof Error && err.message.includes('status 403')
        ? 'Publisher restricts automated article retrieval; showing the feed excerpt.'
        : err instanceof Error && err.message.includes('status 401')
          ? 'Publisher requires a subscription sign-in; showing the feed excerpt.'
          : 'Could not retrieve extended publisher text right now; showing the feed excerpt.';

    logEvent('info', 'article_enrichment_fallback_excerpt', correlationId, {
      sourceId: article.sourceId,
      reason: err instanceof Error ? err.message.slice(0, 120) : 'fetch_failed',
    });
    return buildExcerptFallback(article, reason);
  }
}

export async function enrichArticleFromPublisher(
  article: Article,
  correlationId: string
): Promise<{ enrichment: CachedArticleEnrichment; cached: boolean }> {
  const existing = getCachedArticleEnrichment(article.id);
  if (existing) {
    return { enrichment: existing, cached: true };
  }

  let promise = inFlightEnrichments.get(article.id);
  if (!promise) {
    promise = fetchAndEnrichArticle(article, correlationId).then((result) => {
      setCachedArticleEnrichment(result);
      return result;
    });
    inFlightEnrichments.set(article.id, promise);
    promise.finally(() => {
      inFlightEnrichments.delete(article.id);
    });
  }

  const enrichment = await promise;
  return { enrichment, cached: false };
}
