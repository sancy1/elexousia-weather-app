# Elexousia Weather — Professionalism Polish Plan

> **STATUS: PLANNED — DO NOT START UNTIL EXPLICIT GO-AHEAD**
> **RULE: Nothing is committed or pushed to GitHub until all changes are
> verified on localhost AND the user gives explicit approval.**

Goal: raise the project from ~7.5/10 to ~9/10 as a hiring-manager-facing
portfolio piece. Every item below is scoped to be low-risk and reversible.

---

## Phase 1 — Repository hygiene (safe, no behavior change)

### 1.1 Remove dead code in `frontend/src/components/weather/Sidebar.tsx`
- **What:** ~600 lines of commented-out code blocks.
- **Before:** file is ~2000 lines, hard to audit, signals "not production-ready".
- **After:** file ~1400 lines, only live code remains.
- **Risk:** none — comments only. Verify with `tsc --noEmit` + `vitest run`.
- **Verify:** app renders identically; sidebar interactions unchanged.

### 1.2 Remove leftover `console.log` debug statements
- **What:** `console.log("Saved location: API response:", result)` and similar
  in `Sidebar.tsx` (and any others found via grep).
- **Before:** noisy production console, leaks response shapes.
- **After:** only `console.error` for genuine failures remains.
- **Risk:** none. Verify: `grep -rn "console.log" frontend/src` returns clean.

### 1.3 Replace native `alert()` with toast notifications
- **What:** `alert("Location saved successfully!")`,
  `alert("Failed to save location. Please try again.")`, and any other
  `alert()` calls in `frontend/src`.
- **Before:** blocking browser dialogs — jarring, unprofessional.
- **After:** `sonner` toasts (already a dependency — `Toaster` is mounted in
  `main.tsx`). Success = green toast, error = red toast, same messages.
- **Risk:** low — visual only. Verify: save-location flow shows toast top-right,
  no blocking dialog.

---

## Phase 2 — CI/CD pipeline (highest impact per effort)

### 2.1 GitHub Actions workflow `.github/workflows/ci.yml`
- **What:** on every push/PR to `main`:
  - **Frontend job:** `npm ci` → `tsc --noEmit` → `vitest run` → `npm run build`
  - **Backend job:** `pip install -r requirements.txt` → `pytest app/tests -q`
- **Before:** no automated verification; broken code can reach main.
- **After:** green/red check on every PR — instantly visible on GitHub.
- **Risk:** none to runtime. Verify locally first by running the exact
  commands the workflow will run.
- **Note:** backend tests must pass without a live DB — confirm pytest suite
  is fully mocked (it is: 25/25 pass locally with mocks).

---

## Phase 3 — E2E test (prove the core flow works)

### 3.1 Playwright smoke test `frontend/e2e/chat-history.spec.ts`
- **What:** one test covering the golden path:
  1. Load app → auto-detect or fallback city renders
  2. Send a chat message (mock or real backend)
  3. Open history panel → conversation appears
  4. Click a second conversation → messages load
  5. Assert location name in TopBar matches the conversation's city
- **Before:** only unit tests; the exact bug class we just fixed
  (history/location state) has no regression coverage.
- **After:** `npx playwright test` catches UI-level regressions.
- **Risk:** medium — needs a running backend or MSW mocks. Plan: use
  `page.route()` to mock API responses so the test is hermetic and fast.
- **Verify:** test passes locally against `vite dev` + mocked API.

---

## Phase 4 — Documentation

### 4.1 README "Architecture & Decisions" section
- **What:** add to `README.md`:
  - System diagram (frontend → API → agent → DB, SSE streaming)
  - Key decisions: why composite guest session IDs, why SSE over WebSockets,
    why HTTP-only cookies, why `/opt/pydeps` in Dockerfile
  - Local dev setup (already partially there — verify accuracy)
- **Before:** README describes features; doesn't explain *why*.
- **After:** interviewers can read architecture in 2 minutes.
- **Risk:** none — docs only.

### 4.2 `.env.example` audit
- **What:** verify every `VITE_*` and backend env var is documented.
- **After:** new contributor can set up in <10 min.

---

## Phase 5 — Optional / deferred (only if user approves)

### 5.1 Render cold-start mitigation
- Options: (a) bump `DEFAULT_TIMEOUT_MS` 25s → 60s in `api-client.ts`,
  (b) keep-alive ping cron hitting `/api/health` every 10 min,
  (c) paid Render tier.
- **Recommendation:** (a) is a one-line change; (b) needs external cron.
- **Decision needed from user** — changes production behavior.

### 5.2 `npm audit` dependency review
- Run `npm audit` in `frontend/`, fix criticals only (avoid breaking upgrades).

---

## Execution order & gates

| Step | Phase | Gate before proceeding |
|------|-------|------------------------|
| 1 | 1.1 dead code | `tsc` + `vitest` green |
| 2 | 1.2 console.logs | grep clean |
| 3 | 1.3 toasts | manual click-through on localhost |
| 4 | 2.1 CI workflow | workflow YAML validated; commands run green locally |
| 5 | 3.1 Playwright | `npx playwright test` green locally |
| 6 | 4.x docs | proofread |
| 7 | 5.x optional | explicit user decision per item |

**FINAL GATE: after ALL steps pass locally, present summary to user.
ONLY THEN commit + push to GitHub on explicit approval.**

## Rollback
- Checkpoint commit `d635575` = pre-polish baseline.
- Each phase is a separate commit so any single phase can be reverted
  without losing the others.
