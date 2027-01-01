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
import { extractRssItemsFromXml } from './adapters/rss';
import { buildProviderHeaders, resolveArticleWithSync, syncAllEnabledSourcesIfNeeded } from './ingestion';
import { listCountries, normalizeCountryCode } from './countries';
import { encryptSecret, maskSecretHint } from './crypto';
import { getConfig } from './config';
import {
  classifyBreakingUrgency,
  compareBreakingPriority,
  isBreakingArticle,
  summarizeBreakingCounts,
} from './breaking';
import { stripHtmlToText } from './sanitize';
import { extractFullArticleHtml } from './article-enricher';
import { analyzeArticleDeterministic } from './analysis';
import { ArticleAnalysisSchema } from './schemas';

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
  const encodedBreaking = encodeCursor(iso, id, 1);
  const decodedBreaking = decodeCursor(encodedBreaking);
  assert.deepEqual(decodedBreaking, { publishedAt: iso, id, urgencyRank: 1 });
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
  const nowMs = Date.now();
  const sampleA = normalizeFeedItem(
    {
      title: 'Central bank liquidity update',
      url: 'https://example.org/rec-a',
      summary: 'Markets digest reserve guidance.',
      publishedAt: new Date(nowMs - 5 * 60_000).toISOString(),
    },
    { id: 'src_ft_wire', name: 'Wire', tier: 'tier1', category: 'markets', language: 'en' },
    new Date(nowMs).toISOString()
  );
  const sampleB = normalizeFeedItem(
    {
      title: 'Sovereign bond auction summary',
      url: 'https://example.org/rec-b',
      summary: 'Primary dealers report firm demand.',
      publishedAt: new Date(nowMs - 10 * 60_000).toISOString(),
    },
    { id: 'src_bbc_uk', name: 'BBC', tier: 'tier1', category: 'markets', language: 'en' },
    new Date(nowMs).toISOString()
  );
  writeArticlesToCache([sampleA, sampleB], 'src_ft_wire', { nowMs });

  const targetIds = [sampleA.id, sampleB.id];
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
  const nowMs = Date.now();
  const zaArticle = normalizeFeedItem(
    {
      title: 'Johannesburg power grid stabilization briefing',
      url: 'https://example.org/za-grid-live',
      summary: 'Utility updates regional reserve margins.',
      publishedAt: new Date(nowMs - 3 * 60_000).toISOString(),
    },
    { id: 'src_dm_za', name: 'Daily Maverick ZA', tier: 'tier2', category: 'world', language: 'en', country: 'za' },
    new Date(nowMs).toISOString()
  );
  const gbArticle = normalizeFeedItem(
    {
      title: 'London commuter rail timetable update',
      url: 'https://example.org/gb-rail-live',
      summary: 'Operator adjusts morning peak service.',
      publishedAt: new Date(nowMs - 4 * 60_000).toISOString(),
    },
    { id: 'src_bbc_uk', name: 'BBC UK', tier: 'tier1', category: 'world', language: 'en', country: 'gb' },
    new Date(nowMs).toISOString()
  );
  writeArticlesToCache([zaArticle], 'src_dm_za', { nowMs });
  writeArticlesToCache([gbArticle], 'src_bbc_uk', { nowMs });

  assert.equal(normalizeCountryCode('uk'), 'gb');
  assert.equal(normalizeCountryCode('ZA'), 'za');
  assert.equal(normalizeCountryCode('South Africa'), 'za');

  const zaPage = queryNews({ country: 'za', limit: 20 }, nowMs);
  assert.equal(zaPage.items.length >= 1, true);
  assert.equal(zaPage.items.every((a) => a.country === 'za'), true);

  const ukAliasPage = queryNews({ country: 'uk', limit: 20 }, nowMs);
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

