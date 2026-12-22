# NEWSLEE 2.0 API Reference

All routes return one canonical JSON envelope:
- Success: `{ "data": ... }`
- Error: `{ "error": { "code": "...", "message": "...", "correlationId": "<uuid>" } }`

Every response includes the `X-Correlation-Id` header.

## Public API (`/api/v1`)

| Method | Path | Scope / Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | Public | Liveness and cache window status |
| GET | `/api/v1/openapi.json` | Public | OpenAPI 3.1 contract generated from Zod schemas |
| GET | `/api/v1/sources` | Public or `sources:read` | Public source registry fields |
| GET | `/api/v1/topics` | Public | Canonical topic taxonomy |
| GET | `/api/v1/news` | `news:read` (or public web read in same-origin UI) | Cursor-paginated feed (`q`, `source`, `category`, `tier`, `language`, `since`, `cursor`, `limit <= 50`), ETag |
| GET | `/api/v1/news/:id` | `news:read` (or public web read) | Single cached article detail |
| GET | `/api/v1/news/stream` | `news:read` (or public web read) | SSE stream emitting `news.batch` events with `Last-Event-ID` replay and 15s heartbeat |
| POST | `/api/v1/recommendations` | `ai:recommend` or `news:read` | Scoped ranking/explanation over supplied `articleIds` with deterministic fallback |

## Admin API (`/api/admin`)

Protected by HMAC-signed `HttpOnly` session cookie (or `Authorization: Bearer`), RBAC, and `Origin` + double-submit CSRF token on mutations.
- `POST /api/admin/auth/login`
- `POST /api/admin/auth/mfa/verify`
- `POST /api/admin/auth/logout`
- `POST /api/admin/auth/change-password`
- `GET/POST /api/admin/auth/mfa` (setup, enable, disable)
- `GET /api/admin/auth/me`
- `GET/POST/PATCH/DELETE /api/admin/sources`
- `GET/POST/DELETE /api/admin/provider-keys`
- `GET/POST/PATCH/DELETE /api/admin/clients`
- `GET/POST/PATCH/DELETE /api/admin/webhooks`
- `GET /api/admin/audit`
- `GET/PATCH /api/admin/settings`

## Internal API (`/api/internal`)

- `POST /api/internal/bootstrap` — One-time admin initialization (protected by `BOOTSTRAP_SECRET`, or first-run claim form when env secret is unset). Self-disables once an admin exists.
- `POST /api/internal/ingest/run` — Trigger source ingestion (protected by `INGEST_SECRET`, QStash signature header, or authenticated admin session).
