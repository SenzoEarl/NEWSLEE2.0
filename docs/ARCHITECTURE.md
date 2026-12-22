# NEWSLEE 2.0 Architecture

NEWSLEE 2.0 is a real-time news aggregation and distribution facade built on Next.js App Router, React 19, Tailwind CSS 4, strict TypeScript, and Zod 4. It pulls articles from credible RSS/Atom, JSON, and provider sources, normalizes them into one canonical `Article` schema, caches them strictly ephemerally (30-minute fresh window plus 30-minute stale-while-revalidate, 60-minute total TTL), and distributes them via a responsive editorial web interface, versioned `/api/v1` pull API, Server-Sent Events (`/api/v1/news/stream`), and HMAC-signed webhooks.

## Non-Negotiable Invariants

1. **No news storage.** News article titles, bodies, summaries, URLs, and raw feed payloads are never written to Postgres, disk, logs, audit rows, or webhook delivery logs. Only configuration state persists.
2. **Single outbound fetch path.** `SafeFetcher` (`lib/safe-fetch.ts`) is the only module permitted to fetch external URLs. It enforces HTTPS (HTTP allowed only for localhost in dev), DNS resolution + private/loopback/link-local/metadata IP blocking, redirect re-validation (max 3), 5 MB response cap, 10s timeout, and conditional `ETag`/`If-Modified-Since`.
3. **Hardened ingestion.** `fast-xml-parser` disables entity processing, declarations, and PI tags, and rejects `DOCTYPE`. JSON ingestion rejects prototype-pollution keys and caps depth/size. All HTML is sanitized via `isomorphic-dompurify` before caching.
4. **Deterministic identity.** Article IDs are `sha256(canonicalUrl + "|" + sourceId)`. URLs strip tracking parameters (`utm_*`, `fbclid`, `gclid`).
5. **Thin route handlers.** Every API handler follows: `correlationId` -> Zod validation -> auth/scope -> rate limit -> service call -> `{ data }` or `{ error: { code, message, correlationId } }`.
6. **Progressive disclosure everywhere.** Every public card, filter bar, source row, and destructive admin action exposes three layers: essential, detail, full.

## Module Layout

- `lib/schemas.ts` — Shared Zod 4 schemas and inferred TypeScript types across all API boundaries.
- `lib/constants.ts` — Named cache windows, rate limits, security limits, taxonomy, and header names.
- `lib/errors.ts` — `ApiError` hierarchy and single `toApiResponse` HTTP mapper.
- `lib/logger.ts` — Structured JSON logger with automatic redaction (`Authorization`, `Cookie`, `Set-Cookie`, secret-like keys) and `correlationId`.
- `lib/config.ts` — Typed environment configuration parsed with Zod, including production bootstrap password refusal guards.
- `lib/crypto.ts` — AES-256-GCM provider key encryption, SHA-256 salted API key hashing, HMAC-SHA256 signing/verification, scrypt password hashing with constant-time comparison, and TOTP helpers (`otplib` v13).
- `lib/ssrf.ts` & `lib/safe-fetch.ts` — DNS/IPv4/IPv6 CIDR validation and hardened HTTP fetcher.
- `lib/xml.ts`, `lib/sanitize.ts`, `lib/normalize.ts`, `lib/dedupe.ts` — Hardened parsing, DOMPurify sanitization, URL normalization, and deterministic ID generation.
- `lib/adapters/{types,rss,json,provider}.ts` — `SourceAdapter` registry.
- `lib/store.ts` — Configuration store (9 tables: `admin_users`, `sessions`, `sources`, `provider_keys`, `client_api_keys`, `settings`, `webhook_endpoints`, `webhook_deliveries`, `audit_events`) and ephemeral Redis-compatible news cache (`news:article:*`, `news:index`, `news:source:*`, `feed:seq`, `ratelimit:*`, `rec:*`).
- `lib/auth.ts`, `lib/session.ts`, `lib/csrf.ts`, `lib/rate-limit.ts`, `lib/audit.ts` — Admin session lifecycle, login rate limiting/lockout, CSRF verification, API key scope enforcement, and secret-free audit trail.
- `lib/ingestion.ts`, `lib/news.ts`, `lib/realtime.ts`, `lib/webhooks.ts`, `lib/ai.ts`, `lib/openapi.ts` — Domain services.

## Decision Log

- **Workspace topology.** Runs directly as a root Next.js App Router project so it executes natively inside the managed runtime container; `lib/schemas.ts` serves as the shared boundary contract module equivalent to `packages/shared/src/index.ts`.
- **Password hashing.** Uses Node 22 built-in `crypto.scrypt` with 16-byte random salt and `timingSafeEqual` so standalone builds carry zero native C++ addon risk; `@node-rs/argon2` is documented as the drop-in upgrade target on Vercel Node runtimes.
- **Persistent backing services.** Because live Neon Postgres, Upstash Redis, and QStash credentials are not injected in the preview runtime, `lib/store.ts` provides a faithful in-memory adapter honoring the exact 9-table config schema, 30m/30m TTL cache semantics, circuit breaker, monotonic `feed:seq`, and rate-limit windows. Environment hooks (`DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `QSTASH_CURRENT_SIGNING_KEY`) are validated and ready for external deployment.
- **Next.js runtime.** Keeps the workspace's Next.js 15.4.9 dependency while awaiting `params`, `searchParams`, `cookies()`, and `headers()` everywhere for direct Next 16 compatibility.
- **AI recommendations.** Scoped strictly to article IDs supplied by the caller or currently in the cache window. Drops any unknown ID returned by a model. Uses deterministic ranking (recency, source tier, topic match) whenever `AI_MODEL` or `GEMINI_API_KEY` is unset, fails, or hits budget.
- **Admin bootstrap.** Never embeds a default password in source code. Reads `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` from environment variables; in production, refuses weak or known-default bootstrap passwords. When env bootstrap vars are unset and zero admin users exist, `/admin/login` offers a one-time first-run claim form that locks itself immediately once an admin is created.

## Delivery Plan

1. **Phase 0 (Docs & Plan):** Complete architecture, security, migration, API, and webhook specifications.
2. **Phase 1 (Foundation):** Schemas, constants, config guard, logger, errors, and `/api/v1/health`.
3. **Phase 2 (Data & Auth):** 9-table config store, ephemeral news cache, bootstrap, login, sessions, MFA (`otplib` v13), CSRF, lockout, and audit.
4. **Phase 3 (Ingestion):** `SafeFetcher`, SSRF guard, XML/JSON hardening, DOMPurify sanitization, normalization, dedupe, adapters, circuit breaker, and stale-while-revalidate serving.
5. **Phase 4 (Public API):** `/news`, `/news/:id`, `/sources`, `/topics`, `/openapi.json`, API key scopes, rate limits, cursor pagination, and ETags.
6. **Phase 5 (Real-Time):** SSE stream with `Last-Event-ID` replay, signed webhooks, delivery log (hash-only), and inbound signature verifier.
7. **Phase 6 (UI):** Editorial broadsheet public pages and minimalist admin console with 3-level progressive disclosure, accessibility, and SEO (`sitemap.ts`, `robots.ts`, `NewsArticle` JSON-LD).
8. **Phase 7 (AI & Verification):** Scoped recommendation endpoint with deterministic fallback, comprehensive unit/security test suite, typecheck, build, and browser verification.
