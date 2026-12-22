/**
 * Source ingestion pipeline orchestrating SafeFetcher adapters, normalization,
 * deduplication, circuit breakers, stale-while-revalidate serving, and webhook fan-out.
 * Invariant: never writes news payloads to config tables or logs.
 */

import { getSourceAdapter } from './adapters/provider';
import { dedupeArticles } from './dedupe';
import { logEvent } from './logger';
import {
  getStore,
  isCircuitOpen,
  isSourceFreshInCache,
  markSourceArticlesStale,
  recordSourceFailure,
  recordSourceSuccess,
  writeArticlesToCache,
} from './store';
import { dispatchWebhookEvent } from './webhooks';
import type { SourceRecord } from './schemas';
import { getConfig } from './config';
import { decryptSecret } from './crypto';

export interface IngestionResult {
  sourceId: string;
  status: 'ingested' | 'cache_fresh' | 'not_modified' | 'circuit_open' | 'stale_fallback' | 'skipped_in_flight';
  articleCount: number;
  seq: number | null;
  isStale: boolean;
}

export function buildProviderHeaders(source: SourceRecord): Record<string, string> {
  if (source.type !== 'provider') return {};
  const store = getStore();
  const cfg = getConfig();
  const srcNameLower = source.name.toLowerCase();
  const srcUrlLower = source.url.toLowerCase();

  for (const keyRow of store.providerKeys.values()) {
    const provLower = keyRow.provider.toLowerCase();
    const isMatch =
      srcNameLower.includes(provLower) ||
      provLower.includes(srcNameLower) ||
      srcUrlLower.includes(provLower) ||
      (srcUrlLower.includes('newsapi') && provLower.includes('newsapi'));

    if (isMatch) {
      const value = decryptSecret(keyRow.encryptedValue, cfg.encryptionKey);
      if (srcUrlLower.includes('newsapi') || provLower.includes('newsapi')) {
        return {
          'X-Api-Key': value,
          Authorization: `Bearer ${value}`,
        };
      }
      return { Authorization: `Bearer ${value}` };
    }
  }

  if ((srcUrlLower.includes('newsapi') || srcNameLower.includes('newsapi')) && cfg.newsapiApiKey) {
    return {
      'X-Api-Key': cfg.newsapiApiKey,
      Authorization: `Bearer ${cfg.newsapiApiKey}`,
    };
  }

  return {};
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
  if (!source.enabled) {
    return { sourceId, status: 'cache_fresh', articleCount: source.articleCount, seq: null, isStale: false };
  }
  if (store.inFlightSources.has(sourceId)) {
    return { sourceId, status: 'skipped_in_flight', articleCount: source.articleCount, seq: null, isStale: false };
  }
  if (!options?.force && isSourceFreshInCache(sourceId)) {
    return { sourceId, status: 'cache_fresh', articleCount: source.articleCount, seq: store.feedSeq, isStale: false };
  }
  if (isCircuitOpen(sourceId)) {
    markSourceArticlesStale(sourceId);
    source.lastStatus = 'degraded';
    return { sourceId, status: 'circuit_open', articleCount: source.articleCount, seq: null, isStale: true };
  }

  store.inFlightSources.add(sourceId);
  try {
    const adapter = getSourceAdapter(source.type);
    const providerHeaders = buildProviderHeaders(source);
    const fetched = await adapter.fetch(source, providerHeaders);
    const nowIso = new Date().toISOString();

    source.etag = fetched.etag;
    source.lastModified = fetched.lastModified;
    source.lastFetchAt = nowIso;
    source.updatedAt = nowIso;

    if (fetched.notModified) {
      recordSourceSuccess(sourceId);
      source.lastStatus = 'ok';
      source.lastError = null;
      return { sourceId, status: 'not_modified', articleCount: source.articleCount, seq: store.feedSeq, isStale: false };
    }

    const parsed = adapter.parse(fetched.items, source);
    const deduped = dedupeArticles(parsed);
    const { seq, writtenIds } = writeArticlesToCache(deduped, sourceId);

    recordSourceSuccess(sourceId);
    source.lastStatus = 'ok';
    source.lastError = null;
    source.articleCount = deduped.length;

    await dispatchWebhookEvent({
      event: 'news.batch',
      correlationId,
      payload: { sourceId, count: writtenIds.length, articleIds: writtenIds, seq },
    });

    logEvent('info', 'source_ingested', correlationId, { sourceId, count: writtenIds.length, seq });
    return { sourceId, status: 'ingested', articleCount: deduped.length, seq, isStale: false };
  } catch (err) {
    const nowIso = new Date().toISOString();
    const state = recordSourceFailure(sourceId);
    markSourceArticlesStale(sourceId);
    source.lastFetchAt = nowIso;
    source.lastStatus = 'degraded';
    source.lastError = err instanceof Error ? err.message.slice(0, 160) : 'Upstream fetch failed';
    source.updatedAt = nowIso;

    logEvent('warn', 'source_ingest_failed_serving_stale', correlationId, {
      sourceId,
      failures: state.failures,
      circuitOpen: Boolean(state.openUntilMs),
    });

    await dispatchWebhookEvent({
      event: 'source.degraded',
      correlationId,
      payload: { sourceId, failures: state.failures },
    });

    return { sourceId, status: 'stale_fallback', articleCount: source.articleCount, seq: null, isStale: true };
  } finally {
    store.inFlightSources.delete(sourceId);
  }
}
