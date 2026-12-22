/**
 * GET /api/admin/overview — Summary counts for the admin dashboard.
 */

import { requireAdminSession } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const store = getStore();
    const sources = Array.from(store.sources.values());
    return okResponse(
      {
        counts: {
          sources: sources.length,
          healthySources: sources.filter((s) => s.lastStatus === 'ok').length,
          cachedArticles: store.newsArticles.size,
          providerKeys: store.providerKeys.size,
          activeClients: Array.from(store.clientApiKeys.values()).filter((c) => !c.revokedAt).length,
          webhooks: store.webhookEndpoints.size,
          auditEvents: store.auditEvents.length,
        },
        feedSeq: store.feedSeq,
        recentAudit: store.auditEvents.slice(0, 6),
        sources: sources.map((s) => ({
          id: s.id,
          name: s.name,
          type: s.type,
          tier: s.tier,
          lastStatus: s.lastStatus,
          lastFetchAt: s.lastFetchAt,
          articleCount: s.articleCount,
        })),
        user: {
          email: user.email,
          role: user.role,
          mfaEnabled: user.mfaEnabled,
          mustChangePassword: user.mustChangePassword,
        },
      },
      correlationId,
      { headers: rateHeaders }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
