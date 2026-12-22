/**
 * GET /api/admin/sources/:id/preview — Type-aware feed viewer data for the admin console.
 * Security: requires admin session; live fetches run exclusively through SafeFetcher adapters.
 * Never persists news content and never exposes raw header values or provider keys.
 */

import { getSourceAdapter } from '@/lib/adapters/provider';
import { requireAdminSession } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { decryptSecret } from '@/lib/crypto';
import { NotFoundError, okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { queryNews } from '@/lib/news';
import type { Article, SourceRecord } from '@/lib/schemas';
import { classifyLinkKind, isPlaceholderHost } from '@/lib/source-links';
import { getStore } from '@/lib/store';

function buildProviderAuthHeaders(source: SourceRecord): Record<string, string> {
  if (source.type !== 'provider') return {};
  const store = getStore();
  const cfg = getConfig();
  for (const keyRow of store.providerKeys.values()) {
    if (source.name.toLowerCase().includes(keyRow.provider.toLowerCase())) {
      const value = decryptSecret(keyRow.encryptedValue, cfg.encryptionKey);
      return { Authorization: `Bearer ${value}` };
    }
  }
  return {};
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const { id } = await context.params;
    const source = getStore().sources.get(id);
    if (!source) {
      throw new NotFoundError('Source not found.');
    }

    const url = new URL(request.url);
    const wantsLive = url.searchParams.get('live') === '1';
    const placeholder = isPlaceholderHost(source.url);
    const linkKind = classifyLinkKind(source.url, source.type);
    const cachedItems = queryNews({ source: source.id, limit: 25 }).items;

    let items: Article[] = cachedItems;
    let mode: 'cache' | 'live' = 'cache';
    let liveError: string | null = null;

    if (wantsLive && !placeholder) {
      try {
        const adapter = getSourceAdapter(source.type);
        const fetched = await adapter.fetch(source, buildProviderAuthHeaders(source));
        if (!fetched.notModified && fetched.items.length > 0) {
          items = adapter.parse(fetched.items, source).slice(0, 25);
          mode = 'live';
        }
      } catch (err) {
        liveError =
          err instanceof Error
            ? err.message.slice(0, 180)
            : 'Unable to fetch upstream endpoint.';
      }
    } else if (wantsLive && placeholder) {
      liveError = 'Example domain cannot be fetched over the network; showing cached dispatches.';
    }

    const headerNames = Object.keys(source.headers);
    const hasProviderKey =
      source.type === 'provider' &&
      Array.from(getStore().providerKeys.values()).some((k) =>
        source.name.toLowerCase().includes(k.provider.toLowerCase())
      );

    return okResponse(
      {
        source: {
          id: source.id,
          name: source.name,
          url: source.url,
          type: source.type,
          tier: source.tier,
          category: source.category,
          language: source.language,
          scheduleMinutes: source.scheduleMinutes,
          enabled: source.enabled,
          lastFetchAt: source.lastFetchAt,
          lastStatus: source.lastStatus,
          articleCount: source.articleCount,
        },
        mode,
        items,
        feedMeta: {
          linkKind,
          isPlaceholderHost: placeholder,
          headerNames,
          hasProviderKey,
        },
        liveError,
      },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
