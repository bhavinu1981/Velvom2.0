# Engine Modular Decomposition Plan

## Current State

`engine.js` is **~3,500 lines** containing 68 functions across 11 logical clusters. All functions share a single global `S` state object and communicate through it. There are **zero circular dependencies** — the call graph is a clean DAG.

`ui.js` is **~20,000 lines** containing signal generation (`computeFnoSig` at 3,300 lines alone), order execution, SL/TG management, rendering, and position management. This is the larger refactor target but depends on engine.js being modular first.

## Strategy: Script-Tag Module Pattern (No Build Step)

The app serves static files via `serveStatic()` — no webpack, no bundler, no ESM. To keep deployment simple and avoid introducing a build step:

1. Each module is a separate `<script>` file loaded in dependency order via `index.html`
2. Modules attach to `globalThis` (window) — same pattern as `FourPhaseWarmup`, `AdaptiveRsi`
3. Shared state remains on `window.S` — no change to how state is accessed
4. Each module is an IIFE that registers its public API on `globalThis`

```html
<!-- index.html load order -->
<script src="js/config.js"></script>        <!-- S object, IDX config -->
<script src="js/utils.js"></script>         <!-- Pure helpers, no deps -->
<script src="js/candles.js"></script>       <!-- VWAP, candle mgmt -->
<script src="js/option-chain.js"></script>  <!-- Symbol resolution -->
<script src="js/data-seed.js"></script>     <!-- Historical, demo seed -->
<script src="js/feed-client.js"></script>   <!-- WebSocket client -->
<script src="js/price-feed.js"></script>    <!-- REST fetch, tick loop -->
<script src="js/index-mgmt.js"></script>    <!-- Index/strike/contract -->
<script src="js/auth.js"></script>          <!-- Login, logout, modes -->
<script src="js/position-mgmt.js"></script> <!-- Exit, SL calc, held quote -->
<script src="js/adaptive-rsi.js"></script>  <!-- Already separate -->
<script src="js/four-phase-warmup.js"></script> <!-- Already separate -->
<script src="js/ui.js"></script>            <!-- Signal, render, execution -->
<script src="js/backtest.js"></script>      <!-- Already separate -->
<script src="js/handler-wiring.js"></script>
<script src="js/persistent-logging.js"></script>
<script src="js/runtime-ops.js"></script>
```

## Module Definitions

### 1. `utils.js` (~80 lines) — Pure Helpers

No state dependencies. Can be loaded first after config.js.

```
Functions to extract from engine.js:
  getIST()                        line 292
  getISTDateKey()                 line 293
  istDateStr()                    line 2217
  isBacktestReplayActive()        line 299
  isExpiryDay(idx)                line 1278
  getExpiryForIndex(idx, refDate) line 1188
  fetchWithTimeout(url, opts, ms) line 259
  sanitiseCandle(c, src)          line 1253
  isTrueDemoMode()                line 3541
  isGhostOptionTick(prev, cur, label) line 21

Exports: globalThis.Utils = { getIST, getISTDateKey, ... }
Depends on: S (read-only for isTrueDemoMode, isBacktestReplayActive)
```

### 2. `candles.js` (~200 lines) — Candle & VWAP Management

Core candle lifecycle and VWAP computation. Called by price-feed and data-seed.

```
Functions to extract from engine.js:
  ensureVwapState()               line 2491
  resetVwapState()                line 2504
  rebuildIntradayVwap(candles)    line 2514
  appendIntradayVwap(candle)      line 2544
  getIntradayVwap()               line 2565
  vwapIntraday(candles)           line 2570
  updatePrice(ltp, meta)          line 3214  ** LARGEST function (~207 lines)

Exports: globalThis.Candles = { resetVwapState, rebuildIntradayVwap, appendIntradayVwap, getIntradayVwap, vwapIntraday, updatePrice }
Depends on: S.candles, S.vwapState, S.ltp, indicator functions from ui.js (rsi, ema, bollingerBands)
```

**Note on `updatePrice`:** This is the heart of the tick loop. It handles price update, candle open/close, indicator computation, and rendering dispatch. It's 207 lines but NOT a good candidate for further splitting — the candle close logic (detect slot boundary → push candle → compute RSI → update VWAP → trigger renders) is a single atomic operation. Splitting it across files would create implicit ordering dependencies worse than the current monolith.

### 3. `option-chain.js` (~300 lines) — Symbol Resolution

Self-contained option chain discovery with caching, retries, and fallback.

