/**
 * GET /api/v1/countries — International country directory with live source and cached dispatch counts.
 * Enriches static ISO 3166-1 alpha-2 metadata via SafeFetcher RestCountries sync (24h memory cache).
 */

import { z } from 'zod';
import { authorizePublicRequest } from '@/lib/auth';
import { listCountries, refreshCountriesFromApi } from '@/lib/countries';
import { okResponse, toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';

const CountriesQuerySchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    activeOnly: z.enum(['0', '1', 'true', 'false']).optional(),
    refresh: z.enum(['0', '1', 'true', 'false']).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'news:read');
    const url = new URL(request.url);
    const rawParams: Record<string, string> = {};
    url.searchParams.forEach((value, key) => {
      if (value !== '') rawParams[key] = value;
    });

    const parsed = CountriesQuerySchema.parse(rawParams);
    const shouldRefresh = parsed.refresh === '1' || parsed.refresh === 'true';
    const activeOnly = parsed.activeOnly === '1' || parsed.activeOnly === 'true';

    await refreshCountriesFromApi(shouldRefresh);
    const countries = listCountries({ q: parsed.q, activeOnly });
    const activeCountries = countries.filter((c) => c.articleCount > 0 || c.sourceCount > 0).length;

    return okResponse(
      {
        countries,
        totalCountries: countries.length,
        activeCountries,
      },
      correlationId,
      {
        headers: {
          ...rateHeaders,
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
