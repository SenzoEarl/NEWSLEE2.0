/**
 * Unified Configuration Store (9 tables) and Ephemeral News Cache (Redis-compatible).
 * HARD INVARIANT: No news content (title, summary, body, URL, raw payload) is ever
 * stored in configuration tables, audit events, or webhook delivery logs.
 * Ephemeral cache enforces 30m fresh + 30m stale-while-revalidate = 60m total TTL.
 */

import { randomUUID } from 'node:crypto';
import {
  ARTICLE_ANALYSIS_CACHE_TTL_SECONDS,
  ARTICLE_ENRICH_CACHE_TTL_SECONDS,
  CACHE_FRESH_SECONDS,
  CACHE_TOTAL_TTL_SECONDS,
  CIRCUIT_BREAKER_OPEN_MS,
  CIRCUIT_BREAKER_THRESHOLD,
  NEWS_INDEX_MAX_ITEMS,
  RECOMMENDATION_CACHE_TTL_SECONDS,
  SSE_REPLAY_WINDOW_SIZE,
  type CountryMeta,
} from './constants';
import type {
  AdminSettings,
  Article,
  ArticleAnalysis,
  RecommendationResponse,
  SourceRecord,
} from './schemas';
import { buildInitialSources } from './seed-data';
import { getConfig } from './config';
import { encryptSecret, maskSecretHint } from './crypto';

