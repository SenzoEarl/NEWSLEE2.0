# NEWSLEE 2.0 Security Model

## Threat Surface & Mitigations

| Surface | Threat | Safeguard |
| --- | --- | --- |
| Outbound HTTP (`SafeFetcher`) | SSRF to cloud metadata, loopback, or RFC1918 networks via direct URL or redirects | HTTPS-only (localhost HTTP allowed only in dev), DNS resolution, IPv4/IPv6 CIDR blocklist (`169.254.169.254`, `127.0.0.0/8`, `10/8`, `172.16/12`, `192.168/16`, `::1`, `fc00::/7`, `fe80::/10`), redirect re-validation (max 3), 5 MB body cap, 10s timeout. |
| RSS/Atom XML ingestion | XXE, billion laughs, DTD entity expansion | `fast-xml-parser` configured with `processEntities: false`, `ignoreDeclaration: true`, `ignorePiTags: true`, and explicit pre-parse rejection of `<!DOCTYPE` and `<!ENTITY`. |
| JSON feed ingestion | Prototype pollution, deep recursion DoS | Explicit rejection of `__proto__`, `constructor`, `prototype` keys; depth cap (12) and size cap (5 MB). |
| Feed HTML rendering | Stored/reflected XSS | Server-side `isomorphic-dompurify` strips `<script>`, `<iframe>`, `<style>`, `<object>`, `<embed>`, event handlers, and unsafe URI schemes before caching. React escapes all output. |
| Admin authentication | Brute force, credential stuffing, default password reuse | Per-IP and per-email login rate limiting with exponential backoff and lockout. `scrypt` password hashing with random salt and `timingSafeEqual`. Generic error messages. Production refuses weak bootstrap passwords. |
| Admin sessions & CSRF | Session theft, fixation, cross-site mutations | HMAC-SHA256 signed tokens stored hashed in the config store. `HttpOnly`, `SameSite`, and `Secure` (HTTPS) cookies. Rotation on password change and MFA change. Revocation on logout. `Origin`/`Referer` verification plus double-submit CSRF token on admin mutations. |
| Inter-app API keys | Key leak, privilege escalation | 32 random bytes, displayed once at creation, stored as SHA-256 hash with per-key salt. Lookup by 8-char prefix. Per-route scopes (`news:read`, `sources:read`, `ai:recommend`), expiration, and revocation enforced. |
| Provider keys | Database dump exposure | Write-only AES-256-GCM encryption via `APP_ENCRYPTION_KEY`. Reads return only a masked prefix/suffix hint. |
| Outbound & inbound webhooks | Forgery, replay attacks | HMAC-SHA256 over `${timestamp}.${rawBody}`. Headers: `X-Newslee-Signature`, `X-Newslee-Timestamp`, `X-Newslee-Event`, `X-Newslee-Delivery`. Rejects unsigned requests and timestamps outside a 5-minute window. |
| AI recommendations | Prompt injection, URL hallucination | Untrusted article content wrapped in explicit delimiters, control characters stripped, token length capped, no tool execution, strict Zod validation dropping any returned ID not in the input set. |
| Observability & privacy | Secret or news leakage in logs/DB | Structured JSON logger redacts `authorization`, `cookie`, `set-cookie`, `password`, `secret`, `token`, and article payload fields. Audit logs store IDs and metadata only. |

## Security Headers

Configured globally in `next.config.ts`:
- `Content-Security-Policy`
- `Strict-Transport-Security`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy`

## Automated Verification

Every invariant above is exercised by unit tests in `lib/security.test.ts` and `lib/services.test.ts`.
