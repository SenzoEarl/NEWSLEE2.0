/**
 * GET /api/v1/news/stream — Server-Sent Events stream emitting news.batch events.
 * Triggers coalesced live feed synchronization while connected so real-time dispatches flow continuously.
 */

import { authorizePublicRequest } from '@/lib/auth';
import {
  CORRELATION_HEADER_NAME,
  LIVE_SYNC_INTERVAL_MS,
  SSE_HEARTBEAT_MS,
  SSE_MAX_DURATION_MS,
} from '@/lib/constants';
import { toApiResponse } from '@/lib/errors';
import { syncAllEnabledSourcesIfNeeded } from '@/lib/ingestion';
import { getCorrelationId } from '@/lib/logger';
import { getReplayBatchesSince, getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request.headers);
  try {
    const rateHeaders = authorizePublicRequest(request, 'news:read');
    const url = new URL(request.url);
    const lastIdHeader = request.headers.get('last-event-id') ?? url.searchParams.get('cursor') ?? '0';
    let lastSeq = Number.parseInt(lastIdHeader, 10);
    if (!Number.isFinite(lastSeq) || lastSeq < 0) lastSeq = 0;

    const encoder = new TextEncoder();
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let syncTimer: ReturnType<typeof setInterval> | null = null;
    let stopTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (syncTimer) clearInterval(syncTimer);
      if (stopTimer) clearTimeout(stopTimer);
    };

    const stream = new ReadableStream({
      start(controller) {
        const sendEvent = (event: string, data: unknown, id?: number) => {
          const idLine = id !== undefined ? `id: ${id}\n` : '';
          controller.enqueue(encoder.encode(`${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        const replay = getReplayBatchesSince(lastSeq);
        for (const batch of replay) {
          lastSeq = Math.max(lastSeq, batch.seq);
          sendEvent('news.batch', batch, batch.seq);
        }

        if (replay.length === 0) {
          sendEvent('connected', { feedSeq: getStore().feedSeq, replayCount: 0 });
        }

        void syncAllEnabledSourcesIfNeeded(correlationId);

        pollTimer = setInterval(() => {
          const nextBatches = getReplayBatchesSince(lastSeq);
          for (const batch of nextBatches) {
            lastSeq = Math.max(lastSeq, batch.seq);
            sendEvent('news.batch', batch, batch.seq);
          }
        }, 3000);

        syncTimer = setInterval(() => {
          void syncAllEnabledSourcesIfNeeded(correlationId);
        }, LIVE_SYNC_INTERVAL_MS);

        heartbeatTimer = setInterval(() => {
          controller.enqueue(encoder.encode(`: heartbeat ${Date.now()}\n\n`));
        }, SSE_HEARTBEAT_MS);

        stopTimer = setTimeout(() => {
          cleanup();
          controller.close();
        }, SSE_MAX_DURATION_MS);

        request.signal.addEventListener('abort', () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
        });
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...rateHeaders,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        [CORRELATION_HEADER_NAME]: correlationId,
      },
    });
  } catch (err) {
    return toApiResponse(err, correlationId);
  }
}
