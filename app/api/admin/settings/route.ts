/**
 * GET/PATCH /api/admin/settings — Platform configuration (no secrets, no news content).
 */

import { writeAuditEvent } from '@/lib/audit';
import { requireAdminSession } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { SettingsPatchSchema } from '@/lib/schemas';
import { getStore } from '@/lib/store';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { rateHeaders } = requireAdminSession(request, { requireCsrf: false });
    return okResponse({ settings: getStore().settings }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}

export async function PATCH(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const { user, rateHeaders } = requireAdminSession(request);
    const body: unknown = await request.json();
    const parsed = SettingsPatchSchema.parse(body);
    const store = getStore();
    const { auditNote, ...updates } = parsed;
    store.settings = {
      ...store.settings,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    writeAuditEvent({
      actor: user.email,
      action: 'settings.updated',
      target: 'platform',
      correlationId,
      metadata: {
        cacheFreshMinutes: store.settings.cacheFreshMinutes,
        aiEnabled: store.settings.aiRecommendationsEnabled,
        note: auditNote ?? null,
      },
    });
    return okResponse({ settings: store.settings }, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
