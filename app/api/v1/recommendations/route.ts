/**
 * POST /api/v1/recommendations — Scoped ranking & explanation over cached/supplied articles.
 * Drops any unknown IDs and falls back deterministically when AI_MODEL is unset.
 */

import { generateRecommendations } from '@/lib/ai';
import { authorizePublicRequest } from '@/lib/auth';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { RecommendationRequestSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'ai:recommend');
    const body: unknown = await request.json();
    const parsed = RecommendationRequestSchema.parse(body);
    const result = await generateRecommendations(parsed);
    return okResponse(result, correlationId, { headers: rateHeaders });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
