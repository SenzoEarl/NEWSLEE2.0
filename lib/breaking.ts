/**
 * Breaking news classification, urgency scoring, and priority sorting.
 * Pure deterministic helpers shared safely across Server Components, API routes,
 * and hydrated Client Components using an explicit nowMs snapshot.
 */

import {
  BREAKING_DEVELOPING_MINUTES,
  BREAKING_FLASH_MINUTES,
} from './constants';
import type { Article } from './schemas';

export type BreakingUrgency = 'flash' | 'developing' | 'standard';

export interface BreakingSummary {
  flashCount: number;
  developingCount: number;
  totalBreaking: number;
}

const BREAKING_SIGNAL_PATTERN =
  /\b(breaking|urgent|alert|just in|developing|live updates?|emergency|ceasefire|truce|airstrike|strike|evacuation|outage|rate decision|ruling|verdict|shutdown|sanctions|crisis)\b/i;

type BreakingCandidate = Pick<
  Article,
  'publishedAt' | 'title' | 'summary' | 'category' | 'tags' | 'sourceTier'
>;

export function hasBreakingSignal(text: string): boolean {
  if (!text) return false;
  return BREAKING_SIGNAL_PATTERN.test(text);
}

export function classifyBreakingUrgency(
  article: BreakingCandidate,
  nowMs = Date.now()
): BreakingUrgency {
  const publishedMs = Date.parse(article.publishedAt);
  if (!Number.isFinite(publishedMs)) return 'standard';
  const ageMinutes = Math.max(0, (nowMs - publishedMs) / 60_000);
  const isBreakingCategory = article.category.toLowerCase() === 'breaking';
  const titleSignal = hasBreakingSignal(article.title);
  const bodySignal =
    titleSignal ||
    hasBreakingSignal(article.summary) ||
    article.tags.some((t) => hasBreakingSignal(t));

  if (
    ageMinutes <= BREAKING_FLASH_MINUTES ||
    (ageMinutes <= BREAKING_DEVELOPING_MINUTES && (isBreakingCategory || titleSignal))
  ) {
    return 'flash';
  }

  if (
    ageMinutes <= BREAKING_DEVELOPING_MINUTES ||
    (ageMinutes <= 60 && (isBreakingCategory || bodySignal))
  ) {
    return 'developing';
  }

  return 'standard';
}

export function isBreakingArticle(
  article: BreakingCandidate,
  nowMs = Date.now()
): boolean {
  return classifyBreakingUrgency(article, nowMs) !== 'standard';
}

export function getUrgencyRank(urgency: BreakingUrgency): 0 | 1 | 2 {
  if (urgency === 'flash') return 2;
  if (urgency === 'developing') return 1;
  return 0;
}

export function compareBreakingPriority(
  a: Pick<Article, 'id' | 'publishedAt' | 'title' | 'summary' | 'category' | 'tags' | 'sourceTier'>,
  b: Pick<Article, 'id' | 'publishedAt' | 'title' | 'summary' | 'category' | 'tags' | 'sourceTier'>,
  nowMs = Date.now()
): number {
  const urgencyDiff =
    getUrgencyRank(classifyBreakingUrgency(b, nowMs)) -
    getUrgencyRank(classifyBreakingUrgency(a, nowMs));
  if (urgencyDiff !== 0) return urgencyDiff;

  const publishedDiff = Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
  if (publishedDiff !== 0) return publishedDiff;

  return b.id.localeCompare(a.id);
}

export function summarizeBreakingCounts(
  articles: BreakingCandidate[],
  nowMs = Date.now()
): BreakingSummary {
  let flashCount = 0;
  let developingCount = 0;

  for (const article of articles) {
    const urgency = classifyBreakingUrgency(article, nowMs);
    if (urgency === 'flash') flashCount += 1;
    else if (urgency === 'developing') developingCount += 1;
  }

  return {
    flashCount,
    developingCount,
    totalBreaking: flashCount + developingCount,
  };
}

export function formatBreakingUrgencyLabel(urgency: BreakingUrgency): string {
  if (urgency === 'flash') return 'Flash alert';
  if (urgency === 'developing') return 'Developing';
  return 'Wire bulletin';
}
