/**
 * Source ingestion pipeline orchestrating SafeFetcher adapters, normalization,
 * deduplication, circuit breakers, stale-while-revalidate serving, and webhook fan-out.
 * Invariant: never writes news payloads to config tables or logs.
 */

import { getSourceAdapter } from './adapters/provider';
import { getConfig } from './config';
import {
  LIVE_SYNC_INTERVAL_MS,
  MAX_ITEMS_PER_SOURCE_SYNC,
  SOURCE_BACKGROUND_MIN_INTERVAL_MS,
  SYNC_CONCURRENCY,
} from './constants';
import { decryptSecret } from './crypto';
import { dedupeArticles } from './dedupe';
import { logEvent } from './logger';
import type { Article, SourceRecord } from './schemas';
import { isPlaceholderHost } from './source-links';
import {
  getStore,
  isCircuitOpen,
  isSourceFreshInCache,
  markSourceArticlesStale,
  readCachedArticleById,
  recordSourceFailure,
  recordSourceSuccess,
  writeArticlesToCache,
} from './store';
import { dispatchWebhookEvent } from './webhooks';

export interface IngestionResult {
  sourceId: string;
  status: 'ingested' | 'cache_fresh' | 'not_modified' | 'circuit_open' | 'stale_fallback' | 'skipped_in_flight';
  articleCount: number;
  newCount: number;
  seq: number | null;
  isStale: boolean;
}

export interface LiveSyncSummary {
  skipped: boolean;
  syncedSources: number;
  newArticles: number;
  totalCached: number;
  feedSeq: number;
  syncedAt: string;
  results: IngestionResult[];
}

const globalForSync = globalThis as typeof globalThis & {
  __newsleeActiveSyncPromise?: Promise<LiveSyncSummary>;
};

export function buildProviderHeaders(
  source: Pick<SourceRecord, 'type' | 'name' | 'url'>
): { headers: Record<string, string>; resolvedUrl: string } {
  if (source.type !== 'provider') return { headers: {}, resolvedUrl: source.url };
  const store = getStore();
  const cfg = getConfig();
  const srcNameLower = source.name.toLowerCase();
  const srcUrlLower = source.url.toLowerCase();
  let resolvedUrl = source.url;

  for (const keyRow of store.providerKeys.values()) {
    const provLower = keyRow.provider.toLowerCase();
    const isMatch =
      srcNameLower.includes(provLower) ||
      provLower.includes(srcNameLower) ||
      srcUrlLower.includes(provLower) ||
      (srcUrlLower.includes('newsapi') && provLower.includes('newsapi')) ||
      (srcUrlLower.includes('mediastack') && (provLower.includes('mediastack') || provLower.includes('media stack')));

    if (isMatch) {
      const value = decryptSecret(keyRow.encryptedValue, cfg.encryptionKey);
      if (srcUrlLower.includes('newsapi') || provLower.includes('newsapi')) {
        return {
          headers: { 'X-Api-Key': value, Authorization: `Bearer ${value}` },
          resolvedUrl,
        };
      }
      if (srcUrlLower.includes('mediastack') || provLower.includes('mediastack')) {
        if (!resolvedUrl.includes('access_key=')) {
          const sep = resolvedUrl.includes('?') ? '&' : '?';
          resolvedUrl = `${resolvedUrl}${sep}access_key=${value}`;
        }
        return { headers: { Authorization: `Bearer ${value}` }, resolvedUrl };
      }
      return { headers: { Authorization: `Bearer ${value}` }, resolvedUrl };
    }
  }

  if ((srcUrlLower.includes('newsapi') || srcNameLower.includes('newsapi')) && cfg.newsapiApiKey) {
    return {
      headers: { 'X-Api-Key': cfg.newsapiApiKey, Authorization: `Bearer ${cfg.newsapiApiKey}` },
      resolvedUrl,
    };
  }

  if ((srcUrlLower.includes('mediastack') || srcNameLower.includes('mediastack')) && cfg.mediaStackApiKey) {
    if (!resolvedUrl.includes('access_key=')) {
      const sep = resolvedUrl.includes('?') ? '&' : '?';
      resolvedUrl = `${resolvedUrl}${sep}access_key=${cfg.mediaStackApiKey}`;
    }
    return {
      headers: { Authorization: `Bearer ${cfg.mediaStackApiKey}` },
      resolvedUrl,
    };
  }

  return { headers: {}, resolvedUrl };
}