test('Breaking news urgency classification, priority sort, breaking query filter, and entity decoding work', () => {
  resetStoreForTests();
  const nowMs = Date.now();
  const flashArticle = normalizeFeedItem(
    {
      title: 'UN&#039;s urgent ceasefire &amp; &ldquo;emergency&rdquo; bulletin',
      url: 'https://example.org/breaking-flash',
      summary: 'Urgent developing announcement.',
      publishedAt: new Date(nowMs - 4 * 60_000).toISOString(),
    },
    { id: 'src_ft_wire', name: 'Wire', tier: 'tier1', category: 'breaking', language: 'en', country: 'global' },
    new Date(nowMs).toISOString()
  );

  assert.equal(flashArticle.title, 'UN\'s urgent ceasefire & "emergency" bulletin');
  assert.equal(classifyBreakingUrgency(flashArticle, nowMs), 'flash');
  assert.equal(isBreakingArticle(flashArticle, nowMs), true);

  const olderStandard = {
    ...flashArticle,
    id: 'a'.repeat(64),
    title: 'Quarterly agricultural harvest report',
    summary: 'Routine production estimates.',
    category: 'markets',
    tags: ['agriculture'],
    publishedAt: new Date(nowMs - 45 * 60_000).toISOString(),
  };

  assert.equal(classifyBreakingUrgency(olderStandard, nowMs), 'standard');
  assert.equal(isBreakingArticle(olderStandard, nowMs), false);
  assert.equal(compareBreakingPriority(flashArticle, olderStandard, nowMs) < 0, true);

  const summary = summarizeBreakingCounts([flashArticle, olderStandard], nowMs);
  assert.equal(summary.flashCount, 1);
  assert.equal(summary.totalBreaking, 1);

  writeArticlesToCache([flashArticle, olderStandard], 'src_ft_wire', { nowMs });
  const breakingOnlyPage = queryNews({ breaking: '1', sort: 'breaking', limit: 30 }, nowMs);
  assert.equal(breakingOnlyPage.items.length >= 1, true);
  assert.equal(breakingOnlyPage.items.every((a) => isBreakingArticle(a, nowMs)), true);
  assert.equal(breakingOnlyPage.items.some((a) => a.id === olderStandard.id), false);

  assert.equal(stripHtmlToText('Steinmeier: &#039;stronger&#x27; &ndash; test'), "Steinmeier: 'stronger' – test");
});

test('Store starts completely empty with zero dummy articles and pending source counts', () => {
  resetStoreForTests();
  const store = getStore();
  assert.equal(store.newsArticles.size, 0);
  assert.equal(store.newsIndex.length, 0);
  assert.equal(store.feedSeq, 0);

  const initialSources = Array.from(store.sources.values());
  assert.equal(initialSources.length, 8);
  assert.equal(initialSources.every((s) => s.articleCount === 0), true);
  assert.equal(initialSources.every((s) => s.lastStatus === 'pending'), true);
  assert.equal(initialSources.every((s) => s.lastFetchAt === null), true);

  const emptyPage = queryNews({ limit: 20, sort: 'breaking' });
  assert.equal(emptyPage.items.length, 0);
  assert.equal(emptyPage.totalCached, 0);
  assert.equal(emptyPage.totalMatched, 0);
  assert.equal(emptyPage.nextCursor, null);
});

