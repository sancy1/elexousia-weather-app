# Elexousia Weather — Security, Privacy & Reliability Audit

**Date:** 2026-11-30
**Scope:** Full repository (`backend/`, `frontend/`, `nginx/`, `docker-compose*.yml`, `render.yaml`, `.github/workflows/`), git history, and authorized read-only localhost probing of `http://localhost:8000`.
**Method:** Repository-first static analysis + configuration review + read-only live probing. No destructive or state-mutating testing was performed.
**Context:** GDPR / privacy compliance considered throughout.

---

## 1. Executive Summary

The application has a **solid security foundation**: parameterized SQL throughout, hashed session tokens with enforced expiry, timing-safe OAuth state comparison, fail-fast `SECRET_KEY` validation in production, explicit-origin CORS with credentials (verified rejecting unknown origins), HttpOnly session cookies, and ownership checks on all user-data endpoints.

The most significant issue is **client-IP spoofing**: the rate limiter and IP-based geolocation trust client-controllable headers (`CF-Connecting-IP`, `X-Real-IP`, first `X-Forwarded-For` entry) unconditionally. This defeats the application's primary abuse control and enables paid-LLM cost abuse, plus location spoofing.

Secondary issues are configuration drift (session-cookie flags), a publicly exposed debug endpoint, guest-session credentials transported in URL query strings, a weather-cache integrity bug, and several GDPR/privacy gaps (no account-deletion endpoint, IPs shared with third-party geolocation services without consent mechanism).

| Severity | Count |
|---|---|
| High | 1 |
| Medium | 4 |
| Low | 8 |
| Informational | 5 |

---

## 2. Findings

### F-01 — HIGH: Rate-limit and geolocation bypass via spoofable client-IP headers

**Evidence:** `backend/app/middleware/rate_limit.py:18-37`

```python
def get_client_ip(request: Request) -> str:
    cf_ip = request.headers.get("cf-connecting-ip")
    if cf_ip:
        return cf_ip.strip()
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
```

All three headers are **client-controllable**. Render's proxy appends the real client IP to `X-Forwarded-For` but preserves attacker-supplied entries, and `CF-Connecting-IP`/`X-Real-IP` are passed through when the app is not actually behind Cloudflare/a sanitizing proxy. The code takes the *first* XFF entry, which is the attacker-controlled one.

**Impact:**
- **Rate-limit bypass** — the rate-limit key is derived from this IP (`rate_limit.py`). Rotating `X-Forwarded-For` yields a fresh bucket per request, defeating `RATE_LIMIT_CHAT=30/min`, `RATE_LIMIT_AUTH=10/min`, `RATE_LIMIT_WEATHER=100/min`, `RATE_LIMIT_DEFAULT=200/min`. `/api/chat` invokes paid LLM providers (Groq/Gemini) → **direct financial cost abuse** and LLM-quota DoS.
- **Geolocation spoofing** — `/api/weather/auto` resolves location from the client IP; spoofed headers return arbitrary locations' weather.
- **Audit-log poisoning** — session `ip_address` and any IP-based logging record attacker-chosen values.

**Remediation:**
- Only trust proxy headers when the direct peer (`request.client.host`) is a known trusted proxy (Render/Cloudflare IP ranges), and take the **right-most untrusted** XFF entry (or the value set by the trusted proxy), never the first.
- Prefer `request.client.host` when no trusted proxy is configured.
- Add a regression test: request with `X-Forwarded-For: 1.1.1.1` from an untrusted peer must not change the rate-limit key.

---

### F-02 — MEDIUM: Session-cookie security flags are dead/misconfigured config