export async function runSourceIngestion(
  sourceId: string,
  correlationId: string,
  options?: { force?: boolean }
): Promise<IngestionResult> {
  const store = getStore();
  const source = store.sources.get(sourceId);
  if (!source) {
    throw new Error('Source not found.');
  }
  if (!source.enabled || isPlaceholderHost(source.url)) {
    return {
      sourceId,
      status: 'cache_fresh',
      articleCount: source.articleCount,
      newCount: 0,
      seq: store.feedSeq,
      isStale: false,
    };
  }
  if (store.inFlightSources.has(sourceId)) {
    return {
      sourceId,
      status: 'skipped_in_flight',
      articleCount: source.articleCount,
      newCount: 0,
      seq: null,
      isStale: false,
    };
  }
  if (!options?.force && isSourceFreshInCache(sourceId)) {
    return {
      sourceId,
      status: 'cache_fresh',
      articleCount: source.articleCount,
      newCount: 0,
      seq: store.feedSeq,
      isStale: false,
    };
  }
  if (isCircuitOpen(sourceId)) {
    markSourceArticlesStale(sourceId);
    source.lastStatus = 'degraded';
    return {
      sourceId,
      status: 'circuit_open',
      articleCount: source.articleCount,
      newCount: 0,
      seq: null,
      isStale: true,
    };
  }

  store.inFlightSources.add(sourceId);
  try {
    const adapter = getSourceAdapter(source.type);
    const { headers: providerHeaders, resolvedUrl } = buildProviderHeaders(source);
    const fetchSource = resolvedUrl !== source.url ? { ...source, url: resolvedUrl } : source;
    const fetched = await adapter.fetch(fetchSource, providerHeaders);
    const nowIso = new Date().toISOString();

    source.etag = fetched.etag;
    source.lastModified = fetched.lastModified;
    source.lastFetchAt = nowIso;
    source.updatedAt = nowIso;

    if (fetched.notModified) {
      recordSourceSuccess(sourceId);
      source.lastStatus = 'ok';
      source.lastError = null;
      return {
        sourceId,
        status: 'not_modified',
        articleCount: source.articleCount,
        newCount: 0,
        seq: store.feedSeq,
        isStale: false,
      };
    }

    const parsed = adapter.parse(fetched.items, source);
    const deduped = dedupeArticles(parsed).slice(0, MAX_ITEMS_PER_SOURCE_SYNC);
    const { seq, newIds } = writeArticlesToCache(deduped, sourceId);

    recordSourceSuccess(sourceId);
    source.lastStatus = 'ok';
    source.lastError = null;
    source.articleCount = deduped.length;

    if (newIds.length > 0) {
      await dispatchWebhookEvent({
        event: 'news.batch',
        correlationId,
        payload: { sourceId, count: newIds.length, articleIds: newIds, seq },
      });
    }

    logEvent('info', 'source_ingested', correlationId, {
      sourceId,
      count: deduped.length,
      newCount: newIds.length,
      seq,
    });
    return {
      sourceId,
      status: 'ingested',
      articleCount: deduped.length,
      newCount: newIds.length,
      seq,
      isStale: false,
    };
  } catch (err) {
    const nowIso = new Date().toISOString();
    const state = recordSourceFailure(sourceId);
    const circuitOpen = Boolean(state.openUntilMs);
    const reason = err instanceof Error ? err.message.slice(0, 160) : 'Upstream fetch failed';
    const hasCachedArticles = source.articleCount > 0;
    const shouldDegrade = circuitOpen || !hasCachedArticles;

    source.lastFetchAt = nowIso;
    source.lastError = reason;
    source.updatedAt = nowIso;

    if (shouldDegrade) {
      markSourceArticlesStale(sourceId);
      source.lastStatus = 'degraded';

      logEvent('warn', 'source_ingest_failed_serving_stale', correlationId, {
        sourceId,
        failures: state.failures,
        circuitOpen,
        reason,
      });

      await dispatchWebhookEvent({
        event: 'source.degraded',
        correlationId,
        payload: { sourceId, failures: state.failures },
      });
    } else {
      logEvent('info', 'source_ingest_transient_failure_kept_cache', correlationId, {
        sourceId,
        failures: state.failures,
        circuitOpen: false,
        reason,
      });
    }

    return {
      sourceId,
      status: 'stale_fallback',
      articleCount: source.articleCount,
      newCount: 0,
      seq: null,
      isStale: shouldDegrade,
    };
  } finally {
    store.inFlightSources.delete(sourceId);
  }
}

