/**
 * GET /api/v1/openapi.json — OpenAPI 3.1 contract generated from shared schema definitions.
 */

import { getConfig } from '@/lib/config';
import { CORRELATION_HEADER_NAME } from '@/lib/constants';
import { toApiResponse } from '@/lib/errors';
import { getCorrelationId } from '@/lib/logger';
import { buildOpenApiSpec } from '@/lib/openapi';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const spec = buildOpenApiSpec(getConfig().appUrl);
    return NextResponse.json(spec, {
      status: 200,
      headers: {
        [CORRELATION_HEADER_NAME]: correlationId,
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
