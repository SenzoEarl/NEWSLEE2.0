/**
 * Named application constants and security thresholds.
 * Invariants: cache windows strictly enforce 30m fresh + 30m stale (60m total TTL).
 * No magic numbers should appear in service modules or routes.
 */

export const CACHE_FRESH_SECONDS = 1800;
export const CACHE_STALE_SECONDS = 1800;
export const CACHE_TOTAL_TTL_SECONDS = CACHE_FRESH_SECONDS + CACHE_STALE_SECONDS;
export const NEWS_INDEX_MAX_ITEMS = 500;
export const RECOMMENDATION_CACHE_TTL_SECONDS = 600;

export const SAFE_FETCH_MAX_BYTES = 5 * 1024 * 1024;
export const SAFE_FETCH_TIMEOUT_MS = 10_000;
export const SAFE_FETCH_MAX_REDIRECTS = 3;
export const JSON_MAX_DEPTH = 12;

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_OPEN_MS = 10 * 60 * 1000;

export const SESSION_COOKIE_NAME = 'newslee_session';
export const CSRF_COOKIE_NAME = 'newslee_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';
export const CORRELATION_HEADER_NAME = 'x-correlation-id';
export const SESSION_TTL_SECONDS = 24 * 60 * 60;
export const MFA_CHALLENGE_TTL_SECONDS = 5 * 60;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCKOUT_SECONDS = 15 * 60;

export const DEFAULT_NEWS_LIMIT = 20;
export const MAX_NEWS_LIMIT = 50;
export const PUBLIC_RATE_LIMIT = 120;
export const PUBLIC_RATE_WINDOW_SECONDS = 60;
export const ADMIN_RATE_LIMIT = 60;
export const ADMIN_RATE_WINDOW_SECONDS = 60;
export const LOGIN_RATE_LIMIT = 10;
export const LOGIN_RATE_WINDOW_SECONDS = 300;

export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300;
export const WEBHOOK_MAX_ATTEMPTS = 3;
export const SSE_HEARTBEAT_MS = 15_000;
export const SSE_MAX_DURATION_MS = 55_000;
export const SSE_REPLAY_WINDOW_SIZE = 100;

export const AI_MAX_INPUT_ARTICLES = 20;
export const AI_MAX_TEXT_CHARS = 500;

export const BLOCKED_BOOTSTRAP_PASSWORDS = new Set([
  'password1',
  'password123',
  'password1234',
  'admin1234567',
  'changeme1234',
  '123456789012',
]);

export const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'source',
  'spm',
  'igshid',
]);

export const TOPICS = [
  { slug: 'breaking', label: 'Breaking', description: 'Flash alerts, urgent bulletins, and developing breaking news.' },
  { slug: 'markets', label: 'Markets', description: 'Central banks, sovereign debt, equities, and trade flows.' },
  { slug: 'law', label: 'Law', description: 'High-court rulings, regulatory enforcement, and legislative filings.' },
  { slug: 'technology', label: 'Technology', description: 'Semiconductors, infrastructure, cybersecurity, and compute policy.' },
  { slug: 'energy', label: 'Energy', description: 'Grid transitions, offshore wind, LNG, and commodity supply.' },
  { slug: 'world', label: 'World', description: 'Maritime logistics, diplomatic treaties, and regional briefings.' },
  { slug: 'science', label: 'Science', description: 'Peer-reviewed breakthroughs, clinical trials, and aerospace missions.' },
] as const;

export const TOPIC_SLUGS = TOPICS.map((t) => t.slug);

export interface CountryMeta {
  code: string;
  name: string;
  region: string;
}

export const COUNTRIES: readonly CountryMeta[] = [
  { code: 'global', name: 'Global / International', region: 'Global' },
  { code: 'us', name: 'United States', region: 'Americas' },
  { code: 'gb', name: 'United Kingdom', region: 'Europe' },
  { code: 'za', name: 'South Africa', region: 'Africa' },
  { code: 'de', name: 'Germany', region: 'Europe' },
  { code: 'fr', name: 'France', region: 'Europe' },
  { code: 'ca', name: 'Canada', region: 'Americas' },
  { code: 'au', name: 'Australia', region: 'Oceania' },
  { code: 'jp', name: 'Japan', region: 'Asia' },
  { code: 'in', name: 'India', region: 'Asia' },
  { code: 'sg', name: 'Singapore', region: 'Asia' },
  { code: 'ch', name: 'Switzerland', region: 'Europe' },
  { code: 'br', name: 'Brazil', region: 'Americas' },
  { code: 'kr', name: 'South Korea', region: 'Asia' },
  { code: 'nl', name: 'Netherlands', region: 'Europe' },
  { code: 'es', name: 'Spain', region: 'Europe' },
  { code: 'it', name: 'Italy', region: 'Europe' },
  { code: 'se', name: 'Sweden', region: 'Europe' },
  { code: 'ae', name: 'United Arab Emirates', region: 'Middle East' },
  { code: 'ng', name: 'Nigeria', region: 'Africa' },
  { code: 'ke', name: 'Kenya', region: 'Africa' },
] as const;

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code);
export const BREAKING_FLASH_MINUTES = 15;
export const BREAKING_DEVELOPING_MINUTES = 30;
export const LIVE_SYNC_INTERVAL_MS = 30_000;
export const COUNTRY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ITEMS_PER_SOURCE_SYNC = 30;
export const SYNC_CONCURRENCY = 8;

export const API_SCOPES = ['news:read', 'sources:read', 'ai:recommend'] as const;
export const SOURCE_TYPES = ['rss', 'json', 'provider'] as const;
export const SOURCE_TIERS = ['tier1', 'tier2', 'tier3'] as const;
export const WEBHOOK_EVENTS = ['news.batch', 'source.degraded', 'webhook.test'] as const;