```
Functions to extract from engine.js:
  buildOptionSymbol(idx, strike, expCode, side) line 1284
  getFnoChainCacheKey(idx, date)                line 1317
  getFnoExpiryCandidates(idx, expiryDate)       line 1321
  getLocalFallbackExpiries(idx)                 line 1473
  fetchFnoAvailableExpiries(idx)                line 1478
  extractOptionSymbolsFromChain(chain, strike)  line 1422
  resolveOptionTradingSymbols(idx, strike, force) line 1599
  logContractDiscoveryFailure(msg)              line 1454
  logExpiryDiscoveryWarning(msg)                line 1465
  safeAsync(fn, label)                          line 1588

Exports: globalThis.OptionChain = { resolveOptionTradingSymbols, buildOptionSymbol }
Depends on: fetchWithTimeout (from utils.js), S.token, S.fnoExpiryDate, S._fnoChainCache
```

### 4. `data-seed.js` (~350 lines) — Historical Loading & Demo Seed

All paths that populate S.candles from external sources.

```
Functions to extract from engine.js:
  getActiveFnoIntervalMinutes()      line 1837
  getHistoryRequirementMinCandles()  line 1843
  setHistoryRequirementStatus(...)   line 1848
  getCompletedTodayWindow()          line 1858
  loadHistoricalCandles(idx)         line 1892  (~306 lines)
  seedDemoCandles()                  line 2403
  restoreDemoCandles(candles)        line 2252
  saveDemoCandles()                  line 2225
  getTestingLabProfile()             line 2390
  fetchTodayCandles(idx)             line 2671

Exports: globalThis.DataSeed = { loadHistoricalCandles, seedDemoCandles, restoreDemoCandles, saveDemoCandles, fetchTodayCandles }
Depends on: sanitiseCandle, rebuildIntradayVwap (from candles.js), FourPhaseWarmup (already separate), Utils.*
```

### 5. `feed-client.js` (~120 lines) — WebSocket Feed Client

Already an IIFE. Extract verbatim.

```
Functions to extract from engine.js:
  GrowwFeedClient (IIFE object)     line 80-260
    ._log, ._onMessage, ._send, ._connect
    .start, .updateSubscriptions, .stop, .isConnected

Exports: globalThis.GrowwFeedClient (already exists)
Depends on: updatePrice (from candles.js), updateFnoContract (from index-mgmt.js), S.token, S.index, S.fnoCeSym, S.fnoPeSym
```

### 6. `price-feed.js` (~150 lines) — REST Fetch & Tick Loop

The tick loop orchestrator — dispatches to fetchFnoPrice or simPrice.

```
Functions to extract from engine.js:
  fetchPrice()                       line 2774
  _fetchPriceInner()                 line 2785
  fetchFnoPrice()                    line 2829  (~240 lines)
  simPrice()                         line 3125
  startFeed()                        line 2618
  stopFeed()                         line 2763
  getAdaptiveRuntimeProfile()        line 2576
  ensureAdaptiveRuntimeTimers()      line 2602

Exports: globalThis.PriceFeed = { startFeed, stopFeed, fetchPrice }
Depends on: GrowwFeedClient, resolveOptionTradingSymbols (from option-chain.js), updatePrice (from candles.js), fetchWithTimeout (from utils.js)
```

### 7. `index-mgmt.js` (~180 lines) — Index & Strike Management

User-facing index selection and ATM strike tracking.

```
Functions to extract from engine.js:
  pickIndex(el, idx, isAuto)         line 858
  autoSelectIndex()                  line 936  (no-op, keep stub)
  updateAutoIdxBadge(text, state)    line 941
  toggleAutoIdx()                    line 949
  setupFno(idx)                      line 959
  updateLotCapDisplay(idx)           line 978
  updateFnoContract(ltp)             line 1754
  getATMStrike(ltp, interval)        line 1750

Exports: globalThis.IndexMgmt = { pickIndex, setupFno, updateFnoContract, getATMStrike }
Depends on: resolveOptionTradingSymbols (from option-chain.js), resetVwapState (from candles.js), loadHistoricalCandles (from data-seed.js), GrowwFeedClient
```

### 8. `auth.js` (~250 lines) — Authentication & Mode Switching

Login, logout, mode isolation, dashboard show/hide.

```
Functions to extract from engine.js:
  _authCooldownOK()                  line 336
  doAutoConnect(mode)                line 363
  doDemo()                           line 404
  _doDemoAsync()                     line 405
  showDash(token)                    line 538
  doLogout()                         line 567
  switchMode(mode)                   line 688
  getCurrentTradingMode()            line 757
  switchTradingMode(newMode)         line 769

Exports: globalThis.Auth = { doAutoConnect, doDemo, doLogout, switchMode, getCurrentTradingMode }
Depends on: PriceFeed.startFeed/stopFeed, IndexMgmt.pickIndex/setupFno, DataSeed.loadHistoricalCandles/seedDemoCandles, GrowwFeedClient
```