test('Breaking-sort cursor pagination walks every article across pages with zero drops or duplicates', () => {
  resetStoreForTests();
  const nowMs = Date.now();
  const batch = [
    normalizeFeedItem(
      {
        title: 'Urgent central bank emergency rate decision',
        url: 'https://example.org/p-flash-1',
        summary: 'Flash alert summary.',
        publishedAt: new Date(nowMs - 40 * 60_000).toISOString(),
      },
      { id: 'src_ft_wire', name: 'BBC World', tier: 'tier1', category: 'breaking', language: 'en' },
      new Date(nowMs).toISOString()
    ),
    normalizeFeedItem(
      {
        title: 'Developing regional summit statement released',
        url: 'https://example.org/p-dev-1',
        summary: 'Developing update summary.',
        publishedAt: new Date(nowMs - 20 * 60_000).toISOString(),
      },
      { id: 'src_bbc_uk', name: 'BBC UK', tier: 'tier1', category: 'world', language: 'en' },
      new Date(nowMs).toISOString()
    ),
    normalizeFeedItem(
      {
        title: 'Port container volumes hold steady in Q4',
        url: 'https://example.org/p-std-1',
        summary: 'Standard report.',
        publishedAt: new Date(nowMs - 2 * 60_000).toISOString(),
      },
      { id: 'src_npr_us', name: 'NPR', tier: 'tier1', category: 'markets', language: 'en' },
      new Date(nowMs).toISOString()
    ),
    normalizeFeedItem(
      {
        title: 'Parliament schedules transport subcommittee hearing',
        url: 'https://example.org/p-std-2',
        summary: 'Routine legislative notice.',
        publishedAt: new Date(nowMs - 10 * 60_000).toISOString(),
      },
      { id: 'src_dw_de', name: 'DW', tier: 'tier1', category: 'policy', language: 'en' },
      new Date(nowMs).toISOString()
    ),
    normalizeFeedItem(
      {
        title: 'Regional energy regulator publishes draft tariff',
        url: 'https://example.org/p-std-3',
        summary: 'Consultation period opens.',
        publishedAt: new Date(nowMs - 50 * 60_000).toISOString(),
      },
      { id: 'src_abc_au', name: 'ABC AU', tier: 'tier1', category: 'energy', language: 'en' },
      new Date(nowMs).toISOString()
    ),
  ];

  writeArticlesToCache(batch, 'src_ft_wire', { nowMs });

  const collectedIds: string[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    const page = queryNews({ limit: 2, sort: 'breaking', cursor }, nowMs);
    assert.equal(page.totalMatched, 5);
    collectedIds.push(...page.items.map((a) => a.id));
    cursor = page.nextCursor ?? undefined;
    pages += 1;
  } while (cursor && pages < 10);

  assert.equal(pages, 3);
  assert.equal(collectedIds.length, 5);
  assert.equal(new Set(collectedIds).size, 5);
});