**Evidence:**
- `backend/app/api/routes/auth.py` — `_session_cookie_flags()` reads `SESSION_COOKIE_SECURE` / `SESSION_COOKIE_SAMESITE` and derives flags from `FRONTEND_URL`.
- `render.yaml:69-78` — sets `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, but **`FRONTEND_URL` is absent** and `SESSION_COOKIE_*` vars are never set.
- `backend/.env.example:87-90` — documents `COOKIE_NAME/COOKIE_SECURE/COOKIE_HTTPONLY/COOKIE_SAMESITE`, none of which are read by the auth code.

**Impact:** With `FRONTEND_URL` unset, the code defaults to `http://localhost:3000` → cookie is set with `Secure=False`, `SameSite=Lax`. Against the production Vercel frontend (cross-site), a `Lax` cookie is **not sent** on cross-site `fetch`/XHR → authenticated features silently break; if `FRONTEND_URL` is later set to an `https://` origin the code switches to `SameSite=None; Secure` (correct), but the `COOKIE_*` env vars remain dead config that operators may believe are in effect. A future operator setting `SESSION_COOKIE_SAMESITE=none` without `Secure` would create a CSRF-exposed cookie.

**Remediation:**
- Set `FRONTEND_URL=https://elexousia-weatherforecast-lovat.vercel.app` in `render.yaml`.
- Remove or wire up the dead `COOKIE_*` variables; document the actual `SESSION_COOKIE_*`/`FRONTEND_URL` contract.
- Add a startup assertion: if `ENVIRONMENT=production` and the resolved cookie flags yield `SameSite=None` without `Secure`, fail fast.

---

### F-03 — MEDIUM: Guest session credential transported in URL query string

**Evidence:**
- `frontend/src/lib/chat-history.ts` / `frontend/src/hooks/useConversations.ts` — `GET /api/chat/conversations?session_id=<uuid>`.
- `backend/app/api/routes/chat_history.py` — guest ownership is solely `session_id` (UUIDv4, ~122 bits entropy — unguessable, good).

**Impact:** The `session_id` is the **only** credential authorizing read/write/delete of a guest's conversations. Placing it in the query string exposes it to: server access logs, reverse-proxy logs, browser history, and any `Referer` leakage. Anyone obtaining it can read and delete that guest's chat history. Authenticated users are unaffected (ownership by `user_id`).

**Remediation:**
- Move `session_id` to a request header (e.g. `X-Session-Id`) or POST body for guest-scoped endpoints.
- Ensure access-log middleware does not record query strings for these routes.
- Consider binding guest sessions to a second factor (e.g. hashed fingerprint) if history sensitivity grows.

---

### F-04 — MEDIUM: Weather-cache integrity bug — cross-city data served as cache

**Evidence:** `backend/app/infrastructure/repositories/weather_repository.py` — `get_cache()` fallback path: when `city_id` is `None` (locations resolved via `api_geocode` have no `city_id`), the fallback query returns a cached row **without filtering by latitude/longitude**, i.e. any city's cached weather.

**Impact:** For coordinate/geocoded lookups, the agent/tools can serve another city's weather data as a "cache hit" — wrong weather presented as verified data. Reliability/integrity defect with user-trust implications (the UI labels responses "Verified data").

**Remediation:** In the `city_id IS NULL` fallback, require a lat/lon proximity match (e.g. `ABS(latitude - %s) < 0.01 AND ABS(longitude - %s) < 0.01`) or skip the cache entirely when `city_id` is absent.

---

### F-05 — MEDIUM: GDPR/privacy gaps

- **No account-deletion endpoint** — `auth.py` exposes profile/preferences/logout only. GDPR Art. 17 (right to erasure) has no self-service path; deletion requires manual DB intervention.
- **IP addresses shared with third parties without consent mechanism** — `/api/weather/auto` and geocoding send the user's IP to `ip-api.com`, `ipapi.co`, `ipwho.is`, WeatherAPI, and Nominatim. IP is personal data under GDPR; there is no consent banner or privacy notice in the frontend.
- **Session records store `ip_address` + `user_agent`** (`user_repository.py:138`) — personal data retained for session lifetime; acceptable but should be disclosed.
- **No data-retention policy** — conversations, messages, saved locations (precise lat/lon = sensitive), and search history are retained indefinitely; no purge job exists for user data (only expired sessions are cleaned).
- **Precise geolocation stored** — `weather_saved_locations.latitude/longitude` plus browser geolocation (`useLocationResolution.ts`) constitute precise location data; ensure it's only stored with user action (it is — saved locations are explicit) and disclosed.

