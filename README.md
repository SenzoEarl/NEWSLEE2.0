# NEWSLEE 2.0

Real-time news aggregation and distribution platform with zero persistent news storage. Articles are pulled from RSS/Atom, JSON, and provider sources through a hardened fetcher, sanitized server-side with DOMPurify, cached ephemerally (30 minutes fresh, 30 minutes stale-while-revalidate, 60-minute TTL), and distributed via a broadsheet web UI, `/api/v1`, SSE, and HMAC-signed webhooks.

## Key Surfaces

- `/` — Editorial broadsheet feed with 3-tier salience hierarchy and progressive-disclosure filters.
- `/article/[id]` — Full sanitized article view with `NewsArticle` JSON-LD and related stories.
- `/search` — Live search across the active cache window with AI-free deterministic recommendations.
- `/sources` — Public source registry with trust tiers and health metadata.
- `/about` — Platform architecture, privacy guarantees, and API quick-start.
- `/admin/login` — First-run admin claim / login with TOTP MFA support.
- `/admin` — Operations console for sources, write-only provider keys, scoped API keys, webhooks, audit history, and settings.

## Local Development

1. Copy `.env.example` to `.env.local` and configure secrets as needed.
2. Run `npm run dev` to start the server on port 3000.
3. Run unit and security tests with `npx --yes tsx --test lib/security.test.ts lib/services.test.ts`.
4. Verify types and production build with `npx tsc --noEmit && npm run build`.

## Documentation

- [Architecture & Invariants](docs/ARCHITECTURE.md)
- [Security Model](docs/SECURITY.md)
- [Migration from v1](docs/MIGRATION.md)
- [API Reference](docs/API.md)
- [Webhook Verification](docs/WEBHOOKS.md)

## Runtime Note

When external Neon Postgres, Upstash Redis, or Upstash QStash credentials are not configured, the server runs on an in-memory configuration store and ephemeral TTL cache that honors every invariant (zero news in config tables, 30m/30m cache window, deterministic SHA-256 article IDs, circuit breakers, rate limits, and audit trail).
