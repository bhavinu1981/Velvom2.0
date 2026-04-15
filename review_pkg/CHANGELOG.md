
## v75.7 clean continuation freshness refactor

- Added continuation freshness classification (`FRESH_BREAK`, `RECLAIM`, `CONTINUATION`, `RECYCLED`, `LATE`) to trend-continuation setup evaluation.
- Blocked same-side recycled re-entries after recent exits unless price prints fresh structure beyond the last exit anchor.
- Blocked late continuation candidates when RSI, VWAP distance, exhaustion, or bar-run extension shows chase risk.
- Applied freshness to both shadow-pipeline candidates and live continuation routing, so the runtime entry path and the audit path now agree.
- Added freshness metadata to candidate summaries for downstream audit and debugging.

# GROWW ALGO TRADER — Changelog

## v75.6.2 — Capital Gating + Sideways Routing + Stabilization

### Capital Gating
- Added `getMinExecutableLotCheck(ctx)` — calculates 1-lot affordability given current capital and stop-loss width
- Added `logCapitalSkipCandidate()` — records blocked trades in signal audit as `CAPITAL` events
- Patched `execFnoOrd()` zero-lot path to compute 1-lot affordability, log exact required risk budget, and record `CAPITAL` blocked candidate
- Improved lot preview to show estimated 1-lot risk needed under current stop model
- Does not loosen risk rules — makes the blocker deterministic, early, and visible

### Sideways Market Routing
- Added `getSidewaysContinuationDecision()` to suppress `CONT_CALL`/`CONT_PUT` in center-chop or when no clear range edge is present
- Reworded RSI soft-block messages to "range-watch" language instead of trend semantics
- Sideways module in `ui.js` includes: deterministic range-box detection, edge-only location classification, breakout-pressure rejection, hard validity enforcement (`SIDEWAYS_RANGE_ONLY`), range-specific position intelligence (`RANGE_SCALP`), split trade-management profiles for proof/protection/fade exits

### Adaptive Runner
- Adaptive trailing-stop system adjusts trailing activation threshold and gap width based on: day type, position profile (RUNNER/BALANCED/DEFENSIVE), volatility, premium extension status, setup family
- Strong trend + runner-quality setups get wider trails and delayed activation; sideways/defensive contexts get tighter gaps and earlier activation

### Execution Stabilization
- Separated entry approval from actual filled trades in logs (APPROVED vs FILLED audit)
- Continuation-friendly economic policy for trend setups
- Reordered signal-to-execution flow: economics before size softening
- Tightened infra-lock timing
- Added filled-trade audit when positions open

### Bug Fix: computeFnoSig Return Shape
- Fixed one early-return path in `computeFnoSig()` that returned a bare string `'HOLD'` instead of the expected `{reason, state}` object shape
- Caused "Cannot read properties of undefined" errors every 3s during demo phase transitions
- Normalized return shape across all six early-return paths

---

## v75.6.1 — Market-Hours Awareness

### Feed Watchdog Enhancement
- Added `isMarketOpenIST()` helper (Mon-Fri, 09:15-15:30 IST) to distinguish "feed broken" from "market closed"
- During market closure: startup watchdog extends from 20s to 5min, status = `market_closed` (not `start_timeout`)
- Post-first-tick activity timer also suppressed outside market hours — prevents reconnect storm at 15:30
- Cache-buster bump for static files
- Tightened `start()` idempotency — rapid second `cmd:start` no longer triggers duplicate NATS auth/token/connect

---

## v75.6 — Three-Mode Trading + Feed Subscription Fix

### Trading Modes
- Added three explicit mode buttons: PAPER, LIVE, DEMO (v75.5 single button always defaulted to LIVE)
- Mode pill in topbar shows current mode with color-coded background
- 10-second auth cooldown prevents Groww rate-limit exhaustion on double-click

### Feed Fix
- Fixed `feed.js` `_resubscribe()` guard that blocked first subscription call (held `_connected=false` until first tick, but guard checked `_connected` before subscribing)
- Relaxed guard to allow call when `_nc` exists, not just when `_connected` is true

---

## v75.5 — Server-Stored TOTP Auto-Authentication

### Auto-Auth
- Server reads `GROWW_API_KEY` + `GROWW_TOTP_SECRET` from `.env` at startup
- `/auth/totp-auto` endpoint derives 6-digit TOTP (RFC 6238, HMAC-SHA1, 30s step) server-side
- Tries prev/curr/next 30s window codes to absorb <=30s clock drift
- Single AUTO-CONNECT button replaces two-tab manual auth flow
- Enables unattended process restarts for long-running algo sessions

### Known Deferred Items
- Silent re-auth on bearer expiry (~24h) — deferred to v75.7
- Server-side signal generation — strategy still runs in browser

---

## Live Architecture (Ops Layer)

### Telemetry Endpoints
- `/ops/health` — server uptime, heartbeat age, client state
- `/ops/ready` — readiness probe
- `/ops/metrics` — event counts, risk config, uptime
- `/ops/events` — GET (public read), POST (authenticated write)

### Client-Side
- `runtime-ops.js` sends HEARTBEAT every 15s with index, LTP, dayType, position state
- UI hooks for execution approvals, order fills, and exits

### Process Supervision
- `ecosystem.config.js` for PM2 with `restart_delay: 5000`, `min_uptime: 10000`, `max_restarts: 10`

---

## Feed Startup State Machine (Clean Package)

- Feed marked `connected` only after first real upstream activity (not just raw NATS handshake)
- Startup watchdog (20s market hours, 5min off-hours) with distinct timeout reasons
- Live activity watchdog (15s) detects mid-session feed death
- Prevents treating raw NATS connection as healthy feed before ticks arrive