export interface AdminUserRow {
  id: string;
  email: string;
  passwordHash: string;
  role: 'super_admin' | 'editor';
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  mfaSecretEnc: string | null;
  failedLoginAttempts: number;
  lockedUntilMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRow {
  id: string;
  tokenHash: string;
  csrfToken: string;
  adminUserId: string;
  email: string;
  role: 'super_admin' | 'editor';
  expiresAtMs: number;
  createdAt: string;
}

export interface MfaChallengeRow {
  id: string;
  adminUserId: string;
  expiresAtMs: number;
}

export interface ProviderKeyRow {
  id: string;
  provider: string;
  label: string;
  encryptedValue: string;
  maskedHint: string;
  createdAt: string;
}

export interface ClientApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  salt: string;
  keyHash: string;
  scopes: Array<'news:read' | 'sources:read' | 'ai:recommend'>;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface WebhookEndpointRow {
  id: string;
  name: string;
  url: string;
  events: Array<'news.batch' | 'source.degraded' | 'webhook.test'>;
  secretEnc: string;
  maskedSecretHint: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryRow {
  id: string;
  endpointId: string;
  endpointName: string;
  event: string;
  status: 'delivered' | 'failed';
  statusCode: number;
  attempts: number;
  latencyMs: number;
  payloadHash: string;
  deliveredAt: string;
}

export interface AuditEventRow {
  id: string;
  actor: string;
  action: string;
  target: string;
  metadata: Record<string, string | number | boolean | null>;
  correlationId: string;
  createdAt: string;
}

interface CachedArticleEntry {
  article: Article;
  storedAtMs: number;
  freshUntilMs: number;
  expiresAtMs: number;
}

interface CircuitBreakerState {
  failures: number;
  openUntilMs: number | null;
}

interface FeedBatchEvent {
  seq: number;
  emittedAt: string;
  sourceId: string;
  articleIds: string[];
  count: number;
}

export interface CachedArticleEnrichment {
  articleId: string;
  contentHtml: string;
  plainText: string;
  contentSource: 'publisher' | 'feed_excerpt';
  fullTextAvailable: boolean;
  readingTimeMinutes: number;
  wordCount: number;
  excerptReason: string | null;
}

interface StoreState {
  // 9 Configuration Tables (NO news content allowed)
  adminUsers: Map<string, AdminUserRow>;
  sessions: Map<string, SessionRow>;
  sources: Map<string, SourceRecord>;
  providerKeys: Map<string, ProviderKeyRow>;
  clientApiKeys: Map<string, ClientApiKeyRow>;
  settings: AdminSettings;
  webhookEndpoints: Map<string, WebhookEndpointRow>;
  webhookDeliveries: WebhookDeliveryRow[];
  auditEvents: AuditEventRow[];

  // Transient Auth State
  mfaChallenges: Map<string, MfaChallengeRow>;

  // Ephemeral Redis-Compatible Cache
  newsArticles: Map<string, CachedArticleEntry>;
  newsIndex: Array<{ id: string; publishedAtMs: number; sourceId: string }>;
  feedSeq: number;
  sseReplayBuffer: FeedBatchEvent[];
  rateLimits: Map<string, { count: number; resetAtMs: number }>;
  recommendationCache: Map<string, { response: RecommendationResponse; expiresAtMs: number }>;
  articleEnrichmentCache: Map<string, { value: CachedArticleEnrichment; expiresAtMs: number }>;
  articleAnalysisCache: Map<string, { value: ArticleAnalysis; expiresAtMs: number }>;
  countriesDirectoryCache: { entries: CountryMeta[]; expiresAtMs: number } | null;
  lastLiveSyncAtMs: number;
  circuitBreakers: Map<string, CircuitBreakerState>;
  inFlightSources: Set<string>;
}

const globalForStore = globalThis as typeof globalThis & {
  __newsleeStore?: StoreState;
};

function createInitialState(): StoreState {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sourcesMap = new Map<string, SourceRecord>();
  for (const src of buildInitialSources(nowIso)) {
    sourcesMap.set(src.id, src);
  }

  const newsArticles = new Map<string, CachedArticleEntry>();
  const newsIndex: Array<{ id: string; publishedAtMs: number; sourceId: string }> = [];

  const providerKeys = new Map<string, ProviderKeyRow>();
  const cfg = getConfig();
  if (cfg.newsapiApiKey) {
    const enc = encryptSecret(cfg.newsapiApiKey, cfg.encryptionKey);
    const masked = maskSecretHint(cfg.newsapiApiKey);
    providerKeys.set('pk_newsapi_env', {
      id: 'pk_newsapi_env',
      provider: 'NewsAPI',
      label: 'Environment NewsAPI Key',
      encryptedValue: enc,
      maskedHint: masked,
      createdAt: nowIso,
    });
  }
  if (cfg.mediaStackApiKey) {
    const enc = encryptSecret(cfg.mediaStackApiKey, cfg.encryptionKey);
    const masked = maskSecretHint(cfg.mediaStackApiKey);
    providerKeys.set('pk_mediastack_env', {
      id: 'pk_mediastack_env',
      provider: 'Mediastack',
      label: 'Environment Mediastack Key',
      encryptedValue: enc,
      maskedHint: masked,
      createdAt: nowIso,
    });
  }

  return {
    adminUsers: new Map(),
    sessions: new Map(),
    sources: sourcesMap,
    providerKeys,
    clientApiKeys: new Map(),
    settings: {
      siteTitle: 'NEWSLEE',
      cacheFreshMinutes: 30,
      cacheStaleMinutes: 30,
      defaultLanguage: 'en',
      publicFeedEnabled: true,
      aiRecommendationsEnabled: false,
      updatedAt: nowIso,
    },
    webhookEndpoints: new Map(),
    webhookDeliveries: [],
    auditEvents: [
      {
        id: randomUUID(),
        actor: 'system',
        action: 'registry.initialized',
        target: 'sources',
        metadata: { sourceCount: sourcesMap.size },
        correlationId: randomUUID(),
        createdAt: nowIso,
      },
    ],
    mfaChallenges: new Map(),
    newsArticles,
    newsIndex,
    feedSeq: 0,
    sseReplayBuffer: [],
    rateLimits: new Map(),
    recommendationCache: new Map(),
    articleEnrichmentCache: new Map(),
    articleAnalysisCache: new Map(),
    countriesDirectoryCache: null,
    lastLiveSyncAtMs: 0,
    circuitBreakers: new Map(),
    inFlightSources: new Set(),
  };
}

export function getStore(): StoreState {
  if (!globalForStore.__newsleeStore) {
    globalForStore.__newsleeStore = createInitialState();
  }
  return globalForStore.__newsleeStore;
}

export function resetStoreForTests(): void {
  globalForStore.__newsleeStore = createInitialState();
}

export function pruneExpiredCache(nowMs = Date.now()): void {
  const store = getStore();
  for (const [id, entry] of store.newsArticles.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      store.newsArticles.delete(id);
    }
  }
  store.newsIndex = store.newsIndex.filter((item) => store.newsArticles.has(item.id));
  for (const [key, entry] of store.recommendationCache.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      store.recommendationCache.delete(key);
    }
  }
  for (const [key, entry] of store.articleEnrichmentCache.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      store.articleEnrichmentCache.delete(key);
    }
  }
  for (const [key, entry] of store.articleAnalysisCache.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      store.articleAnalysisCache.delete(key);
    }
  }
}

export function writeArticlesToCache(
  articles: Article[],
  sourceId: string,
  options?: { nowMs?: number; freshSeconds?: number; totalTtlSeconds?: number }
): { seq: number; writtenIds: string[]; newIds: string[] } {
  const store = getStore();
  const nowMs = options?.nowMs ?? Date.now();
  const freshMs = (options?.freshSeconds ?? CACHE_FRESH_SECONDS) * 1000;
  const ttlMs = (options?.totalTtlSeconds ?? CACHE_TOTAL_TTL_SECONDS) * 1000;
  const writtenIds: string[] = [];
  const newIds: string[] = [];

  for (const article of articles) {
    if (!store.newsArticles.has(article.id)) {
      newIds.push(article.id);
    }
    store.newsArticles.set(article.id, {
      article: { ...article, isStale: false },
      storedAtMs: nowMs,
      freshUntilMs: nowMs + freshMs,
      expiresAtMs: nowMs + ttlMs,
    });
    writtenIds.push(article.id);
    const existingIdx = store.newsIndex.findIndex((i) => i.id === article.id);
    const entry = {
      id: article.id,
      publishedAtMs: Date.parse(article.publishedAt),
      sourceId: article.sourceId,
    };
    if (existingIdx >= 0) {
      store.newsIndex[existingIdx] = entry;
    } else {
      store.newsIndex.push(entry);
    }
  }

  store.newsIndex.sort((a, b) => b.publishedAtMs - a.publishedAtMs);
  if (store.newsIndex.length > NEWS_INDEX_MAX_ITEMS) {
    const removed = store.newsIndex.splice(NEWS_INDEX_MAX_ITEMS);
    for (const r of removed) {
      store.newsArticles.delete(r.id);
    }
  }

  if (newIds.length > 0) {
    store.feedSeq += 1;
    const batch: FeedBatchEvent = {
      seq: store.feedSeq,
      emittedAt: new Date(nowMs).toISOString(),
      sourceId,
      articleIds: newIds,
      count: newIds.length,
    };
    store.sseReplayBuffer.push(batch);
    if (store.sseReplayBuffer.length > SSE_REPLAY_WINDOW_SIZE) {
      store.sseReplayBuffer.shift();
    }
  }

  return { seq: store.feedSeq, writtenIds, newIds };
}

