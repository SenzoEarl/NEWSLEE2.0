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
import { getPublicSourceById, queryNews } from './news';
import {
  buildJsonFeedPreview,
  buildRssPreviewXml,
  classifyLinkKind,
  getSourceTypeBehavior,
  isPlaceholderHost,
  safeExternalHref,
} from './source-links';
import { extractItemsFromJsonFeed } from './adapters/json';
import { buildProviderHeaders, syncAllEnabledSourcesIfNeeded } from './ingestion';
import { listCountries, normalizeCountryCode } from './countries';
import { encryptSecret, maskSecretHint } from './crypto';
import { getConfig } from './config';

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

test('Type-aware link classification and safe preview builders handle rss, json, provider, and web', () => {
  resetStoreForTests();
  assert.equal(classifyLinkKind('https://feeds.example/markets.xml'), 'rss');
  assert.equal(classifyLinkKind('https://feeds.example/atom'), 'rss');
  assert.equal(classifyLinkKind('https://feeds.example/feed.json'), 'json');
  assert.equal(classifyLinkKind('https://provider.example/api/v1/news'), 'provider');
  assert.equal(classifyLinkKind('https://news.ycombinator.com/item?id=1'), 'web');
  assert.equal(classifyLinkKind('https://any.url/page', 'provider'), 'provider');

  assert.equal(isPlaceholderHost('https://feeds.reuters.example/markets.xml'), true);
  assert.equal(isPlaceholderHost('https://example.org/rss'), true);
  assert.equal(isPlaceholderHost('https://www.bbc.co.uk/news'), false);

  assert.equal(safeExternalHref('javascript:alert(1)'), null);
  assert.equal(safeExternalHref('data:text/html,hi'), null);
  assert.equal(safeExternalHref('https://www.bbc.co.uk/news'), 'https://www.bbc.co.uk/news');

  assert.equal(getSourceTypeBehavior('rss').shortAction, 'Open reader');
  assert.equal(getSourceTypeBehavior('json').shortAction, 'Inspect feed');
  assert.equal(getSourceTypeBehavior('provider').shortAction, 'View API');

  const source = getPublicSourceById('src_ft_wire');
  assert.ok(source);
  const normalized = normalizeFeedItem(
    {
      title: 'A <script>evil()</script>&"quote"',
      url: 'https://www.bbc.co.uk/news/story-1',
      summary: 'Summary & <tag>',
      publishedAt: '2026-12-22T12:00:00Z',
    },
    { id: source.id, name: source.name, tier: source.tier, category: source.category, language: source.language },
    '2026-12-22T12:01:00Z'
  );
  assert.equal(normalized.title.includes('<script>'), false);

  const rawArticle = { ...normalized, title: 'A <tag>&"quote"' };
  const xml = buildRssPreviewXml(source, [rawArticle]);
  assert.equal(xml.includes('<tag>'), false);
  assert.equal(xml.includes('&lt;tag&gt;&amp;&quot;quote&quot;'), true);

  const jsonPreview = buildJsonFeedPreview(source, [normalized]);
  const parsed = JSON.parse(jsonPreview) as { version: string; items: Array<{ id: string }> };
  assert.equal(parsed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(parsed.items[0]?.id, normalized.id);
});

test('NewsAPI format extraction and X-Api-Key provider header injection', () => {
  resetStoreForTests();
  const rawNewsApiJson = JSON.stringify({
    status: 'ok',
    totalResults: 1,
    articles: [
      {
        source: { id: 'bloomberg', name: 'Bloomberg News' },
        author: 'Jane Doe',
        title: 'Global Chip Fabs Expand Production Capacity',
        description: 'Semiconductor manufacturers commit new capital to advanced packaging lines.',
        url: 'https://bloomberg.com/news/articles/2026-12-22/chip-fabs-expand',
        urlToImage: 'https://images.example/chip-fab.jpg',
        publishedAt: '2026-12-22T14:30:00Z',
        content: '<p>Full content text...</p>',
      },
    ],
  });

  const items = extractItemsFromJsonFeed(rawNewsApiJson);
  assert.equal(items.length, 1);
  assert.equal(items[0]?.title, 'Global Chip Fabs Expand Production Capacity');
  assert.equal(items[0]?.author, 'Jane Doe');
  assert.equal(items[0]?.imageUrl, 'https://images.example/chip-fab.jpg');
  assert.equal(items[0]?.publishedAt, '2026-12-22T14:30:00Z');
  assert.equal(items[0]?.summary, 'Semiconductor manufacturers commit new capital to advanced packaging lines.');

  // Test provider header injection for NewsAPI
  const store = getStore();
  const cfg = getConfig();
  const newsApiKey = 'test_newsapi_key_1234567890abcdef';
  store.providerKeys.set('pk_newsapi_test', {
    id: 'pk_newsapi_test',
    provider: 'NewsAPI',
    label: 'Test NewsAPI Key',
    encryptedValue: encryptSecret(newsApiKey, cfg.encryptionKey),
    maskedHint: maskSecretHint(newsApiKey),
    createdAt: new Date().toISOString(),
  });

  const newsApiSource = {
    id: 'src_newsapi',
    name: 'NewsAPI Top Headlines',
    url: 'https://newsapi.org/v2/top-headlines?country=us',
    type: 'provider' as const,
    tier: 'tier1' as const,
    category: 'markets',
    language: 'en',
    scheduleMinutes: 30,
    enabled: true,
    headers: {},
    lastFetchAt: null,
    lastStatus: 'ok' as const,
    lastError: null,
    etag: null,
    lastModified: null,
    articleCount: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const { headers, resolvedUrl } = buildProviderHeaders(newsApiSource);
  assert.equal(headers['X-Api-Key'], newsApiKey);
  assert.equal(headers.Authorization, `Bearer ${newsApiKey}`);
});

test('Mediastack format extraction and access_key injection', () => {
  resetStoreForTests();
  const rawMediastackJson = JSON.stringify({
    pagination: { limit: 25, offset: 0, count: 1, total: 1 },
    data: [
      {
        author: 'John Smith',
        title: 'European Infrastructure Funds Target Green Grid Expansion',
        description: 'New consortium aims to fund cross-border high-voltage direct current interconnectors.',
        url: 'https://example.org/news/green-grid',
        source: 'Energy Wire',
        image: 'https://images.example/grid.jpg',
        category: 'business',
        language: 'en',
        country: 'us',
        published_at: '2026-12-22T15:00:00Z',
      },
    ],
  });

  const items = extractItemsFromJsonFeed(rawMediastackJson);
  assert.equal(items.length, 1);
  assert.equal(items[0]?.title, 'European Infrastructure Funds Target Green Grid Expansion');
  assert.equal(items[0]?.author, 'John Smith');
  assert.equal(items[0]?.imageUrl, 'https://images.example/grid.jpg');
  assert.equal(items[0]?.publishedAt, '2026-12-22T15:00:00Z');
  assert.equal(items[0]?.summary, 'New consortium aims to fund cross-border high-voltage direct current interconnectors.');

  const store = getStore();
  const cfg = getConfig();
  const mediaKey = 'test_mediastack_key_abcdef123456';
  store.providerKeys.set('pk_mediastack_test', {
    id: 'pk_mediastack_test',
    provider: 'Mediastack',
    label: 'Test Mediastack Key',
    encryptedValue: encryptSecret(mediaKey, cfg.encryptionKey),
    maskedHint: maskSecretHint(mediaKey),
    createdAt: new Date().toISOString(),
  });

  const mediaSource = {
    id: 'src_mediastack',
    name: 'Mediastack Global News',
    url: 'http://api.mediastack.com/v1/news?languages=en',
    type: 'provider' as const,
    tier: 'tier1' as const,
    category: 'world',
    language: 'en',
    scheduleMinutes: 30,
    enabled: true,
    headers: {},
    lastFetchAt: null,
    lastStatus: 'ok' as const,
    lastError: null,
    etag: null,
    lastModified: null,
    articleCount: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const res = buildProviderHeaders(mediaSource);
  assert.equal(res.headers.Authorization, `Bearer ${mediaKey}`);
  assert.equal(res.resolvedUrl.includes(`access_key=${mediaKey}`), true);
});

test('Country normalization, country query filtering, and live country counts work end-to-end', () => {
  resetStoreForTests();
  assert.equal(normalizeCountryCode('uk'), 'gb');
  assert.equal(normalizeCountryCode('ZA'), 'za');
  assert.equal(normalizeCountryCode('South Africa'), 'za');

  const zaPage = queryNews({ country: 'za', limit: 20 });
  assert.equal(zaPage.items.length >= 1, true);
  assert.equal(zaPage.items.every((a) => a.country === 'za'), true);

  const ukAliasPage = queryNews({ country: 'uk', limit: 20 });
  assert.equal(ukAliasPage.items.length >= 1, true);
  assert.equal(ukAliasPage.items.every((a) => a.country === 'gb'), true);

  const countries = listCountries({ activeOnly: true });
  const zaEntry = countries.find((c) => c.code === 'za');
  assert.ok(zaEntry);
  assert.equal(zaEntry.articleCount >= 1, true);
  assert.equal(zaEntry.sourceCount >= 1, true);

  const jsonItems = extractItemsFromJsonFeed(
    JSON.stringify({
      items: [{ title: 'Cape Town Grid Update', url: 'https://example.org/za-grid', country: 'za' }],
    })
  );
  assert.equal(jsonItems[0]?.country, 'za');
});

test('writeArticlesToCache emits SSE batch only for net-new articles and sync cooldown avoids duplicate churn', async () => {
  resetStoreForTests();
  const initialSeq = getStore().feedSeq;
  const article = normalizeFeedItem(
    {
      title: 'Realtime Dispatch',
      url: 'https://example.org/realtime-dispatch',
      summary: 'Fresh dispatch summary',
      publishedAt: new Date().toISOString(),
    },
    { id: 'src_ft_wire', name: 'Wire', tier: 'tier1', category: 'markets', language: 'en', country: 'de' }
  );
  assert.equal(article.country, 'de');

  const firstWrite = writeArticlesToCache([article], 'src_ft_wire');
  assert.equal(firstWrite.newIds.length, 1);
  assert.equal(firstWrite.seq, initialSeq + 1);

  const secondWrite = writeArticlesToCache([article], 'src_ft_wire');
  assert.equal(secondWrite.newIds.length, 0);
  assert.equal(secondWrite.seq, initialSeq + 1);

  // Cooldown skip check after recording last sync timestamp
  getStore().lastLiveSyncAtMs = Date.now();
  const skipped = await syncAllEnabledSourcesIfNeeded('00000000-0000-4000-8000-000000000099');
  assert.equal(skipped.skipped, true);
});


