/**
 * Deterministic article identifier and deduplication helpers.
 * Invariant: id = sha256(canonicalUrl + "|" + sourceId).
 */

import { sha256Hex } from './crypto';
import type { Article } from './schemas';

export function computeArticleId(canonicalUrl: string, sourceId: string): string {
  return sha256Hex(`${canonicalUrl}|${sourceId}`);
}

export function dedupeArticles(articles: Article[]): Article[] {
  const seen = new Map<string, Article>();
  for (const article of articles) {
    const existing = seen.get(article.id);
    if (!existing) {
      seen.set(article.id, article);
      continue;
    }
    if (Date.parse(article.fetchedAt) >= Date.parse(existing.fetchedAt)) {
      seen.set(article.id, article);
    }
  }
  return Array.from(seen.values());
}
