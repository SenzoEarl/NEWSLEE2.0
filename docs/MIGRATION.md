# Migration from v1 (Django) to NEWSLEE 2.0

## Repository Delta & Findings

The v1 repository (`https://github.com/SenzoEarl/NEWSLEE`, branch `master`) was a Django 4.1.5 scaffold with:
- Empty `article/models.py` (no production data model or user records to migrate).
- Committed `db.sqlite3`.
- Committed `SECRET_KEY` and `DEBUG = True` in `NEWSLEE/settings.py`.
- Azure App Service deployment workflow targeting the empty scaffold.

## Critical Security Action: Rotate Compromised Keys

Treat the committed Django `SECRET_KEY` as **permanently compromised**:
1. Do not reuse the v1 `SECRET_KEY` or any value derived from it in NEWSLEE 2.0 or any other system.
2. Delete `db.sqlite3` and the v1 `SECRET_KEY` from the active branch (and scrub history if any real credentials were ever added).
3. Generate fresh independent 32-byte secrets for v2:
   - `SESSION_SECRET`
   - `APP_ENCRYPTION_KEY`
   - `INGEST_SECRET`
   - `BOOTSTRAP_SECRET`
4. Archive the legacy scaffold under tag `v1-django-archive` and `legacy/django/` in the upstream Git repository before pushing v2.

## Planned v1 Features Mapped to v2

| v1 README Intent | NEWSLEE 2.0 Implementation |
| --- | --- |
| Article CRUD with categories/tags | Replaced by live ephemeral aggregation facade from credible RSS/JSON/provider sources into one canonical `Article` schema (zero persistent article storage). |
| Author/editor auth | Replaced by hardened single-role/RBAC Admin Console auth with first-run bootstrap, forced password change, TOTP MFA (`otplib` v13), CSRF, and audit logging. |
| Docker + CI/CD | Replaced by Vercel/Next.js App Router deployment, strict TypeScript checking, unit/security test suite, and lockfile dependency audits. |

## Environment Note

This build workspace was initialized as a greenfield Next.js App Router project without the upstream Git history attached; no legacy `db.sqlite3` or Django `SECRET_KEY` exists in this workspace.
