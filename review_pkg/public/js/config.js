// GROWW ALGO — Configuration, State & Constants

// ═══════════════════════════════════════════════════════════════
// SMART ATR CONFIGURATION
// ═══════════════════════════════════════════════════════════════
var USE_SMART_ATR = true;           // Master switch - OFF by default
var USE_VOLUME_ATR_MODIFIER = true; // Volume layer - OFF by default

// ═══════════════════════════════════════════════════════════════
// DUAL-MODE TRADING CONFIGURATION
// ═══════════════════════════════════════════════════════════════
var USE_DUAL_MODE = true;            // Enable time-based modes (OPENING/TRANSITION/STRUCTURED)

// ═══════════════════════════════════════════════════════════════
// STATE
// ═══════════════════════════════════════════════════════════════
var S = {
  // Auth
  token:null, isDemo:false, isPaper:false,
  // Mode: 'cash' or 'fno'
  mode:'cash',
  // ── Trade Journal (Mode-Isolated) ────────────────────────────────
  // Each trading mode (DEMO/PAPER/LIVE) maintains separate journals
  // This prevents mixing demo trades with live trades in analysis
  journal:[],          // Active journal (points to current mode's journal)
  signalLog:[],        // Active signal log (points to current mode's signal log)
  _demoJournal:[],     // DEMO mode trades only
  _paperJournal:[],    // PAPER mode trades only  
  _liveJournal:[],     // LIVE mode trades only
  _demoSignalLog:[],   // DEMO mode signals only
  _paperSignalLog:[],  // PAPER mode signals only
  _liveSignalLog:[],   // LIVE mode signals only
  _currentMode:'',     // Tracks current trading mode for isolation
  _testingLab:null,
  _testingLabStats:null,
  // Persistent closed-trade ledger used by the separate Equity tab
  _equityLedger:[],
  _equityViewMode:'ALL',
  _equityWindow:'ALL',
  // CASH
  sym:'RELIANCE', exch:'NSE', seg:'CASH',
  // F&O
  index:'NIFTY',
  fnoLot:25,          // lot size — fetched from API
  fnoStrike:0,        // current ATM strike
  fnoStrikeAnchor:0,  // index price that last triggered strike update
  fnoExpiry:'',       // e.g. '25APR'
  fnoCeSym:'',        // e.g. 'NIFTY25APR24000CE'
  fnoPeSym:'',        // e.g. 'NIFTY25APR24000PE'
  fnoCeLtp:0,
  fnoPeLtp:0,
  // Bid / Ask for spread quality check (Guard 5) — populated from live-data API
  fnoCeBid:0, fnoCeAsk:0,   // CE best bid / ask
  fnoPeBid:0, fnoPeAsk:0,   // PE best bid / ask
  // Last-seen premium snapshot — captured at signal generation, compared at order execution
  // Used to detect premium jump between signal and fill (Guard 5 — slippage quality)
  _ceLastSeenPremium:0,
  _peLastSeenPremium:0,
  // Dedicated quote tracking for the ACTUAL held option symbol when ATM drifts away.
  // Prevents MTM / SL / trailing logic from running on a different strike's premium.
  heldQuoteInt:null, _heldQuotePending:false, _heldQuoteErrLogged:false,
  // ── Rolling option premium samples — for premium ATR sizing ──────────────
  // Updated every fetch tick (live) or every simPrice tick (demo).
  // Used in execFnoOrd to compute optAtr = realised premium volatility,
  // replacing the fixed 0.4-delta approximation for lot sizing.
  // Capped at 120 samples (~6 min at 3s fetch interval). Cleared on engine start.
  _cePremSamples:[],   // CE LTP history
  _pePremSamples:[],   // PE LTP history
  _premSampleMax:120,  // rolling window cap
  // Option LTP tick activity — counts how many times price changed in last 10 fetches
  // Used as liquidity proxy: < 3 changes in 10 ticks = illiquid option, skip entry
  _ceLastLtp:0, _ceTicks:0, _ceFetchCount:0, _ceTickWindow:[],   // CE tick tracking
  _peLastLtp:0, _peTicks:0, _peFetchCount:0, _peTickWindow:[],   // PE tick tracking
  // Prevent duplicate live orders while a broker request is still in flight
  entryPending:false, exitPending:false, addLotPending:false,
  // Snapshot frozen when a signal confirms, consumed by Guard 5d at execution time
  _entrySignalSnapshot:{CALL:0, PUT:0},
  // Per-candle signal/log dedupe — prevents the same setup from spamming every 3s tick
  _signalLogSeen:{},
  fnoPos:null,        // null | { type:'CALL'|'PUT', qty, entryPrice, entrySym }
  rsiPeak:0,          // track RSI peak for trailing CALL exit
  cooldownUntil:0,    // timestamp after which new entries allowed
  _cdSnap:null,       // market snapshot at exit — for smart cooldown condition check
  // Price
  ltp:0, prev:0, open:0, high:0, low:0,
  prices:[], vols:[],          // raw ticks — used for CASH indicators
  _demoTrendDir:0,
  // 5-minute candles — used for F&O RSI
  candles:[],                  // [{o,h,l,c,v,t}] closed candles
  candleCur:null,              // current forming candle
  candleTickCount:0,           // ticks in current forming candle (display only)
  // Engine
  running:false, engInt:null, tickInt:null,
  // CASH position
  pos:0, entry:0,
  // PnL
  realPnl:0, trades:0, wins:0, losses:0,
  orders:[],
  // Strategies
  strats:{ema:true,rsi:true,vwap:true,vwapGate:true,vwapMode:'trend',sq:true,
          blockOpen:true, blockLunch:false,
          highWinRateMode:false,  // false = 3-min smart cooldown gate is ACTIVE (safe default)
          stabilityMode:true,     // true  = V54 flat-market + post-fail locks are ACTIVE
          postFailLockMs:20000,   // ms — post fast-fail lock duration per side
          flatMarketLockMs:15000  // ms — flat-market EMA/VWAP lock duration per side
         },
  // SL
  slType:'fixed', slPrice:0, tgPrice:0, slArmed:false,
  // 2-tick confirmation counters
  fnoSigCount:{CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0},
  consecLosses:0,       // consecutive SL hits — pause after 2 in a row
  lastExitType:'',      // 'CALL' or 'PUT' — direction of last closed trade
  lastExitIndex:0,      // index price at last exit — used for re-entry fresh-move check
  lastExitPremium:0,    // option premium at last exit — used for SL_FAIL premium-HH gate
  // ── Exit quality tag — drives re-entry rules per exit type ───
  // 'SL_FAIL'      — SL hit on a failed breakout (BB SL, index SL, hard stop, fast-fail)
  // 'SL_FAST_FAIL' — Emergency Rule 1: early collapse within 2 min — directional rejection
  // 'SL_REVERSAL'  — Emergency Rule 2: peak drawdown after excursion — momentum exhaustion
  // 'SL_CHURN'     — Dead/churn trade (neutral churn exit, stuck, 0.6R, spread spike)
  // 'PROFIT'       — Exited at profit (trail, RSI/BB target, partial booking)
  // 'SPREAD_REJECT' — Guard 5 slippage rejection (never entered)
  lastExitQuality:'',   // 'SL_FAIL'|'SL_FAST_FAIL'|'SL_REVERSAL'|'SL_CHURN'|'PROFIT'|'SPREAD_REJECT'|''
  _spreadOkTicks:0,     // consecutive ticks with normalised spread after SPREAD_REJECT
  // ── Same-side escalation tracking ─────────────────────────────
  // Records timestamps of recent same-side losses to detect repeated damage patterns.
  // Only same-side exits (CALL losses for CALL re-entry) feed these arrays.
  // Escalation upgrades the effective re-entry quality to a stricter profile.
  _escalCallChurn:   [],  // timestamps of SL_CHURN CALL exits (7a: 2 in 25min → use SL_FAIL profile)
  _escalPutChurn:    [],  // timestamps of SL_CHURN PUT exits
  _escalCallFastFail:[],  // timestamps of SL_FAST_FAIL CALL exits (7b: 2 in 30min → SL_REVERSAL or lock)
  _escalPutFastFail: [],  // timestamps of SL_FAST_FAIL PUT exits
  _escalCallReversal:0,   // timestamp of last SL_REVERSAL CALL exit (7c: + any loss → side lock)
  _escalPutReversal: 0,   // timestamp of last SL_REVERSAL PUT exit
  _sideLockCall:     0,   // timestamp until CALL re-entries are locked (0 = no lock)
  _sideLockPut:      0,   // timestamp until PUT re-entries are locked
  squeezeActive:false,  // true when BB width < 0.4% — tracks squeeze state across ticks
  fnoEntrySrc:'',       // entry source tag: 'RSI_P1'|'RSI_P2'|'BB_SQ'|'BB_NRM' — drives strike preference in Guard 3
  _tradeMode:null,      // trading mode at entry time: 'OPENING'|'TRANSITION'|'STRUCTURED' — captured in execFnoOrd
  // Last known quote for the actual locked entry symbol. Unlike fnoCeLtp/fnoPeLtp,
  // this is meant to represent the contract being held when ATM drifts.
  fnoLockedLtp:0, fnoLockedBid:0, fnoLockedAsk:0,
  _rsiAtCandleClose:    null, // RSI value at last candle close — used for cross detection
  _rsiPrevCandleClose:  null, // RSI value at candle close before last — used for cross detection
  _rsiFormingHigh:      null, // highest RSI seen during current forming candle — resets on close
  _p1EarlyScalePending:false,  // true while RSI_P1_EARLY half-lot is open and waiting for add-lot confirmation
  _p1EarlyEntryCandle:0,       // S.candles.length at the bar RSI_P1_EARLY entry fired
  // ── Fast Failure Exit state ───────────────────────────────────────────────
  // Set at entry in execFnoOrd, read every tick in the fast-failure block in fnoTick.
  // Cleared in exitFnoPosition (full exit only).
  fnoEntryCandleTs:0,      // S.candles.length at entry — used to count bars since entry
  fnoEntryIndexPrice:0,    // index price at entry — duplicates fnoPos.entryIndex for fast access
  fnoEntryBBUpper:0,       // BB upper band at entry (CALL) or lower band (PUT) — for re-entry check
  fnoEntryBBLower:0,       // BB lower band at entry — stored for both directions
  fnoBarsSinceEntry:0,     // candle-bar count since entry, updated each tick
  fnoPeakPremium:0,        // highest premium seen since entry (CALL) or lowest (PUT) — tracks excursion
  fnoBreakoutExtended:false, // true once breakout has seen +0.4R excursion — disarms 0.6R fast-exit
  // ── Post-entry structure tracking (for BB lower-high / lower-close exit) ──
  _postEntryIndexHigh:0,   // highest index price seen since entry — for lower-high check (BB CALL)
  _postEntryIndexLow:0,    // lowest index price seen since entry — for lower-low check (BB PUT)
  _rsi2FollowChecked:false, // RSI_P2: true once 1-candle follow-through window has been evaluated
  // RSI previous value (CASH mode)
  rsiPrev:null,
  // BB breakout SL and Target (index price levels)
  bbSL:0, bbTarget:0,
  // Index-based SL for RSI/EMA entries (ATR×1.5 from entry index price)
  fnoIndexSL:0,        // index level — if breached, exit immediately
  fnoIndexSLType:'',   // 'RSI_EMA' or 'BB' — for display
  _ltpLoggedOnce:false, _lastDayVol:0, _needsSeed:false, _historyRequired:false, _historySeedReady:false, _historyBlockReason:'', bbFiredThisCandle:false,
  // _lastLiveLtp: last price confirmed from a live API tick (never from seed/candle data).
  // Used exclusively by the ghost price filter so overnight gaps and index switches
  // never cause false rejections. Reset to 0 on index switch or logout.
  _lastLiveLtp:0,
  // Demo
  demoBase:1350, demoP:1350,
  // ── Internal log-dedup flags (Fix #25: declared here so they appear in state docs) ──
  _lastDayModeLog:      '',   // prevents duplicate applyDynamicMode log lines
  _openBypassLoggedMin: null, // prevents opening-block bypass log flooding (one per minute)
  // ── DAY-TYPE ENGINE STATE ──────────────────────────────────
  // Scores (0–100 each), updated every engine tick
  dayScores:{ trend:0, chop:0, volatility:0, fakeBreakout:0, gap:0 },
  _autoIdxEnabled: false,   // auto-index rotation disabled — always manual
  _decayLogged25: false,    // prevent log spam for 25pt decay
  _decayLogged40: false,    // prevent log spam for 40pt decay
  _adoptionScore: 0,        // score of current day-type AT the moment it was adopted
                            // stored separately from dayConf so decay comparison stays
                            // on the same scoring framework version regardless of future
                            // weight changes to the display confidence number
  _dropConfirmCount: 0,     // consecutive ticks where scoreDrop >= threshold
                            // decay only fires after 2 confirmed checks to prevent
                            // single-tick vol spikes from accelerating re-evaluation
  // Current detected mode and confidence
  dayType:'UNKNOWN',          // 'TREND_DAY'|'SIDEWAYS_DAY'|'VOLATILE_EXPIRY_DAY'|'GAP_TREND_DAY'|'FAKE_BREAKOUT_DAY'|'UNKNOWN'
  dayConf:0,                  // 0–100 confidence in current dayType
  dayTypeReason:'',           // human-readable reason for current classification
  dayTypeSince:0,             // timestamp when current mode was last confirmed
  dayTypePrev:'UNKNOWN',      // previous mode (for hysteresis / fallback)
  dayTypeConfPrev:0,          // confidence of previous mode
  // Intraday accumulators (reset on engine start)
  _vwapCrossCount:0,          // how many times price crossed VWAP today
  _vwapSide:null,             // true=above, false=below (last known side)
  _failedBreakouts:0,         // breakouts that reversed within 2 candles
  _successBreakouts:0,        // breakouts that followed through
  _lastBreakoutCandle:0,      // candle index of last breakout attempt
  _lastBreakoutDir:null,      // 'up'|'dn'
  _lastBreakoutIdx:0,         // index price at breakout
  _atrHistory:[],             // rolling ATR values for avg computation
  _openGapPct:0,              // % gap from prev close at market open
  _openGapCounted:false,      // gap measured only once
  _failedTradesDay:0,         // losing trades today (for FAKE_BREAKOUT mode)
  // Dynamic risk overrides (set by applyDynamicMode, consumed by getEffectiveRiskSettings)
  _dynRiskPct:null,           // override riskPct (null = use UI value)
  _dynMaxLots:null,           // override max lots ceiling
  _dynMinLots:null,           // override min lots floor
  _dynEntriesBlocked:false,   // true = block all new entries
  _dynStricter:false,         // true = apply stricter filter requirements
  // Granular day-type behaviour flags — set by applyDynamicMode, consumed at signal/exit time
  _dynDisableP2:false,        // SIDEWAYS: block RSI_P2 path entirely
  _dynBBSQOnly:false,         // SIDEWAYS: only BB_SQ allowed, BB_NRM blocked
  _dynBlockNDH:false,         // FAKE_BREAKOUT: block near-day-high/low BB entries completely
  _dynTrendBonus:false,       // TREND_DAY: −1 P1 score, earlier partial, wider trail
  _dynTighterNP:false,        // SIDEWAYS/FAKE: no-progress threshold −1 bar (earlier theta exit)
  _prevBBWidth:null,          // BB width on the previous candle close — used for expanding check
  // ── Runtime state (declared here for completeness — set by engine/ui at runtime) ──
  _expiryDayBlock:false,      // true when index is in weekly expiry today — blocks live orders
  _lastSig:null,              // cached computeFnoSig() result for renderSig reuse within same tick
  _infraPendingSide:null,     // 'CALL'|'PUT'|null — deferred entry when option feed not ready
  _exitRetryReason:null,      // reason string for retrying a failed exit order
  _exitRetryQty:null,         // lot qty for the retry
  _rocketFiredThisLeg:false,  // RSI_ROCKET: one-per-leg flag — reset when RSI dips below 40
  _candleRefreshInt:null,     // interval ID for periodic today-candle refresh
  _escalLoggedCall:false,     // escalation log dedup — set true after first CALL escalation log
  _escalLoggedPut:false,      // escalation log dedup — set true after first PUT escalation log
  _smartDisableP1Early:false, // decay-driven: disable P1_EARLY aggressive path
  _smartDisableBBPre:false,   // decay-driven: disable BB_PRE aggressive path
  // ═══════════════════════════════════════════════════════════════
  // 5 CRITICAL FIXES - NEW STATE VARIABLES
  // ═══════════════════════════════════════════════════════════════
  // FIX #1: Premium SL Enhancements
  slBufferActive:false,       // true for 30s after entry
  slBufferUntil:0,            // timestamp when buffer expires
  slBaseLevel:0,              // initial SL price (before adjustments)
  slDynamicMultiplier:1.0,    // starts at 1.0, can expand to 1.25
  indexAtEntry:0,             // NIFTY price at entry (for confirmation)
  // FIX #3: Profit Structure Management
  slMovedToBE:false,          // true once SL moved to breakeven
  partialExitDone:false,      // true once 50% booked at +1R
  remainingQty:0,             // lots still held after partial
  profitTarget_05R:0,         // price level for +0.5R (BE trigger)
  profitTarget_10R:0,         // price level for +1.0R (partial exit)
  initialRisk:0,              // R value (distance from entry to SL)
  // FIX #4: Phase Performance Tracking
  warmupPhase:0,              // Current phase: 0, 1, 2, or 3
  liveCandleCount:0,          // Number of live candles since market open
  phaseAtEntry:null,          // Phase when current position was entered
  // ── V54 Stability locks — declared here so logout/reset always clears them ──
  flatMarketLockUntil:  {CALL:0, PUT:0},  // timestamp until flat-market re-entry is blocked per side
  postFailLockUntil:    {CALL:0, PUT:0},  // timestamp until post-fast-fail re-entry is blocked per side
  sameSideProfitLockUntil: {CALL:0, PUT:0}, // timestamp until same-side re-entry after profit is blocked
  sideCooldown:         {CALL:0, PUT:0},  // short per-side cooldown after exit
  pendingEntry:         null,             // armed entry waiting for persistence confirmation
  lastExitMeta:         null              // {side, pnl, reason, ts} — last exit summary for HIGH_WR logic
};