**Remediation:** Add `DELETE /api/auth/account` (cascade-delete user data), a privacy policy + consent notice before IP-based geolocation, a retention/purge job, and document the data inventory.

---

### F-06 — LOW: `/debug/headers` endpoint publicly exposed

**Evidence:** `GET http://localhost:8000/debug/headers` → `200` returning CORS origins and request headers. Confirmed live.

**Impact:** Information disclosure (CORS configuration, header reflection). Low risk but unnecessary attack surface; also reveals the exact allowed origins to attackers.

**Remediation:** Remove the endpoint or gate it behind `DEBUG=true` / an admin check.

---

### F-07 — LOW: Container runs as root; prod compose broken

- `backend/Dockerfile` has no `USER` directive → uvicorn runs as root inside the container.
- `docker-compose.prod.yml` references `frontend/Dockerfile`, which **does not exist** → the prod compose stack cannot build. `nginx/nginx.conf` also strips the `/api/` prefix (`proxy_pass http://backend:8000/`), which would 404 all API calls, and configures no TLS or security headers.

**Remediation:** Add a non-root `USER`, fix or delete the prod compose/nginx path (Render + Vercel are the real deployment), and add security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) at the edge.

---

### F-08 — LOW: Unvalidated POST body on `/api/weather/wear`

**Evidence:** `weather.py:721-788` — `request: dict` with no Pydantic model. `city`/`date`/`occasion` are used loosely; `cur["temp_c"]` can `KeyError` → 500.

**Remediation:** Define a Pydantic request model (`city: str`, `date: Optional[str]`, `occasion: Literal[...]`) and use `.get()` for weather fields.

---

### F-09 — LOW: Unused/dead code and dependencies

- `frontend/src/lib/auth.ts:56-58` — `getDebugToken()` calls `/api/auth/debug/token`, which **does not exist** in the backend (removed in commit `cc58d31`). Dead code; if the endpoint is ever re-added it would leak session tokens.
- `frontend/src/lib/auth.ts:65-69` — `isAuthenticated()` checks `document.cookie` for an **HttpOnly** cookie → always `false`. Dead/misleading.
- `backend/requirements/base.txt` — `python-jose`, `passlib`, `slowapi`, `aiocache`, `asyncpg`, `alembic`, `prometheus-fastapi-instrumentator` appear unused (sessions are DB tokens, not JWT; rate limiting is custom). Unused deps = unnecessary attack surface and supply-chain exposure.

**Remediation:** Delete dead frontend functions; audit and remove unused Python deps.

---

### F-10 — LOW: In-memory rate limiter doesn't scale

`rate_limit.py` uses an in-memory sliding window. Fine for Render's single instance, but limits multiply with replicas/workers and reset on restart. Document or move to a shared store (Redis) if scaling.

---

### F-11 — LOW: `add_saved_location` stores `country_code` into `country_name`

`location_repository.py:52-58` — INSERT passes `country_code` for both `country_name` and `country_code`. Data-integrity bug (not security), affects display/search correctness.

---

### F-12 — LOW: Session cookie `SameSite`/`Secure` for OAuth state cookie

`main.py:768-772` — `SessionMiddleware` for `elexousia_oauth_state` doesn't set `https_only`/`same_site` explicitly (Starlette defaults: `lax`, not HTTPS-only). Acceptable for the OAuth GET callback, but set `https_only=True` in production for hygiene.

---

### F-13 — INFO: Health endpoints disclose service internals

`/api/health`, `/api/health/db`, `/api/health/agent` are public and reveal DB connectivity, Ollama model status, and uptime. Low risk; consider restricting `/api/health/agent` in production.

---

### F-14 — INFO: Bearer-token alternative for session auth

`dependencies.py:24-27` accepts `Authorization: Bearer <token>`. Tokens in headers can leak via logs/proxies. The frontend uses cookies only; consider deprecating Bearer for browser flows or documenting it for API clients only.

