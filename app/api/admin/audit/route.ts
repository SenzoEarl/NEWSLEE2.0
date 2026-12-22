/**
 * GET /api/admin/audit — Secret-free and news-free audit history.
 */

import { requireAdminSession } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    const limitParam = Number(new URL(request.url).searchParams.get('limit') ?? '100');
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, limitParam)) : 100;
    return okResponse({ events: getStore().auditEvents.slice(0, limit) }, correlationId, {
      headers: rateHeaders,
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
