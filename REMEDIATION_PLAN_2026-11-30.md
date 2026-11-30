# Elexousia Weather — Remediation Plan

**Date:** 2026-11-30
**Source:** `SECURITY_AUDIT_2026-11-30.md`
**Constraints honored:**
- No GitHub push unless explicitly instructed.
- Auth rate limiting is **not** modified — same endpoints, same limits, same behavior. The F-01 fix only makes the *IP value* trustworthy; it does not add/remove/retune any rate limit.

Each item shows **Current behavior → New behavior**.

---

## Phase 1 — Immediate (security-critical)

### 1.1 F-01 — Fix client-IP spoofing (`backend/app/middleware/rate_limit.py`)

**Current:** `get_client_ip()` trusts `CF-Connecting-IP`, `X-Real-IP`, and the *first* `X-Forwarded-For` entry from **any** client. An attacker sends `X-Forwarded-For: 1.2.3.4` (rotating) → fresh rate-limit bucket every request → unlimited `/api/chat` (paid LLM calls), unlimited weather calls, spoofed geolocation on `/api/weather/auto`, poisoned IP logs.

**New:**
- Only honor proxy headers when the direct peer (`request.client.host`) is a **trusted proxy** (Render/Cloudflare IP ranges, configurable via `TRUSTED_PROXY_IPS` env).
- When trusted, take the **right-most untrusted** XFF entry (the one appended by our own proxy), never the first.
- When not trusted, use `request.client.host` and ignore all forwarding headers.
- Rate limits, endpoints, and auth coverage: **unchanged**.

**Files:** `backend/app/middleware/rate_limit.py`, `backend/app/core/config.py` (new `TRUSTED_PROXY_IPS`), `backend/.env.example`, `render.yaml`.
**Tests:** unit test — spoofed XFF from untrusted peer does not change rate-limit key; trusted-proxy chain resolves correct client IP.

### 1.2 F-02 — Fix session-cookie config drift (`render.yaml`, `.env.example`, `auth.py`)

**Current:** `render.yaml` sets dead `COOKIE_SECURE`/`COOKIE_SAMESITE` vars and omits `FRONTEND_URL`. `auth.py` reads `SESSION_COOKIE_*`/`FRONTEND_URL` → falls back to `http://localhost:3000` → cookie set `Secure=False, SameSite=Lax` in production → cross-site auth from Vercel silently broken (or insecure if misconfigured later).

**New:**
- Add `FRONTEND_URL=https://elexousia-weatherforecast-lovat.vercel.app` to `render.yaml`.
- Remove dead `COOKIE_*` vars from `render.yaml` and `.env.example`; document the real `SESSION_COOKIE_SECURE`/`SESSION_COOKIE_SAMESITE`/`FRONTEND_URL` contract.
- Startup assertion: production + `SameSite=None` without `Secure` → fail fast.

**Result:** cookie becomes `SameSite=None; Secure` for the HTTPS frontend → login/session works cross-site, correctly.
**Files:** `render.yaml`, `backend/.env.example`, `backend/app/api/routes/auth.py` (assertion), `backend/app/main.py` (optional startup check).
**Tests:** unit test `_session_cookie_flags()` for http/https frontend URLs.

### 1.3 F-06 — Remove/gate `/debug/headers`

**Current:** `GET /debug/headers` → `200` publicly, discloses CORS origins + request headers (confirmed live).

**New:** endpoint returns `404` unless `DEBUG=true` (or an admin token is present). Production (`DEBUG=false`) → gone.
**Files:** wherever the route is defined (main.py or a debug router).
**Tests:** assert 404 when `DEBUG=false`.

---

## Phase 2 — Short term (correctness + credential hygiene)

### 2.1 F-03 — Move guest `session_id` out of URL query strings

**Current:** `GET /api/chat/conversations?session_id=<uuid>` — the guest's only credential sits in the URL → captured by access logs, proxies, browser history, Referer headers.