### 9. `position-mgmt.js` (~100 lines) — Position Exit & SL Calc

Held-contract quote tracking and dynamic SL computation.

```
Functions to extract from engine.js:
  updateHeldQuoteFromPayload(sym, data)  line 3072
  fetchHeldOptionQuote(force)            line 3088
  exitPartialPosition(qty)              line 3430
  calculateDynamicSLMultiplier()        line 3499

Exports: globalThis.PositionMgmt = { updateHeldQuoteFromPayload, fetchHeldOptionQuote, exitPartialPosition, calculateDynamicSLMultiplier }
Depends on: fetchWithTimeout (from utils.js), S.fnoPos, S.token
```

### 10. `indicators-panel.js` (~180 lines) — Indicator Dashboard

Read-only rendering of live indicators. Currently `updateIndPanel` is 182 lines.

```
Functions to extract from engine.js:
  updateIndPanel()                   line 999

Exports: globalThis.IndicatorPanel = { updateIndPanel }
Depends on: S.candles, S.dayType, S.dayConf, indicator functions (rsi, ema, bollingerBands, adx) from ui.js
```

## Dependency Graph (Load Order)

```
config.js          (S, IDX — no deps)
    |
utils.js           (pure helpers — reads S for guards only)
    |
candles.js         (VWAP, updatePrice — needs utils.js, reads indicator fns from ui.js)
    |
option-chain.js    (symbol resolution — needs utils.js)
    |
data-seed.js       (historical/demo — needs candles.js, option-chain.js, FourPhaseWarmup)
    |
feed-client.js     (WebSocket — needs candles.js [updatePrice], index-mgmt.js [updateFnoContract])
    |
price-feed.js      (tick loop — needs feed-client.js, option-chain.js, candles.js)
    |
index-mgmt.js      (index/strike — needs option-chain.js, candles.js, data-seed.js, feed-client.js)
    |
auth.js            (login/logout — needs price-feed.js, index-mgmt.js, data-seed.js)
    |
position-mgmt.js   (exit/SL — needs utils.js)
    |
indicators-panel.js (render — needs candles.js, reads ui.js indicator fns)
    |
ui.js              (signal, execution, render — needs everything above)
```

## Migration Strategy (Incremental, Zero Downtime)

### Phase 1: Extract utils.js (lowest risk)
- Move pure functions with zero coupling
- Test: all existing functionality works unchanged
- Rollback: copy functions back to engine.js

### Phase 2: Extract candles.js + option-chain.js
- These have the cleanest boundaries (VWAP is self-contained, option chain is self-contained)
- `updatePrice` is the tricky one — it calls rendering functions from ui.js. Use `globalThis` references that resolve at call time (already the pattern used for `FourPhaseWarmup`)

### Phase 3: Extract data-seed.js + feed-client.js
- data-seed.js is already loosely coupled (feeds into S.candles, independent paths)
- feed-client.js is already an IIFE — just move it

### Phase 4: Extract price-feed.js + index-mgmt.js
- These are the tight-coupling cases. `fetchFnoPrice` references 30+ S.* fields.
- Key insight: they READ state, they don't own it. The `globalThis` pattern handles this.

### Phase 5: Extract auth.js + position-mgmt.js + indicators-panel.js
- auth.js is the riskiest (resets 30+ state vars in doLogout). Test thoroughly.

### Phase 6: Attack ui.js (future)
- `computeFnoSig` (3,300 lines) → `signal-engine.js`
- `execFnoOrd` / `exitFnoPosition` → `order-execution.js`
- `checkSLTG` → `sl-target.js`
- `renderSig` / `renderPnl` / `renderJournal` → `render.js`
- All rendering DOM code → `dom-render.js`

## What NOT to Do

1. **Do NOT introduce ES modules** — the app has no bundler. Adding `import/export` requires either a build step or `<script type="module">` which changes load semantics (deferred, strict mode, CORS).

2. **Do NOT create a dependency injection framework** — the `globalThis` pattern is sufficient. The app has one instance of each module. DI adds complexity with zero benefit here.

3. **Do NOT split `updatePrice`** — it's 207 lines but the candle-close path is a single atomic transaction. Splitting it creates implicit ordering bugs.

4. **Do NOT refactor S into multiple state objects** — every module reads/writes S.*. Fragmenting state creates sync issues worse than the current monolith. Keep S as the single source of truth; modules just become organized accessors.

5. **Do NOT move indicator functions (rsi, ema, bollingerBands, adx) to a separate file yet** — they're defined in ui.js and called from updatePrice/updateIndPanel. Moving them requires untangling ui.js first (Phase 6).
