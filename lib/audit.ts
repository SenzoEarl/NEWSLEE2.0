/**
 * Audit trail writer for all admin mutations.
 * Security: strips any accidental secret or news-content fields before recording.
 */

import { randomUUID } from 'node:crypto';
import { getStore, type AuditEventRow } from './store';

const BLOCKED_AUDIT_KEYS = new Set([
  'password',
  'passwordhash',
  'secret',
  'apikey',
  'token',
  'contenthtml',
  'summary',
  'body',
  'title',
  'rawpayload',
]);

export function writeAuditEvent(params: {
  actor: string;
  action: string;
  target: string;
  correlationId: string;
  metadata?: Record<string, string | number | boolean | null>;
}): AuditEventRow {
  const safeMeta: Record<string, string | number | boolean | null> = {};
  if (params.metadata) {
    for (const [k, v] of Object.entries(params.metadata)) {
      if (!BLOCKED_AUDIT_KEYS.has(k.toLowerCase())) {
        safeMeta[k] = typeof v === 'string' ? v.slice(0, 200) : v;
      }
    }
  }

  const row: AuditEventRow = {
    id: randomUUID(),
    actor: params.actor,
    action: params.action,
    target: params.target,
    metadata: safeMeta,
    correlationId: params.correlationId,
    createdAt: new Date().toISOString(),
  };

  const store = getStore();
  store.auditEvents.unshift(row);
  if (store.auditEvents.length > 500) {
    store.auditEvents.pop();
  }
  return row;
}
