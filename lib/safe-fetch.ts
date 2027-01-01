/**
 * SafeFetcher: the ONLY module allowed to perform outbound HTTP requests.
 * Enforces SSRF DNS validation on every hop, max 3 redirects, 5 MB cap, 10s timeout,
 * and conditional ETag / If-Modified-Since headers.
 */

import {
  SAFE_FETCH_MAX_BYTES,
  SAFE_FETCH_MAX_REDIRECTS,
  SAFE_FETCH_MAX_RETRIES,
  SAFE_FETCH_RETRY_DELAY_MS,
  SAFE_FETCH_TIMEOUT_MS,
} from './constants';
import { PayloadTooLargeError, UpstreamError } from './errors';
import { assertSafeUrl, type DnsResolver } from './ssrf';

const RETRYABLE_STATUS_CODES = new Set([429, 502, 503, 504]);

function delayMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SafeFetchRequest {
  url: string;
  headers?: Record<string, string>;
  etag?: string | null;
  lastModified?: string | null;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  allowDevLocalhost?: boolean;
  resolver?: DnsResolver;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResponse {
  status: number;
  notModified: boolean;
  url: string;
  body: string;
  contentType: string;
  etag: string | null;
  lastModified: string | null;
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new PayloadTooLargeError('Upstream response exceeded maximum allowed size.');
  }
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new PayloadTooLargeError('Upstream response exceeded maximum allowed size.');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new PayloadTooLargeError('Upstream response exceeded maximum allowed size.');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

export class SafeFetcher {
  public async fetchText(request: SafeFetchRequest): Promise<SafeFetchResponse> {
    const maxRetries = Math.max(0, request.maxRetries ?? SAFE_FETCH_MAX_RETRIES);
    const retryDelayMs = request.retryDelayMs ?? SAFE_FETCH_RETRY_DELAY_MS;

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.fetchOnce(request, attempt < maxRetries);
      } catch (err) {
        lastError = err;
        const isRetryable = err instanceof UpstreamError && err.message.startsWith('RETRYABLE:');
        if (!isRetryable || attempt >= maxRetries) {
          if (err instanceof UpstreamError && err.message.startsWith('RETRYABLE:')) {
            throw new UpstreamError(err.message.slice('RETRYABLE:'.length));
          }
          throw err;
        }
        await delayMs(retryDelayMs * (attempt + 1));
      }
    }

    throw lastError instanceof Error ? lastError : new UpstreamError('Upstream fetch failed.');
  }

  private async fetchOnce(request: SafeFetchRequest, allowRetry: boolean): Promise<SafeFetchResponse> {
    const maxBytes = request.maxBytes ?? SAFE_FETCH_MAX_BYTES;
    const timeoutMs = request.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;
    const maxRedirects = request.maxRedirects ?? SAFE_FETCH_MAX_REDIRECTS;
    const allowDevLocalhost =
      request.allowDevLocalhost ?? process.env.NODE_ENV !== 'production';
    const fetchImpl = request.fetchImpl ?? fetch;

    let currentUrl = request.url;
    const reqHeaders = new Headers({
      'User-Agent': 'NEWSLEE-Aggregator/2.0 (+https://newslee.example)',
      Accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml, text/xml;q=0.9',
      ...request.headers,
    });
    if (request.etag) reqHeaders.set('If-None-Match', request.etag);
    if (request.lastModified) reqHeaders.set('If-Modified-Since', request.lastModified);

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const validated = await assertSafeUrl(currentUrl, {
        allowDevLocalhost,
        resolver: request.resolver,
      });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;

      try {
        response = await fetchImpl(validated.toString(), {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const msg = isAbort ? 'Upstream fetch timed out.' : 'Upstream fetch network error.';
        throw new UpstreamError(allowRetry ? `RETRYABLE:${msg}` : msg);
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 304) {
        return {
          status: 304,
          notModified: true,
          url: validated.toString(),
          body: '',
          contentType: response.headers.get('content-type') ?? '',
          etag: response.headers.get('etag') ?? request.etag ?? null,
          lastModified: response.headers.get('last-modified') ?? request.lastModified ?? null,
        };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) {
          throw new UpstreamError('Too many redirects or missing redirect target.');
        }
        currentUrl = new URL(location, validated).toString();
        continue;
      }

      if (!response.ok) {
        const msg = `Upstream returned status ${response.status}.`;
        const retryable = allowRetry && RETRYABLE_STATUS_CODES.has(response.status);
        throw new UpstreamError(retryable ? `RETRYABLE:${msg}` : msg);
      }

      const body = await readBodyWithLimit(response, maxBytes);
      return {
        status: response.status,
        notModified: false,
        url: validated.toString(),
        body,
        contentType: response.headers.get('content-type') ?? '',
        etag: response.headers.get('etag'),
        lastModified: response.headers.get('last-modified'),
      };
    }

    throw new UpstreamError('Redirect limit exceeded.');
  }
}

export const safeFetcher = new SafeFetcher();
