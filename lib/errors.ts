/**
 * Canonical ApiError hierarchy and single HTTP envelope mapper.
 * Security: client responses never include stack traces or internal error details.
 */

import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { CORRELATION_HEADER_NAME } from './constants';
import type { ApiErrorCode } from './schemas';
import { logEvent } from './logger';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly publicMessage: string;
  public readonly extraHeaders: Record<string, string>;

  constructor(params: {
    status: number;
    code: ApiErrorCode;
    message: string;
    publicMessage?: string;
    extraHeaders?: Record<string, string>;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.publicMessage = params.publicMessage ?? params.message;
    this.extraHeaders = params.extraHeaders ?? {};
  }
}

export class ValidationError extends ApiError {
  constructor(message = 'Invalid request payload.') {
    super({ status: 400, code: 'VALIDATION_ERROR', message });
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Authentication required.') {
    super({ status: 401, code: 'UNAUTHENTICATED', message });
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = 'Insufficient permissions for this action.') {
    super({ status: 403, code: 'FORBIDDEN', message });
  }
}

export class NotFoundError extends ApiError {
  constructor(message = 'Requested resource was not found.') {
    super({ status: 404, code: 'NOT_FOUND', message });
  }
}

export class ConflictError extends ApiError {
  constructor(message = 'Resource conflict.') {
    super({ status: 409, code: 'CONFLICT', message });
  }
}

export class PayloadTooLargeError extends ApiError {
  constructor(message = 'Payload exceeds allowed limit.') {
    super({ status: 413, code: 'PAYLOAD_TOO_LARGE', message });
  }
}

export class RateLimitError extends ApiError {
  constructor(retryAfterSeconds: number, headers: Record<string, string> = {}) {
    super({
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Rate limit exceeded. Retry shortly.',
      extraHeaders: {
        'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))),
        ...headers,
      },
    });
  }
}

export class UpstreamError extends ApiError {
  constructor(message = 'Upstream source failed to respond.') {
    super({ status: 502, code: 'UPSTREAM_ERROR', message });
  }
}

export class DegradedError extends ApiError {
  constructor(message = 'Service temporarily degraded.') {
    super({ status: 503, code: 'SERVICE_DEGRADED', message });
  }
}

export function okResponse<T>(
  data: T,
  correlationId: string,
  init?: { status?: number; headers?: Record<string, string> }
): NextResponse {
  return NextResponse.json(
    { data },
    {
      status: init?.status ?? 200,
      headers: {
        [CORRELATION_HEADER_NAME]: correlationId,
        'Cache-Control': init?.headers?.['Cache-Control'] ?? 'no-store',
        ...init?.headers,
      },
    }
  );
}

export function toApiResponse(error: unknown, correlationId: string): NextResponse {
  if (error instanceof ApiError) {
    logEvent('warn', 'api_error', correlationId, {
      code: error.code,
      status: error.status,
      detail: error.message,
    });
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.publicMessage,
          correlationId,
        },
      },
      {
        status: error.status,
        headers: {
          [CORRELATION_HEADER_NAME]: correlationId,
          ...error.extraHeaders,
        },
      }
    );
  }

  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    const message = firstIssue
      ? `Invalid input at ${firstIssue.path.join('.') || 'request'}: ${firstIssue.message}`
      : 'Validation failed.';
    return toApiResponse(new ValidationError(message), correlationId);
  }

  const internalMessage = error instanceof Error ? error.message : 'Unexpected failure';
  logEvent('error', 'unhandled_api_error', correlationId, { detail: internalMessage });

  return NextResponse.json(
    {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        correlationId,
      },
    },
    {
      status: 500,
      headers: {
        [CORRELATION_HEADER_NAME]: correlationId,
      },
    }
  );
}
