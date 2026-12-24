/**
 * SafeFetcher: the ONLY module allowed to perform outbound HTTP requests.
 * Enforces SSRF DNS validation on every hop, max 3 redirects, 5 MB cap, 10s timeout,
 * and conditional ETag / If-Modified-Since headers.
 */

import {
  SAFE_FETCH_MAX_BYTES,
  SAFE_FETCH_MAX_REDIRECTS,
  SAFE_FETCH_TIMEOUT_MS,
} from './constants';
import { PayloadTooLargeError, UpstreamError } from './errors';
import { assertSafeUrl, type DnsResolver } from './ssrf';

export interface SafeFetchRequest {
  url: string;
  headers?: Record<string, string>;
  etag?: string | null;
  lastModified?: string | null;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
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
      } catch {
        throw new UpstreamError('Upstream fetch failed or timed out.');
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
        throw new UpstreamError(`Upstream returned status ${response.status}.`);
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