// Index config
// maxLotCap: hard ceiling on lots for this index, independent of UI setting.
//   Derived from normalised rupee risk relative to NIFTY as reference:
//   NIFTY base premium ~₹280 × lot 25 = ₹7000 nominal exposure per lot
//   BANKNIFTY base premium ~₹500 × lot 15 = ₹7500 → similar, BUT BANKNIFTY
//   has ~2× intraday ATR ratio → SL hits harder → cap at 60% of NIFTY cap.
//   These are soft defaults — the formula already reduces lots by volatility;
//   the cap prevents runaway sizing on low-SL days when the formula gives many lots.
// nominalExpPerLot: approximate rupee exposure per lot at a normal ATM premium.
//   Used in lot-scale log for transparency.
var IDX = {
  // expiry_day: JS getUTCDay() — 0=Sun,1=Mon,2=Tue,3=Wed,4=Thu,5=Fri,6=Sat
  // Effective September 1, 2025 (SEBI circular):
  //   NSE: NIFTY weekly + monthly → TUESDAY (day 2)
  //   NSE: BANKNIFTY weekly discontinued Nov 2024 → monthly only on TUESDAY (day 2)
  //   BSE: SENSEX weekly + monthly → THURSDAY (day 4)
  NIFTY:     { strike_interval:50,  lot:25, base:24000, seg:'FNO', exch:'NSE', expiry_day:2, weekly:true,  maxLotCap:6, nominalExpPerLot:7000  },
  BANKNIFTY: { strike_interval:100, lot:15, base:52000, seg:'FNO', exch:'NSE', expiry_day:2, weekly:false, maxLotCap:4, nominalExpPerLot:7500  },
  SENSEX:    { strike_interval:100, lot:10, base:80000, seg:'FNO', exch:'BSE', expiry_day:4, weekly:false, maxLotCap:4, nominalExpPerLot:8000  }
};

// ═══════════════════════════════════════════════════════════════
// CLOCK
// ═══════════════════════════════════════════════════════════════