export function markSourceArticlesStale(sourceId: string): void {
  const store = getStore();
  for (const entry of store.newsArticles.values()) {
    if (entry.article.sourceId === sourceId) {
      entry.article = { ...entry.article, isStale: true };
    }
  }
}

export function readCachedArticles(nowMs = Date.now()): Article[] {
  pruneExpiredCache(nowMs);
  const store = getStore();
  const out: Article[] = [];
  for (const item of store.newsIndex) {
    const entry = store.newsArticles.get(item.id);
    if (!entry) continue;
    const isStale = entry.article.isStale || nowMs > entry.freshUntilMs;
    out.push({ ...entry.article, isStale });
  }
  return out;
}

export function readCachedArticleById(id: string, nowMs = Date.now()): Article | null {
  pruneExpiredCache(nowMs);
  const entry = getStore().newsArticles.get(id);
  if (!entry) return null;
  const isStale = entry.article.isStale || nowMs > entry.freshUntilMs;
  return { ...entry.article, isStale };
}

export function isSourceFreshInCache(sourceId: string, nowMs = Date.now()): boolean {
  const store = getStore();
  const items = store.newsIndex.filter((i) => i.sourceId === sourceId);
  if (items.length === 0) return false;
  return items.every((item) => {
    const entry = store.newsArticles.get(item.id);
    return Boolean(entry && nowMs <= entry.freshUntilMs && !entry.article.isStale);
  });
}

export function isCircuitOpen(sourceId: string, nowMs = Date.now()): boolean {
  const state = getStore().circuitBreakers.get(sourceId);
  if (!state || !state.openUntilMs) return false;
  if (nowMs >= state.openUntilMs) {
    state.openUntilMs = null;
    state.failures = 0;
    return false;
  }
  return true;
}

export function recordSourceFailure(sourceId: string, nowMs = Date.now()): CircuitBreakerState {
  const store = getStore();
  const current = store.circuitBreakers.get(sourceId) ?? { failures: 0, openUntilMs: null };
  current.failures += 1;
  if (current.failures >= CIRCUIT_BREAKER_THRESHOLD) {
    current.openUntilMs = nowMs + CIRCUIT_BREAKER_OPEN_MS;
  }
  store.circuitBreakers.set(sourceId, current);
  return current;
}

export function recordSourceSuccess(sourceId: string): void {
  getStore().circuitBreakers.set(sourceId, { failures: 0, openUntilMs: null });
}

export function getCachedRecommendation(key: string): RecommendationResponse | null {
  pruneExpiredCache();
  const entry = getStore().recommendationCache.get(key);
  return entry ? { ...entry.response, cached: true } : null;
}

export function setCachedRecommendation(key: string, response: RecommendationResponse): void {
  getStore().recommendationCache.set(key, {
    response,
    expiresAtMs: Date.now() + RECOMMENDATION_CACHE_TTL_SECONDS * 1000,
  });
}

export function getCachedArticleEnrichment(articleId: string): CachedArticleEnrichment | null {
  pruneExpiredCache();
  const entry = getStore().articleEnrichmentCache.get(articleId);
  return entry ? { ...entry.value } : null;
}

export function setCachedArticleEnrichment(value: CachedArticleEnrichment): void {
  getStore().articleEnrichmentCache.set(value.articleId, {
    value: { ...value },
    expiresAtMs: Date.now() + ARTICLE_ENRICH_CACHE_TTL_SECONDS * 1000,
  });
}

export function getCachedArticleAnalysis(cacheKey: string): ArticleAnalysis | null {
  pruneExpiredCache();
  const entry = getStore().articleAnalysisCache.get(cacheKey);
  return entry ? { ...entry.value } : null;
}

export function setCachedArticleAnalysis(cacheKey: string, value: ArticleAnalysis): void {
  getStore().articleAnalysisCache.set(cacheKey, {
    value: { ...value },
    expiresAtMs: Date.now() + ARTICLE_ANALYSIS_CACHE_TTL_SECONDS * 1000,
  });
}

export function getReplayBatchesSince(lastSeq: number): FeedBatchEvent[] {
  return getStore().sseReplayBuffer.filter((b) => b.seq > lastSeq);
}