**New:**
- Backend accepts `X-Session-Id` header (fallback to query param during a transition window so old clients don't break).
- Frontend `chat-history.ts` / `useConversations.ts` send the header instead of the query param.
- After transition, remove the query-param fallback.

**Result:** credential no longer appears in URLs/logs; guest history read/delete unchanged for legitimate users.
**Files:** `backend/app/api/routes/chat_history.py` (+ any other guest-scoped routes), `frontend/src/lib/chat-history.ts`, `frontend/src/hooks/useConversations.ts`.
**Tests:** header auth works; query param still accepted during transition; ownership checks unchanged.

### 2.2 F-04 — Fix weather-cache cross-city leak

**Current:** `weather_repository.get_cache()` with `city_id=None` returns **any** city's cached weather (no lat/lon filter) → geocoded lookups can display another city's weather as "Verified data".

**New:** when `city_id` is absent, require lat/lon proximity match (`ABS(lat-%s)<0.01 AND ABS(lon-%s)<0.01`) or skip cache entirely.

**Result:** cache hits only for the same city/coords; wrong-city weather impossible.
**Files:** `backend/app/infrastructure/repositories/weather_repository.py`.
**Tests:** unit test — cache miss for different coords with `city_id=None`.

### 2.3 F-08 — Validate `/api/weather/wear` POST body

**Current:** `request: dict` unvalidated → `cur["temp_c"]` can `KeyError` → 500; arbitrary `occasion`/`date` strings.

**New:** Pydantic model — `city: str` (required), `date: Optional[str]`, `occasion: Literal["general","work","formal","outdoor","casual"]`; use `.get()` for weather fields.

**Result:** invalid input → `422` instead of `500`; same valid behavior.
**Files:** `backend/app/api/routes/weather.py`.
**Tests:** 422 on missing city / bad occasion; 200 on valid.

### 2.4 F-09 — Remove dead code & unused deps

**Current:** `auth.ts` has `getDebugToken()` (calls removed endpoint) and `isAuthenticated()` (checks HttpOnly cookie via `document.cookie` → always false). `requirements/base.txt` includes unused `python-jose`, `passlib`, `slowapi`, `aiocache`, `asyncpg`, `alembic`, `prometheus-fastapi-instrumentator`.

**New:** delete dead frontend functions; verify each Python dep is truly unused (grep) then remove.

**Result:** smaller attack surface, no behavior change.
**Files:** `frontend/src/lib/auth.ts`, `backend/requirements/base.txt`, `backend/requirements/prod.txt`.
**Tests:** existing test suite must stay green.

### 2.5 F-11 — Fix `country_name`/`country_code` data bug

**Current:** `add_saved_location` inserts `country_code` into both `country_name` and `country_code`.

**New:** pass a real `country_name` (from the resolved location / WeatherAPI `country` field) into the repository.

**Result:** correct country display/search; no schema change.
**Files:** `backend/app/infrastructure/repositories/location_repository.py`, `backend/app/api/routes/saved_locations.py`.
**Tests:** saved location returns distinct `country_name`.

---

## Phase 3 — Medium term (privacy + hardening)

### 3.1 F-05 — GDPR/privacy

- **Account deletion:** `DELETE /api/auth/account` → cascade-delete user, sessions, conversations, messages, saved locations, search history, notifications. Requires re-auth or recent-login check.
- **Privacy notice + consent:** frontend banner before IP-based geolocation; link to privacy policy page listing data collected (email, name, avatar, conversations, precise location, IP-derived location, session IP/UA).
- **Retention job:** scheduled purge for old conversations/search history (e.g. 90 days) — only expired sessions are cleaned today.
- **Data inventory doc** in repo.

**Result:** Art. 17 erasure path exists; IP sharing disclosed; retention bounded.
**Files:** `backend/app/api/routes/auth.py`, new `backend/app/infrastructure/repositories/*` delete cascades, `frontend/` privacy page + consent component, migration for any needed indexes.

### 3.2 F-07 — Container & edge hardening

- `backend/Dockerfile`: add non-root `USER appuser`.
- `docker-compose.prod.yml` + `nginx/nginx.conf`: either fix (`proxy_pass http://backend:8000;` without trailing-slash strip, add `frontend/Dockerfile`, TLS, security headers) or **delete** if Render+Vercel is the only real deployment — recommend delete to avoid a broken, misleading path.
- Add security headers at the edge (Render/Vercel config or nginx): `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`.

**Result:** no root container; no broken prod path; headers present.

### 3.3 F-12 — OAuth state cookie hardening

**Current:** `SessionMiddleware` for `elexousia_oauth_state` uses Starlette defaults (`SameSite=Lax`, not HTTPS-only).

**New:** set `https_only=True` when `ENVIRONMENT=production`.

**Result:** state cookie never sent over HTTP in prod.
**Files:** `backend/app/main.py`.

### 3.4 F-10 — Rate-limiter scale note

No code change now (single Render instance). Document that limits are per-instance; move to Redis only if scaling to multiple replicas. **Auth rate limiting untouched.**

### 3.5 F-13/F-14 — Optional

- Restrict `/api/health/agent` in production (or leave — low risk).
- Document Bearer-token auth as API-client-only, or deprecate for browser flows.

---

## Phase 4 — Regression tests (with each phase)

- IP spoofing: spoofed XFF from untrusted peer → same rate-limit bucket as real IP.
- Cookie flags: https frontend → `SameSite=None; Secure`; http → `Lax`.
- `/debug/headers` → 404 when `DEBUG=false`.
- Guest history via header → 200; via query (transition) → 200; wrong session → 403/empty.
- Cache: `city_id=None` + different coords → miss.
- `/wear` POST: missing city → 422; bad occasion → 422.
- Account deletion: deletes all user rows; subsequent `/api/auth/me` → 401.

---

## Execution order

1. Phase 1 (1.1 → 1.2 → 1.3) — security-critical, small diffs.
2. Phase 2 (2.1 → 2.2 → 2.3 → 2.4 → 2.5) — correctness + credential hygiene.
3. Phase 3 (3.1 → 3.2 → 3.3) — privacy + hardening (largest scope; 3.1 may be split).
4. Run full test suite + `ruff`/`black` after each phase.

**Nothing is pushed to GitHub.** All changes stay local until you instruct otherwise.