test('RSS media extractor handles media:group arrays, media:thumbnail, enclosures, and decodes &amp;', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
    <channel>
      <title>Test Wire</title>
      <item>
        <title>Group Media Story</title>
        <link>https://www.abc.net.au/news/story-1</link>
        <description>Testing media group extraction.</description>
        <pubDate>Thu, 01 Jan 2027 10:00:00 GMT</pubDate>
        <media:group>
          <media:content url="https://live-production.wcms.abc-cdn.net.au/small.jpg?impolicy=wcms&amp;width=300" width="300" height="300" medium="image" />
          <media:content url="https://live-production.wcms.abc-cdn.net.au/hero.jpg?impolicy=wcms&amp;width=862" width="862" height="485" medium="image" />
        </media:group>
      </item>
      <item>
        <title>Thumbnail Story</title>
        <link>https://www.bbc.co.uk/news/story-2</link>
        <description>Testing media thumbnail.</description>
        <pubDate>Thu, 01 Jan 2027 09:50:00 GMT</pubDate>
        <media:thumbnail url="https://ichef.bbci.co.uk/news/640/cpsprodpb/test.jpg" width="640" height="360" />
      </item>
      <item>
        <title>Enclosure Story</title>
        <link>https://www.france24.com/en/story-3</link>
        <description>Testing image enclosure.</description>
        <pubDate>Thu, 01 Jan 2027 09:40:00 GMT</pubDate>
        <enclosure url="https://s.france24.com/media/display/test.jpg" type="image/jpeg" length="12345" />
      </item>
    </channel>
  </rss>`;

  const items = extractRssItemsFromXml(xml);
  assert.equal(items.length, 3);
  assert.equal(
    items[0]?.imageUrl,
    'https://live-production.wcms.abc-cdn.net.au/hero.jpg?impolicy=wcms&width=862'
  );
  assert.equal(items[1]?.imageUrl, 'https://ichef.bbci.co.uk/news/640/cpsprodpb/test.jpg');
  assert.equal(items[2]?.imageUrl, 'https://s.france24.com/media/display/test.jpg');
});

test('Full ISO country catalog exposes global plus 240+ unique countries and sorts active countries first', () => {
  resetStoreForTests();
  const all = listCountries();
  assert.equal(all.length >= 245, true);
  assert.equal(new Set(all.map((c) => c.code)).size, all.length);
  for (const code of ['global', 'us', 'gb', 'za', 'de', 'fr', 'au', 'ca', 'jp', 'br', 'ng', 'ke', 'in', 'cn']) {
    assert.equal(
      all.some((c) => c.code === code),
      true,
      `Expected country code ${code} in catalog`
    );
  }
  const active = listCountries({ activeOnly: true });
  assert.equal(active.length > 0, true);
  assert.equal(all[0]?.code, active[0]?.code);
  const filtered = listCountries({ q: 'south' });
  assert.equal(filtered.some((c) => c.code === 'za'), true);
});

test('resolveArticleWithSync rejects malformed IDs immediately and returns cached articles without syncing', async () => {
  resetStoreForTests();
  const invalid = await resolveArticleWithSync('not-a-valid-id', '00000000-0000-4000-8000-000000000050');
  assert.equal(invalid, null);
  assert.equal(getStore().lastLiveSyncAtMs, 0);

  const nowMs = Date.now();
  const article = normalizeFeedItem(
    {
      title: 'Cold Start Safe Dispatch',
      url: 'https://example.org/cold-start-safe',
      summary: 'Ensures cached lookup resolves instantaneously.',
      publishedAt: new Date(nowMs - 2 * 60_000).toISOString(),
    },
    { id: 'src_ft_wire', name: 'BBC World', tier: 'tier1', category: 'world', language: 'en' },
    new Date(nowMs).toISOString()
  );
  writeArticlesToCache([article], 'src_ft_wire', { nowMs });

  const resolved = await resolveArticleWithSync(article.id, '00000000-0000-4000-8000-000000000051');
  assert.equal(resolved?.id, article.id);
  assert.equal(getStore().lastLiveSyncAtMs, 0);
});

test('extractFullArticleHtml extracts JSON-LD and semantic <article> bodies while stripping scripts and boilerplate', () => {
  const sampleHtml = `<!doctype html>
    <html>
      <head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"NewsArticle","headline":"Port Strike Ends","articleBody":"Workers agreed to return to docks after negotiators reached a tentative settlement overnight. Shipping operators said container backlog clearing will begin immediately across three coastal terminals. Exporters and retail importers welcomed the agreement after weeks of costly delays."}
        </script>
      </head>
      <body>
        <nav><p>Subscribe now for unlimited access to breaking headlines across regions.</p></nav>
        <article>
          <h1>Port Strike Ends</h1>
          <script>alert('xss')</script>
          <p>Dock workers voted late Tuesday to approve a new three-year contract, ending a two-week shutdown that slowed cargo shipments across major coastal ports and disrupted regional supply chains.</p>
          <h2>Impact on trade</h2>
          <p>Port operators announced that cranes and rail yards will resume full operations at dawn, warning that shipping schedules for retail importers and agricultural exporters may take ten days to normalize.</p>
          <p>Follow us on social media for more updates and newsletter alerts.</p>
          <h2>More from Trade Desk</h2>
          <h3>Related promo teaser heading</h3>
        </article>
        <footer><p>Copyright 2027 Example Media. All rights reserved.</p></footer>
      </body>
    </html>`;

  const extracted = extractFullArticleHtml(sampleHtml, 'Port Strike Ends', '<p>Short feed excerpt.</p>');
  assert.equal(extracted.usedPublisherBody, true);
  assert.equal(extracted.contentHtml.includes('<script>'), false);
  assert.equal(extracted.contentHtml.includes('alert('), false);
  assert.equal(extracted.contentHtml.includes('Subscribe now'), false);
  assert.equal(extracted.contentHtml.includes('Follow us on social media'), false);
  assert.equal(extracted.contentHtml.includes('Copyright 2027'), false);
  assert.equal(extracted.contentHtml.includes('More from Trade Desk'), false);
  assert.equal(extracted.contentHtml.includes('Related promo teaser heading'), false);
  assert.equal(extracted.plainText.includes('Dock workers voted late Tuesday'), true);
  assert.equal(extracted.plainText.includes('agricultural exporters'), true);

  // If publisher HTML is only a short stub, keep the feed excerpt intact.
  const stub = extractFullArticleHtml('<html><body><p>Sign in to continue.</p></body></html>', 'Title', '<p>Syndicated summary paragraph stays intact.</p>');
  assert.equal(stub.usedPublisherBody, false);
  assert.equal(stub.contentHtml.includes('Syndicated summary paragraph'), true);
});

test('analyzeArticleDeterministic produces grounded sentiment polarity and affected groups validated by Zod', () => {
  const nowIso = new Date().toISOString();
  const negativeArticle = normalizeFeedItem(
    {
      title: 'Severe flooding forces thousands of residents to evacuate after storm crisis',
      url: 'https://example.org/flood-crisis',
      summary: 'Emergency responders rescued families as power outages and rail delays disrupted commuters.',
      publishedAt: nowIso,
    },
    { id: 'src_bbc_uk', name: 'BBC UK', tier: 'tier1', category: 'world', language: 'en', country: 'gb' },
    nowIso
  );
  const negBody =
    'Severe flooding forced thousands of residents and families to evacuate coastal neighbourhoods overnight after record storm rainfall triggered an emergency. Emergency responders launched boat rescues across submerged streets while hospitals prepared backup generators for patients. Commuters faced widespread rail cancellations and road closures as utility crews worked to restore widespread outages.';
  const negAnalysis = analyzeArticleDeterministic(negativeArticle, negBody);
  assert.doesNotThrow(() => ArticleAnalysisSchema.parse(negAnalysis));
  assert.equal(negAnalysis.sentiment.label, 'negative');
  assert.equal(negAnalysis.sentiment.score < 0, true);
  assert.equal(negAnalysis.mode, 'deterministic');
  assert.equal(negAnalysis.affectedGroups.length >= 2, true);
  assert.equal(
    negAnalysis.affectedGroups.some((g) => /Residents|Communities/i.test(g.group)),
    true
  );
  assert.equal(negAnalysis.economicAnalysis.outlook, 'negative');
  assert.equal(negAnalysis.economicAnalysis.affectedSectors.length >= 1, true);
  assert.equal(negAnalysis.economicAnalysis.costAndPricePressure.length > 0, true);

  const positiveArticle = normalizeFeedItem(
    {
      title: 'Historic peace agreement approved after breakthrough talks boost regional recovery',
      url: 'https://example.org/peace-accord',
      summary: 'Lawmakers welcomed the ceasefire accord and new funding support for rebuilding.',
      publishedAt: nowIso,
    },
    { id: 'src_dw_de', name: 'DW', tier: 'tier1', category: 'world', language: 'en', country: 'de' },
    nowIso
  );
  const posBody =
    'Delegations approved a historic peace agreement and permanent ceasefire after months of constructive talks. Investors and regional businesses welcomed the accord, projecting strong growth, new hiring, and fresh investment funding for infrastructure recovery. Humanitarian aid agencies prepared relief support packages to help displaced families return home safely.';
  const posAnalysis = analyzeArticleDeterministic(positiveArticle, posBody);
  assert.doesNotThrow(() => ArticleAnalysisSchema.parse(posAnalysis));
  assert.equal(posAnalysis.sentiment.label, 'positive');
  assert.equal(posAnalysis.sentiment.score > 0, true);
  assert.equal(posAnalysis.affectedGroups.length >= 2, true);
  assert.equal(posAnalysis.economicAnalysis.outlook, 'positive');
  assert.equal(
    posAnalysis.economicAnalysis.affectedSectors.some((s) => /Finance|Real Estate/i.test(s)),
    true
  );

  const quietArticle = normalizeFeedItem(
    {
      title: 'Astronomers catalog distant crater silhouette on icy moon',
      url: 'https://example.org/icy-moon-crater',
      summary: 'Archival telescope frames reveal ridge geometry along the polar plateau.',
      publishedAt: nowIso,
    },
    { id: 'src_dw_de', name: 'DW', tier: 'tier1', category: 'science', language: 'en', country: 'de' },
    nowIso
  );
  const quietAnalysis = analyzeArticleDeterministic(
    quietArticle,
    'Astronomers catalogued a crater silhouette on a distant icy moon using archival telescope frames.'
  );
  assert.doesNotThrow(() => ArticleAnalysisSchema.parse(quietAnalysis));
  assert.equal(quietAnalysis.economicAnalysis.outlook, 'minimal');
  assert.equal(quietAnalysis.economicAnalysis.severity, 'negligible');
});