export async function syncAllEnabledSourcesIfNeeded(
  correlationId: string,
  options?: { force?: boolean }
): Promise<LiveSyncSummary> {
  const store = getStore();
  const nowMs = Date.now();
  const withinCooldown =
    !options?.force &&
    store.lastLiveSyncAtMs > 0 &&
    nowMs - store.lastLiveSyncAtMs < LIVE_SYNC_INTERVAL_MS;

  if (withinCooldown) {
    return {
      skipped: true,
      syncedSources: 0,
      newArticles: 0,
      totalCached: store.newsArticles.size,
      feedSeq: store.feedSeq,
      syncedAt: new Date(store.lastLiveSyncAtMs).toISOString(),
      results: [],
    };
  }

  if (globalForSync.__newsleeActiveSyncPromise) {
    return globalForSync.__newsleeActiveSyncPromise;
  }

  const runPromise = (async (): Promise<LiveSyncSummary> => {
    store.lastLiveSyncAtMs = Date.now();
    const syncNowMs = Date.now();
    const queue = Array.from(store.sources.values())
      .filter((s) => {
        if (!s.enabled || isPlaceholderHost(s.url)) return false;
        if (options?.force || s.lastStatus !== 'ok' || !s.lastFetchAt) return true;
        const lastMs = Date.parse(s.lastFetchAt);
        return !Number.isFinite(lastMs) || syncNowMs - lastMs >= SOURCE_BACKGROUND_MIN_INTERVAL_MS;
      })
      .map((s) => s.id);

    const results: IngestionResult[] = [];
    const workers = Array.from({ length: Math.min(SYNC_CONCURRENCY, Math.max(1, queue.length)) }, async () => {
      while (queue.length > 0) {
        const nextId = queue.shift();
        if (!nextId) break;
        const result = await runSourceIngestion(nextId, correlationId, { force: true });
        results.push(result);
      }
    });

    await Promise.all(workers);

    const newArticles = results.reduce((sum, r) => sum + r.newCount, 0);
    return {
      skipped: false,
      syncedSources: results.length,
      newArticles,
      totalCached: store.newsArticles.size,
      feedSeq: store.feedSeq,
      syncedAt: new Date().toISOString(),
      results,
    };
  })().finally(() => {
    delete globalForSync.__newsleeActiveSyncPromise;
  });

  globalForSync.__newsleeActiveSyncPromise = runPromise;
  return runPromise;
}

export async function resolveArticleWithSync(
  id: string,
  correlationId: string
): Promise<Article | null> {
  if (!/^[a-f0-9]{64}$/.test(id)) return null;
  const cached = readCachedArticleById(id);
  if (cached) return cached;

  await syncAllEnabledSourcesIfNeeded(correlationId);
  return readCachedArticleById(id);
}
