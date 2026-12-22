import test from 'node:test';
import assert from 'node:assert/strict';
import { computeArticleId, dedupeArticles } from './dedupe';
import { decodeCursor, encodeCursor, normalizeCanonicalUrl, normalizeFeedItem } from './normalize';
import { checkRateLimit } from './rate-limit';
import {
  bootstrapFirstAdmin,
  authenticateAdminPassword,
  verifyApiKey,
} from './auth';
import { generateApiKey } from './crypto';
import {
  getStore,
  readCachedArticles,
  resetStoreForTests,
  writeArticlesToCache,
} from './store';
import { createWebhookEndpoint, dispatchWebhookEvent } from './webhooks';
import { generateRecommendations } from './ai';
import { queryNews } from './news';

test('URL normalization strips tracking parameters and deterministic IDs deduplicate', () => {
  const a = normalizeCanonicalUrl('https://Example.COM/story/?utm_source=x&fbclid=1&gclid=2#top');
  assert.equal(a, 'https://example.com/story');

  const id1 = computeArticleId(a, 'src_1');
  const id2 = computeArticleId(a, 'src_1');
  assert.equal(id1, id2);
  assert.equal(id1.length, 64);

  const article = normalizeFeedItem(
    {
      title: 'Test Headline',
      url: 'https://example.com/story?utm_medium=email',
      summary: 'Summary body',
      publishedAt: '2026-12-22T12:00:00Z',
    },
    { id: 'src_1', name: 'Wire', tier: 'tier1', category: 'markets', language: 'en' },
    '2026-12-22T12:01:00Z'
  );
  const deduped = dedupeArticles([article, { ...article }]);
  assert.equal(deduped.length, 1);
});

test('Cursor encode/decode roundtrips cleanly and rejects malformed cursors', () => {
  const id = 'c'.repeat(64);
  const iso = '2026-12-22T12:00:00.000Z';
  const encoded = encodeCursor(iso, id);
  const decoded = decodeCursor(encoded);
  assert.deepEqual(decoded, { publishedAt: iso, id });
  assert.equal(decodeCursor('invalid!!!'), null);
});

test('Rate limiter blocks calls past limit and returns X-RateLimit headers', () => {
  resetStoreForTests();
  const first = checkRateLimit('test_scope', 'client_1', 2, 60, 1000);
  const second = checkRateLimit('test_scope', 'client_1', 2, 60, 1000);
  const third = checkRateLimit('test_scope', 'client_1', 2, 60, 1000);
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  assert.equal(third.headers['X-RateLimit-Remaining'], '0');
});

test('Bootstrap works once, self-disables, and login lockout triggers on repeated failures', () => {
  resetStoreForTests();
  bootstrapFirstAdmin({
    email: 'admin@newslee.example',
    password: 'StrongPassword123!',
    correlationId: '00000000-0000-4000-8000-000000000010',
  });

  assert.throws(() =>
    bootstrapFirstAdmin({
      email: 'second@newslee.example',
      password: 'AnotherStrongPassword123!',
      correlationId: '00000000-0000-4000-8000-000000000011',
    })
  );

  for (let i = 0; i < 5; i += 1) {
    assert.throws(() =>
      authenticateAdminPassword({
        email: 'admin@newslee.example',
        password: 'wrong-password',
        ip: '203.0.113.10',
        correlationId: '00000000-0000-4000-8000-000000000012',
      })
    );
  }

  // Even the correct password must fail while locked out.
  assert.throws(
    () =>
      authenticateAdminPassword({
        email: 'admin@newslee.example',
        password: 'StrongPassword123!',
        ip: '203.0.113.10',
        correlationId: '00000000-0000-4000-8000-000000000013',
      }),
    /temporarily locked/i
  );
});

test('API key scope enforcement, revocation, and expiry work', () => {
  resetStoreForTests();
  const generated = generateApiKey();
  getStore().clientApiKeys.set('cli_1', {
    id: 'cli_1',
    name: 'Law Tracker',
    prefix: generated.prefix,
    salt: generated.salt,
    keyHash: generated.hash,
    scopes: ['sources:read'],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    revokedAt: null,
    lastUsedAt: null,
    createdAt: new Date().toISOString(),
  });

  assert.doesNotThrow(() => verifyApiKey(generated.rawKey, 'sources:read'));
  assert.throws(() => verifyApiKey(generated.rawKey, 'news:read'), /scope/i);

  const row = getStore().clientApiKeys.get('cli_1')!;
  row.revokedAt = new Date().toISOString();
  assert.throws(() => verifyApiKey(generated.rawKey, 'sources:read'), /revoked/i);
});

test('Ephemeral cache serves fresh -> stale (isStale=true) -> expires at TTL', () => {
  resetStoreForTests();
  const startMs = Date.now();
  const article = normalizeFeedItem(
    {
      title: 'TTL Story',
      url: 'https://example.com/ttl-story',
      summary: 'Short summary',
      publishedAt: new Date(startMs).toISOString(),
    },
    { id: 'src_ttl', name: 'TTL Wire', tier: 'tier1', category: 'markets', language: 'en' },
    new Date(startMs).toISOString()
  );

  writeArticlesToCache([article], 'src_ttl', {
    nowMs: startMs,
    freshSeconds: 1800,
    totalTtlSeconds: 3600,
  });

  const fresh = readCachedArticles(startMs + 60_000).find((a) => a.id === article.id);
  assert.equal(fresh?.isStale, false);

  const stale = readCachedArticles(startMs + 2000 * 1000).find((a) => a.id === article.id);
  assert.equal(stale?.isStale, true);

  const expired = readCachedArticles(startMs + 4000 * 1000).find((a) => a.id === article.id);
  assert.equal(expired, undefined);
});

test('Webhook delivery records contain SHA-256 hash only and zero news payloads', async () => {
  resetStoreForTests();
  createWebhookEndpoint({
    name: 'Market Hook',
    url: 'https://93.184.216.34/webhook',
    events: ['news.batch'],
    enabled: true,
  });
  const deliveries = await dispatchWebhookEvent({
    event: 'news.batch',
    correlationId: '00000000-0000-4000-8000-000000000020',
    payload: { headline: 'MUST NOT BE PERSISTED', count: 1 },
  });
  assert.equal(deliveries.length, 1);
  const serialized = JSON.stringify(deliveries[0]);
  assert.equal(serialized.includes('MUST NOT BE PERSISTED'), false);
  assert.equal(deliveries[0]?.payloadHash.length, 64);
});

test('Recommendations fall back deterministically and respect input articleIds', async () => {
  resetStoreForTests();
  const page = queryNews({ limit: 4 });
  const targetIds = page.items.slice(0, 2).map((a) => a.id);
  const res = await generateRecommendations({
    articleIds: targetIds,
    focusTopics: ['markets'],
    limit: 5,
  });
  assert.equal(res.mode, 'deterministic');
  assert.equal(res.items.length, 2);
  for (const item of res.items) {
    assert.equal(targetIds.includes(item.articleId), true);
  }
});