---

### F-15 — INFO: LLM prompt-injection surface is contained

User messages flow to the LLM with weather-only tools (no code execution, no DB-write tools, no exfiltration tools). RAG context comes from the curated city DB. Worst-case injection yields incorrect weather answers or verbose output — no data exfiltration path identified. Chat responses are rendered via `react-markdown` **without** `rehype-raw`, so HTML/JS in model output is escaped (no stored-XSS via chat). Keep it that way.

---

## 3. Verified Secure (no action needed)

- **SQL injection** — all queries parameterized (`%s` placeholders); the only dynamic SQL (`update_saved_location` SET clause) is built from fixed strings.
- **Session tokens** — 32-byte `secrets.token_bytes`, SHA-256 hashed at rest, `expires_at > NOW()` enforced, `is_active` checked, HttpOnly cookie.
- **OAuth** — state verified with `secrets.compare_digest`; client secrets server-side only; `SECRET_KEY` fails fast in production.
- **CORS** — explicit origin list + `allow_credentials=true`; live preflight from `https://evil.example.com` → `400` with no `Access-Control-Allow-Origin` (verified).
- **Ownership checks** — conversations, messages, saved locations, search history all scoped by `user_id` or guest `session_id`; authenticated/guest scopes cannot cross.
- **Secrets hygiene** — no real credentials in repo or git history (only placeholders); `.env` files gitignored; `frontend/.env` untracked and contains no secrets; `render.yaml` uses `sync: false` + `generateValue` for secrets.
- **Docker build context** — `.dockerignore` excludes `.env`, `venv/`, tests.

---

## 4. Remediation Roadmap

**Immediate (this sprint):**
1. F-01 — Fix `get_client_ip` to only trust proxy headers from known proxies; take the correct XFF entry.
2. F-02 — Set `FRONTEND_URL` in `render.yaml`; remove dead `COOKIE_*` config.
3. F-06 — Remove/gate `/debug/headers`.

**Short term:**
4. F-03 — Move guest `session_id` out of query strings.
5. F-04 — Fix weather-cache lat/lon fallback.
6. F-08 — Pydantic model for `/wear` POST.
7. F-09 — Delete dead frontend auth helpers; prune unused deps.

**Medium term:**
8. F-05 — Account deletion endpoint, privacy policy/consent, retention job.
9. F-07 — Non-root container user; fix/remove prod compose + nginx.
10. F-10 — Shared rate-limit store if scaling beyond one instance.

---

## 5. Coverage Matrix

| Area | Reviewed | Live-probed | Notes |
|---|---|---|---|
| Secrets & config | ✅ | — | Git history clean; `.env.example` sanitized |
| Auth & sessions | ✅ | ✅ (`/api/auth/me` → 401) | OAuth state, token hashing, expiry verified |
| Authorization / IDOR | ✅ | partial | Ownership checks verified in code |
| Injection (SQL/NoSQL/cmd) | ✅ | — | All parameterized |
| XSS / output encoding | ✅ | — | ReactMarkdown escapes; no `rehype-raw` |
| CORS | ✅ | ✅ (evil origin rejected) | Explicit origins + credentials |
| Rate limiting | ✅ | ✅ (headers present) | **Bypassable via IP spoofing (F-01)** |
| AI/LLM agent & tools | ✅ | — | Weather-only tools; injection contained |
| RAG / vector search | ✅ | — | pgvector + Ollama; parameterized |
| API surface | ✅ | ✅ (health, debug, weather) | `/debug/headers` exposed |
| Data layer / DB | ✅ | — | Pooling, retries, parameterized |
| Frontend | ✅ | — | No secrets in bundle; dead auth helpers |
| Infra / Docker / CI | ✅ | — | Root user, broken prod compose, nginx issues |
| GDPR / privacy | ✅ | — | No deletion endpoint, IP sharing, retention |
| Repo hygiene | ✅ | — | No leaked secrets; dead code present |

---

*Report generated by repository-first audit + authorized localhost read-only probing. No code was modified.*
