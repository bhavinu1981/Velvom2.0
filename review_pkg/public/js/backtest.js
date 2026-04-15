// ═══════════════════════════════════════════════════════════════════════════
// GROWW ALGO — BACKTEST ENGINE  v1.0
// ═══════════════════════════════════════════════════════════════════════════
//
// PURPOSE
//   Replay real historical BANKNIFTY/NIFTY candles through the live trading
//   engine (computeFnoSig) at high speed, simulating realistic option premiums
//   using Black-Scholes, and producing a journal identical to live trading.
//
// DATA FLOW
//   1. Fetch  → Groww historical API (same endpoint used for live warmup)
//   2. Cache  → localStorage keyed by "bt_candles_BANKNIFTY_2026-03-15"
//               Max 60 trading days cached. LRU eviction.
//   3. Replay → Feed candles one-by-one into S.candles + S.candleCur
//               computeFnoSig() evaluates signal each tick
//               execBtOrd() / exitBtPosition() simulate fills
//   4. Results → BT.results[] → rendered in the results table
//
// OPTION PRICING
//   Black-Scholes with IV derived from the session's volatility profile.
//   Baseline IV = 16% (approximate India VIX mid). Scaled per day type.
//
// ═══════════════════════════════════════════════════════════════════════════

function btGetISTDateKey(input){
  var d = input ? new Date(input) : new Date();
  var ist = new Date(d.getTime() + 19800000);
  return ist.getUTCFullYear() + '-' + String(ist.getUTCMonth()+1).padStart(2,'0') + '-' + String(ist.getUTCDate()).padStart(2,'0');
}
function btNowISTLabel(){
  return new Date(btNowMs()).toLocaleTimeString('en-GB',{hour12:false,timeZone:'Asia/Kolkata'});
}

function btNowMs(){
  return (BT && BT.running && BT.replayTs) ? BT.replayTs : Date.now();
}

function btInstallReplayClock(){
  if(BT._origDateNow) return;
  BT._origDateNow = Date.now;
  Date.now = function(){
    if(BT && BT.running && BT.replayTs) return BT.replayTs;
    return BT._origDateNow ? BT._origDateNow() : new Date().getTime();
  };
}

function btRestoreReplayClock(){
  if(BT._origDateNow){
    Date.now = BT._origDateNow;
    BT._origDateNow = null;
  }
}

function btSetDataIsolation(active){
  if(active){
    BT._liveFeedWasRunning = !!(S.tickInt || S.heldQuoteInt || S._candleRefreshInt);
    S._btDataIsolation = true;
    if(typeof stopFeed === 'function') stopFeed();
    if(typeof S.tickInt !== 'undefined' && S.tickInt){ clearInterval(S.tickInt); S.tickInt = null; }
    if(typeof S.heldQuoteInt !== 'undefined' && S.heldQuoteInt){ clearInterval(S.heldQuoteInt); S.heldQuoteInt = null; }
    if(typeof S._candleRefreshInt !== 'undefined' && S._candleRefreshInt){ clearInterval(S._candleRefreshInt); S._candleRefreshInt = null; }
    if(typeof _fetchInFlight !== 'undefined') _fetchInFlight = false;
    return;
  }
  S._btDataIsolation = false;
  if(BT._liveFeedWasRunning && S.running && typeof startFeed === 'function'){
    startFeed();
  }
  BT._liveFeedWasRunning = false;
}

function btDeterministicSpreadPct(prem, dayType){
  var base;
  if(prem < 30) base = 0.018;
  else if(prem < 60) base = 0.014;
  else if(prem < 120) base = 0.011;
  else if(prem < 250) base = 0.0085;
  else base = 0.0065;

  var regimeAdj = {
    'VOLATILE_EXPIRY_DAY': 1.18,
    'GAP_TREND_DAY': 1.08,
    'TREND_DAY': 0.96,
    'FAKE_BREAKOUT_DAY': 1.12,
    'SIDEWAYS_DAY': 0.90
  }[dayType] || 1.0;

  return +(base * regimeAdj).toFixed(6);
}

function btCreateStateSnapshot(){
  return {
    index: S.index,
    dayType: S.dayType,
    candles: S.candles,
    candleCur: S.candleCur,
    ltp: S.ltp,
    fnoPos: S.fnoPos,
    cooldownUntil: S.cooldownUntil,
    consecLosses: S.consecLosses,
    realPnl: S.realPnl,
    replaySensitiveKeys: {
      replayTs: BT.replayTs || 0,
      sessionOpen: S.sessionOpen,
      dayHigh: S.dayHigh,
      dayLow: S.dayLow,
      high: S.high,
      low: S.low,
      fnoStrike: S.fnoStrike,
      fnoCeLtp: S.fnoCeLtp,
      fnoPeLtp: S.fnoPeLtp,
      fnoVwap: S.fnoVwap,
      fnoVwapVol: S.fnoVwapVol,
      fnoVwapPxVol: S.fnoVwapPxVol,
      engineStartTs: S.engineStartTs,
      warmupPhase: S.warmupPhase,
      _adoptionScore: S._adoptionScore,
      _failedBreakouts: S._failedBreakouts,
      _watchMode: S._watchMode,
      _watchModeEntryActive: S._watchModeEntryActive,
      _smartDisableTrendCont: S._smartDisableTrendCont,
      _smartDisableP1Early: S._smartDisableP1Early,
      _smartDisableBBPre: S._smartDisableBBPre,
      rsiPeak: S.rsiPeak,
      candidateAuditLog: S.candidateAuditLog,
      pendingEntry: S.pendingEntry,
      sameSideProfitLockUntil: S.sameSideProfitLockUntil,
      sideCooldown: S.sideCooldown,
      sideCooldownUntil: S.sideCooldownUntil,
      sideRejectState: S.sideRejectState,
      _sideLockCall: S._sideLockCall,
      _sideLockPut: S._sideLockPut,
      flatMarketLockUntil: S.flatMarketLockUntil,
      postFailLockUntil: S.postFailLockUntil,
      lastExitMeta: S.lastExitMeta,
      _entryConfirmState: S._entryConfirmState,
      _infraPendingSide: S._infraPendingSide,
      _pendingEntryScore: S._pendingEntryScore,
      exitPending: S.exitPending,
      slBufferUntil: S.slBufferUntil,
      dayTypeSince: S.dayTypeSince
    }
  };
}

function btRestoreStateSnapshot(savedState){
  S.index = savedState.index;
  S.dayType = savedState.dayType;
  S.candles = savedState.candles;
  S.candleCur = savedState.candleCur;
  S.ltp = savedState.ltp;
  S.fnoPos = savedState.fnoPos;
  S.cooldownUntil = savedState.cooldownUntil;
  S.consecLosses = savedState.consecLosses;
  S.realPnl = savedState.realPnl;
  var k = savedState.replaySensitiveKeys || {};
  Object.keys(k).forEach(function(key){ S[key] = k[key]; });
}

function btResetEngineStateForReplay(candles){
  S.candles = [];
  S.candleCur = null;
  if(typeof resetVwapState === 'function') resetVwapState();
  if(S.candidateAuditLog) S.candidateAuditLog.length = 0;
  S.fnoPos  = null;
  S.cooldownUntil = 0;
  S.consecLosses  = 0;
  S.realPnl = 0;
  S._watchMode = { active: false };
  S._watchModeEntryActive = false;
  S._smartDisableTrendCont = false;
  S._smartDisableP1Early = false;
  S._smartDisableBBPre = false;
  S.rsiPeak = 0;
  S.fnoCeLtp = 0;
  S.fnoPeLtp = 0;
  S.fnoStrike = null;
  S.fnoVwap        = 0;
  S.fnoVwapVol     = 0;
  S.fnoVwapPxVol   = 0;
  S.sessionOpen    = (candles && candles[0]) ? candles[0].o : null;
  S.dayHigh        = -Infinity;
  S.dayLow         =  Infinity;
  S.high           = -Infinity;
  S.low            =  Infinity;
  S.engineStartTs  = (candles && candles[0]) ? candles[0].t : btNowMs();
  S.warmupPhase    = 0;
  S._adoptionScore = 0;
  S._failedBreakouts = 0;
  S.dayType        = 'UNKNOWN';
  S.dayTypeReason  = '';
  S.dayTypeSince   = BT.replayTs || ((candles && candles[0]) ? candles[0].t : btNowMs());
  S.pendingEntry   = null;
  S.sameSideProfitLockUntil = { CALL:0, PUT:0 };
  S.sideCooldown   = { CALL:0, PUT:0 };
  S.sideCooldownUntil = { CALL:0, PUT:0 };
  S.sideRejectState = { CALL:null, PUT:null };
  S._sideLockCall  = 0;
  S._sideLockPut   = 0;
  S.flatMarketLockUntil = { CALL:0, PUT:0 };
  S.postFailLockUntil = { CALL:0, PUT:0 };
  S.lastExitMeta   = null;
  S._entryConfirmState = null;
  S._infraPendingSide = null;
  S._pendingEntryScore = 0;
  S.exitPending    = false;
  S.slBufferUntil  = 0;
}

var BT = {
  running:    false,
  paused:     false,
  queue:      [],       // candles waiting to be replayed
  pos:        null,     // open simulated position
  results:    [],       // completed trades this backtest run
  sessionLog: [],       // activity log entries
  tickDelay:  8,        // ms between ticks (8ms = ~125 candles/sec = ~10 min session in ~4.5s)
  _timer:     null,
  _candleIdx: 0,
  _allCandles:[],       // full day candle array
  _sessionSummaries: [],// cross-session aggregate
  _currentSession: null,// {date, index} being replayed

  // ── Cache constants ──────────────────────────────────────────
  CACHE_PREFIX:    'bt_candles_',
  CACHE_META_KEY:  'bt_cache_meta',
  MAX_CACHED_DAYS: 60,

  // ── Option pricing ───────────────────────────────────────────
  BASE_IV:  0.16,       // 16% baseline annualised IV
  RISK_FREE: 0.065,     // 6.5% risk-free rate (India 91-day T-bill approx)
};

// ═══════════════════════════════════════════════════════════════
// BLACK-SCHOLES OPTION PRICING
// ═══════════════════════════════════════════════════════════════

function btNormCDF(x){
  // Abramowitz & Stegun approximation — accurate to 7 decimal places
  var a1= 0.319381530, a2=-0.356563782, a3= 1.781477937,
      a4=-1.821255978, a5= 1.330274429, p = 0.2316419;
  var sign = x < 0 ? -1 : 1;
  x = Math.abs(x);
  var t = 1 / (1 + p * x);
  var poly = t*(a1 + t*(a2 + t*(a3 + t*(a4 + t*a5))));
  var n = 1 - (1/Math.sqrt(2*Math.PI)) * Math.exp(-0.5*x*x) * poly;
  return sign === 1 ? n : 1 - n;
}

function btBlackScholes(spot, strike, T, r, sigma, type){
  // T in years. Returns option premium in index points.
  if(T <= 0) T = 1/(252*6.25*120); // minimum: 1 tick
  var d1 = (Math.log(spot/strike) + (r + 0.5*sigma*sigma)*T) / (sigma*Math.sqrt(T));
  var d2 = d1 - sigma * Math.sqrt(T);
  if(type === 'CE'){
    return spot*btNormCDF(d1) - strike*Math.exp(-r*T)*btNormCDF(d2);
  } else {
    return strike*Math.exp(-r*T)*btNormCDF(-d2) - spot*btNormCDF(-d1);
  }
}

function btGetIV(dayType){
  // Scale IV based on day type
  switch(dayType){
    case 'VOLATILE_EXPIRY_DAY': return BT.BASE_IV * 1.45;
    case 'GAP_TREND_DAY':       return BT.BASE_IV * 1.20;
    case 'TREND_DAY':           return BT.BASE_IV * 1.00;
    case 'FAKE_BREAKOUT_DAY':   return BT.BASE_IV * 1.15;
    case 'SIDEWAYS_DAY':        return BT.BASE_IV * 0.85;
    default:                    return BT.BASE_IV;
  }
}

function btOptionPremium(spot, type, expiryEpochMs, candleEpochMs, dayType){
  var idx    = S.index;
  var cfg    = IDX[idx] || IDX.NIFTY;
  var strike = Math.round(spot / cfg.strike_interval) * cfg.strike_interval;
  var sigma  = btGetIV(dayType);
  // T = calendar days to expiry / 365 (use calendar, not trading days, for options)
  var msToExpiry = Math.max(0, expiryEpochMs - candleEpochMs);
  var T = msToExpiry / (365 * 24 * 3600 * 1000);
  var prem = btBlackScholes(spot, strike, T, BT.RISK_FREE, sigma, type);
  // Deterministic bid-ask spread by premium bucket and regime.
  var spread = prem * btDeterministicSpreadPct(prem, dayType);
  if(type === 'CE') prem += spread;   // buyer pays spread
  else              prem += spread;
  return Math.max(2, +prem.toFixed(2));
}

// ═══════════════════════════════════════════════════════════════
// CACHE — localStorage with LRU metadata
// ═══════════════════════════════════════════════════════════════

function btCacheKey(index, date){ return BT.CACHE_PREFIX + index + '_' + date; }

function btGetCacheMeta(){
  try{ return JSON.parse(localStorage.getItem(BT.CACHE_META_KEY) || '{}'); }
  catch(e){ return {}; }
}
function btSaveCacheMeta(meta){
  try{ localStorage.setItem(BT.CACHE_META_KEY, JSON.stringify(meta)); }catch(e){}
}

function btCacheGet(index, date){
  var key = btCacheKey(index, date);
  try{
    var raw = localStorage.getItem(key);
    if(!raw) return null;
    // Update LRU timestamp
    var meta = btGetCacheMeta();
    if(meta[key]) meta[key].lastUsed = Date.now();
    btSaveCacheMeta(meta);
    return JSON.parse(raw);
  }catch(e){ return null; }
}

function btCacheSet(index, date, candles){
  var key  = btCacheKey(index, date);
  var meta = btGetCacheMeta();

  // Evict oldest if over limit
  var keys = Object.keys(meta).filter(function(k){ return k.startsWith(BT.CACHE_PREFIX); });
  if(keys.length >= BT.MAX_CACHED_DAYS){
    keys.sort(function(a,b){ return (meta[a].lastUsed||0)-(meta[b].lastUsed||0); });
    var evict = keys[0];
    try{ localStorage.removeItem(evict); }catch(e){}
    delete meta[evict];
  }

  try{
    localStorage.setItem(key, JSON.stringify(candles));
    meta[key] = { index: index, date: date, count: candles.length, lastUsed: Date.now(), cachedAt: Date.now() };
    btSaveCacheMeta(meta);
    return true;
  }catch(e){
    // Storage full — evict more aggressively
    keys.slice(0,3).forEach(function(k){
      try{ localStorage.removeItem(k); delete meta[k]; }catch(e2){}
    });
    btSaveCacheMeta(meta);
    try{ localStorage.setItem(key, JSON.stringify(candles)); }catch(e2){}
    return false;
  }
}

function btGetCachedDates(index){
  var meta = btGetCacheMeta();
  return Object.values(meta)
    .filter(function(m){ return m.index === index; })
    .sort(function(a,b){ return b.date.localeCompare(a.date); });
}

function btClearCache(index, date){
  if(date){
    var key = btCacheKey(index, date);
    try{ localStorage.removeItem(key); }catch(e){}
    var meta = btGetCacheMeta();
    delete meta[key];
    btSaveCacheMeta(meta);
  } else {
    // Clear all for this index
    var meta = btGetCacheMeta();
    Object.keys(meta).filter(function(k){ return !index || meta[k].index === index; })
      .forEach(function(k){
        try{ localStorage.removeItem(k); }catch(e){}
        delete meta[k];
      });
    btSaveCacheMeta(meta);
  }
  btRefreshCachedDatesList();
}

// ═══════════════════════════════════════════════════════════════
// DATA FETCH
// ═══════════════════════════════════════════════════════════════

async function btFetchDay(index, date){
  // date: 'YYYY-MM-DD'
  // Returns array of candle objects or null on failure

  // Check cache first
  var cached = btCacheGet(index, date);
  if(cached && cached.length > 5){
    btLog('📦 Cache hit: '+index+' '+date+' ('+cached.length+' candles)');
    return cached;
  }

  var token = S.token;
  if(!token || token === 'DEMO'){
    btLog('⛔ Token required to fetch historical data. Enter your Groww token first.');
    return null;
  }

  var cfg  = IDX[index] || IDX.NIFTY;
  var exch = cfg.exch;
  var startTime = date + ' 09:00:00';
  var endTime   = date + ' 15:35:00';
  var interval  = 1; // 1-minute candles (Groww historical API requires integer minutes)

  var params = [
    'exchange='+exch,
    'segment=CASH',
    'trading_symbol='+index,
    'start_time='+encodeURIComponent(startTime),
    'end_time='+encodeURIComponent(endTime),
    'interval_in_minutes='+interval
  ].join('&');

  btLog('⏳ Fetching '+index+' candles for '+date+'...');

  try{
    var resp = await fetchWithTimeout('/api/v1/historical/candle/range?'+params,{
      headers:{
        'Authorization':'Bearer '+token,
        'X-API-VERSION':'1.0',
        'Accept':'application/json'
      }
    }, 20000);

    if(!resp.ok){
      var errBody = '';
      try { errBody = await resp.text(); } catch(e){}
      var NSE_2026_HOLIDAYS = ['2026-01-26','2026-03-03','2026-03-26','2026-03-31','2026-04-03','2026-04-14','2026-05-01','2026-05-28','2026-06-26','2026-08-15','2026-10-02','2026-10-21','2026-11-04','2026-12-25'];
      var isHoliday = NSE_2026_HOLIDAYS.indexOf(date) > -1;
      var dow = new Date(date+'T00:00:00Z').getUTCDay();
      var isWeekend = (dow === 0 || dow === 6);
      if(isHoliday)      btLog('⚠ HTTP '+resp.status+' for '+date+' — NSE holiday');
      else if(isWeekend) btLog('⚠ HTTP '+resp.status+' for '+date+' — weekend');
      else               btLog('⚠ HTTP '+resp.status+' for '+date+' — API error: '+(errBody||'(no body)').slice(0,200));
      return null;
    }

    var data    = await resp.json();
    var candles = data.payload && data.payload.candles;

    if(!candles || candles.length < 5){
      btLog('⚠ No candles for '+date+' ('+index+') — market holiday or no data');
      return null;
    }

    candles.sort(function(a,b){ return a[0]-b[0]; });
    var parsed = candles.map(function(c){
      return {
        o: +c[1], h: +c[2], l: +c[3], c: +c[4],
        v: +c[5] || 400000,
        t: c[0] * 1000,   // epoch ms
        historical: false  // these ARE live candles for that day
      };
    }).filter(function(c){
      return c.o > 0 && c.h >= c.o && c.l <= c.o && c.c > 0;
    });

    if(parsed.length < 5){
      btLog('⚠ Too few valid candles ('+parsed.length+') for '+date);
      return null;
    }

    // Cache it
    btCacheSet(index, date, parsed);
    btLog('✅ Fetched & cached: '+parsed.length+' candles for '+index+' '+date);
    btRefreshCachedDatesList();
    return parsed;

  }catch(e){
    btLog('⚠ Fetch error for '+date+': '+e.message);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// EXPIRY DATE CALCULATION FOR A GIVEN DATE
// ═══════════════════════════════════════════════════════════════

function btGetExpiryForDate(index, dateStr){
  // dateStr: 'YYYY-MM-DD'
  // Returns expiry date as epoch ms (end of expiry day)
  var cfg = IDX[index] || IDX.NIFTY;
  var parts = dateStr.split('-');
  var d = new Date(Date.UTC(+parts[0], +parts[1]-1, +parts[2], 10, 0, 0)); // 10:00 UTC = 15:30 IST
  var dayOfWeek = d.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  var expiryDay = cfg.expiry_day; // NIFTY=4(Thu), BANKNIFTY=3(Wed)

  // BANKNIFTY: monthly expiry last Thursday of month
  // For simplicity: use weekly expiry (Wednesday for BANKNIFTY, Thursday for NIFTY)
  var daysToExpiry = (expiryDay - dayOfWeek + 7) % 7;
  if(daysToExpiry === 0) daysToExpiry = 7; // already on expiry day → next week

  var expDate = new Date(d.getTime() + daysToExpiry * 24 * 3600 * 1000);
  // Set to 15:30 IST = 10:00 UTC
  expDate.setUTCHours(10, 0, 0, 0);
  return expDate.getTime();
}

// ═══════════════════════════════════════════════════════════════
// SIMULATED ORDER EXECUTION
// ═══════════════════════════════════════════════════════════════

function btExecOrder(type, candle, premium, lots, source, dayType, expiryEpochMs){
  var cfg      = IDX[S.index] || IDX.NIFTY;
  var qty      = lots * cfg.lot;
  var cost     = premium * qty * 0.0005; // simplified brokerage/STT ≈ 0.05%
  cost = Math.max(cost, 20);             // minimum ₹20

  BT.pos = {
    type:         type,
    entryPrice:   premium,
    entryCandle:  candle,
    entryIndex:   candle.c,
    lots:         lots,
    qty:          qty,
    source:       source,
    dayType:      dayType,
    expiryMs:     expiryEpochMs,
    entryCost:    cost,
    mfe:          0,   // max favourable excursion (premium)
    mae:          0,   // max adverse excursion (premium)
    entryTime:    new Date(candle.t).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}),
  };

  btLog('📐 BT '+type+' ENTRY | '+source+' | ₹'+premium.toFixed(2)+' × '+qty+
        ' | Index ₹'+candle.c.toFixed(0)+' | DayType:'+dayType);
}

function btExitOrder(candle, reason, quality){
  if(!BT.pos) return;
  var p    = BT.pos;
  var cfg  = IDX[S.index] || IDX.NIFTY;
  var exitPrem = btOptionPremium(
    candle.c,
    p.type === 'CALL' ? 'CE' : 'PE',
    p.expiryMs,
    candle.t,
    S.dayType
  );
  var gross     = (exitPrem - p.entryPrice) * p.qty;
  var exitCost  = exitPrem * p.qty * 0.0005;
  exitCost      = Math.max(exitCost, 20);
  var rtCost    = p.entryCost + exitCost;
  var net       = gross - rtCost;
  var holdSec   = Math.round((candle.t - p.entryCandle.t) / 1000);
  var exitTime  = new Date(candle.t).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});

  var trade = {
    date:         BT._currentSession ? BT._currentSession.date : '?',
    entryTime:    p.entryTime,
    exitTime:     exitTime,
    type:         p.type,
    source:       p.source,
    lots:         p.lots,
    gross:        +gross.toFixed(2),
    entryCost:    +p.entryCost.toFixed(2),
    exitCost:     +exitCost.toFixed(2),
    rtCost:       +rtCost.toFixed(2),
    net:          +net.toFixed(2),
    result:       net > 0 ? 'WIN' : 'LOSS',
    holdSec:      holdSec,
    mfe:          +p.mfe.toFixed(2),
    mae:          +p.mae.toFixed(2),
    exitReason:   reason,
    exitQuality:  quality,
    dayType:      p.dayType,
    entryPrem:    +p.entryPrice.toFixed(2),
    exitPrem:     +exitPrem.toFixed(2),
    indexEntry:   Math.round(p.entryIndex),
    indexExit:    Math.round(candle.c),
  };

  BT.results.push(trade);
  btLog((net > 0 ? '✅' : '❌')+' BT EXIT | '+reason+
        ' | P&L ₹'+net.toFixed(0)+' | '+p.entryTime+'→'+exitTime+' ('+holdSec+'s)');
  BT.pos = null;

  btRenderResults();
}

// ═══════════════════════════════════════════════════════════════
// POSITION MANAGEMENT — called each tick during replay
// ═══════════════════════════════════════════════════════════════

function btUpdatePosition(candle, expiryMs){
  if(!BT.pos) return;
  var p    = BT.pos;
  var curPrem = btOptionPremium(
    candle.c,
    p.type === 'CALL' ? 'CE' : 'PE',
    expiryMs,
    candle.t,
    S.dayType
  );

  // Update MFE/MAE
  var premChange = curPrem - p.entryPrice;
  if(premChange > p.mfe) p.mfe = premChange;
  if(premChange < p.mae) p.mae = premChange;

  // Premium SL: 20% of entry premium
  var premSLThresh = p.entryPrice * 0.80; // if curPrem drops to 80% of entry → exit
  if(curPrem <= premSLThresh){
    btExitOrder(candle, 'Premium SL 20%', 'SL_FAST_FAIL');
    return;
  }

  // Index SL: based on ATR at entry
  var idxMove = candle.c - p.indexEntry; // positive = index went up
  var slPts   = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY') ? 330 : 250;
  if(p.type === 'PUT' && idxMove > slPts){  // PUT: index rallied against
    btExitOrder(candle, 'INDEX SL +'+slPts+'pts', 'SL_FAIL');
    return;
  }
  if(p.type === 'CALL' && idxMove < -slPts){ // CALL: index dropped against
    btExitOrder(candle, 'INDEX SL -'+slPts+'pts', 'SL_FAIL');
    return;
  }

  // Profit target: +2R (approximately 40% premium gain for standard entry)
  var target2R = p.entryPrice * 1.40;
  if(curPrem >= target2R){
    btExitOrder(candle, 'Profit target +2R (₹'+curPrem.toFixed(0)+')', 'PROFIT_TARGET');
    return;
  }

  // End of session (15:25 IST)
  var candleIST = new Date(candle.t + 5.5*3600*1000);
  if(candleIST.getUTCHours() >= 9 && candleIST.getUTCMinutes() >= 55 &&
     candleIST.getUTCHours() >= 9){
    // Check if 15:25 or later
    var istH = candleIST.getUTCHours();
    var istM = candleIST.getUTCMinutes();
    if(istH > 15 || (istH === 15 && istM >= 25)){
      btExitOrder(candle, 'Session end 15:25 IST', 'SESSION_END');
      return;
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// REPLAY LOOP — feed candles through computeFnoSig
// ═══════════════════════════════════════════════════════════════

async function btStartReplay(index, date, candles){
  BT.running    = true;
  BT.paused     = false;
  BT.pos        = null;
  BT._candleIdx = 0;
  BT._allCandles= candles;
  BT._currentSession = { index: index, date: date };
  // v68.10: seed replayTs with first candle's timestamp so any audit row emitted
  // during btStartReplay setup (before the first stepCandle) gets stamped with
  // market time instead of wall-clock. stepCandle then advances it per-candle.
  BT.replayTs   = (candles && candles[0] && +candles[0].t) || 0;

  var expiryMs = btGetExpiryForDate(index, date);

  // Save original runtime state — we restore after backtest.
  var savedState = btCreateStateSnapshot();

  btInstallReplayClock();
  btSetDataIsolation(true);

  // Set up S for replay
  S.index = index;
  btResetEngineStateForReplay(candles);

  btLog('▶ BACKTEST START | '+index+' | '+date+' | '+candles.length+' candles');
  btUpdateRunBtn('⏸ Pause', true);
  btUpdateProgress(0, candles.length);

  // Feed candles one by one
  function stepCandle(){
    if(!BT.running){ btFinishReplay(savedState); return; }
    if(BT.paused){ BT._timer = setTimeout(stepCandle, 100); return; }
    if(BT._candleIdx >= BT._allCandles.length){
      // Exit any open position at session end
      if(BT.pos){
        btExitOrder(BT._allCandles[BT._allCandles.length-1], 'Session end', 'SESSION_END');
      }
      btFinishReplay(savedState);
      return;
    }

    var candle = BT._allCandles[BT._candleIdx];
    BT._candleIdx++;
    // v68.10: stamp replay time so logCandidateAudit can render the actual candle
    // timestamp instead of wall-clock export time (which collapses to a 1-second window).
    BT.replayTs = (candle && +candle.t) || 0;

    // Update progress
    btUpdateProgress(BT._candleIdx, BT._allCandles.length);

    // Set index LTP from candle close
    S.ltp = candle.c;

    // Add candle to S.candles (mark as non-historical — it's the "live" day)
    S.candles.push(candle);

    // Keep candle buffer at 200 max
    if(S.candles.length > 220) S.candles.shift();

    // Compute option prices for this candle
    var spotClose = candle.c;
    var cfg       = IDX[index] || IDX.NIFTY;
    var atmStrike = Math.round(spotClose / cfg.strike_interval) * cfg.strike_interval;
    S.fnoStrike   = atmStrike;
    S.fnoCeLtp    = btOptionPremium(spotClose, 'CE', expiryMs, candle.t, S.dayType);
    S.fnoPeLtp    = btOptionPremium(spotClose, 'PE', expiryMs, candle.t, S.dayType);
    // v68.10 — write canonical names the classifier reads (was open/high/low; classifier reads sessionOpen/dayHigh/dayLow)
    S.open        = BT._allCandles[0].o;
    S.sessionOpen = BT._allCandles[0].o;
    if(candle.h > S.dayHigh) S.dayHigh = candle.h;
    if(candle.l < S.dayLow)  S.dayLow  = candle.l;
    S.high = S.dayHigh; S.low = S.dayLow;
    // v68.10 — incremental VWAP (live mode accumulates per tick; backtest must too)
    var _tp = (candle.h + candle.l + candle.c) / 3;
    var _v  = candle.v || 1;
    S.fnoVwapPxVol = (S.fnoVwapPxVol || 0) + _tp * _v;
    S.fnoVwapVol   = (S.fnoVwapVol   || 0) + _v;
    S.fnoVwap      = S.fnoVwapPxVol / S.fnoVwapVol;

    // Only evaluate signals after 20+ candles (RSI warmup)
    if(S.candles.length >= 20){
      // Update open position first
      if(BT.pos) btUpdatePosition(candle, expiryMs);

      // Only look for new entries if no position open and not in cooldown
      if(!BT.pos && btNowMs() >= S.cooldownUntil){
        try{
          // v68.10: same applies to appendIntradayVwap — backtest never called it,
          // so vwap cache (S.vwapState.value, read by getContPermission via
          // vwapIntraday()) froze at minute-1 morning value all session, breaking
          // aboveVwap/belowVwap and the entire perm-gate VWAP_OR_PERSISTENCE check.
          if(typeof appendIntradayVwap === 'function') appendIntradayVwap(candle);
          // v68.9: live engTick() runs detectDayType+applyDynamicMode every tick;
          // backtest bypasses engTick so we must call them here, otherwise S.dayType
          // stays UNKNOWN for the entire session and every behavior-keyed gate fails.
          if(typeof detectDayType === 'function') detectDayType();
          if(typeof applyDynamicMode === 'function') applyDynamicMode(S.dayType);
          var sig = computeFnoSig();
          if(sig && (sig.sig === 'CALL' || sig.sig === 'PUT')){
            var type  = sig.sig;
            var prem  = type === 'CALL' ? S.fnoCeLtp : S.fnoPeLtp;
            var lots  = 1; // conservative: 1 lot for backtest
            // Only take PREMIUM quality entries to filter noise
            // (score check embedded in computeFnoSig already)
            btExecOrder(type, candle, prem, lots, S.fnoEntrySrc || 'ALGO', S.dayType, expiryMs);
          }
        }catch(e){
          // computeFnoSig can throw on edge cases — ignore in backtest
        }
      }
    }

    BT._timer = setTimeout(stepCandle, BT.tickDelay);
  }

  BT._timer = setTimeout(stepCandle, BT.tickDelay);
}

function btFinishReplay(savedState){
  BT.running = false;
  BT.paused  = false;
  clearTimeout(BT._timer);
  // v68.10: clear replayTs so any audit row emitted after backtest ends (e.g., from
  // live UI interactions in the same browser session) falls back to wall-clock
  // instead of inheriting the last replay candle's timestamp.
  BT.replayTs = 0;

  // Restore runtime state and wall-clock behavior
  btRestoreStateSnapshot(savedState);
  btRestoreReplayClock();
  btSetDataIsolation(false);

  btUpdateRunBtn('▶ Run Backtest', false);
  btUpdateProgress(BT._allCandles.length, BT._allCandles.length);
  btRenderResults();
  btRenderSummary();
  btLog('■ BACKTEST COMPLETE | '+BT.results.length+' trades');
}

// ═══════════════════════════════════════════════════════════════
// UI HELPERS
// ═══════════════════════════════════════════════════════════════

function btLog(msg){
  BT.sessionLog.unshift('['+btNowISTLabel()+'] '+msg);
  if(BT.sessionLog.length > 200) BT.sessionLog.pop();
  var el = document.getElementById('bt-log');
  if(el) el.innerHTML = BT.sessionLog.slice(0,40).map(function(l){
    var cls = l.indexOf('✅')>=0||l.indexOf('▶')>=0 ? 'btlog-ok'
            : l.indexOf('❌')>=0||l.indexOf('⛔')>=0||l.indexOf('⚠')>=0 ? 'btlog-err'
            : 'btlog-info';
    return '<div class="'+cls+'">'+l.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+'</div>';
  }).join('');
}

function btUpdateRunBtn(text, running){
  var btn = document.getElementById('bt-run-btn');
  if(btn){ btn.textContent = text; btn.disabled = false; }
  var pauseBtn = document.getElementById('bt-pause-btn');
  if(pauseBtn) pauseBtn.style.display = running ? 'inline-block' : 'none';
}

function btUpdateProgress(current, total){
  var bar = document.getElementById('bt-progress-bar');
  var lbl = document.getElementById('bt-progress-lbl');
  var pct = total > 0 ? Math.round(current/total*100) : 0;
  if(bar) bar.style.width = pct+'%';
  if(lbl) lbl.textContent = current+' / '+total+' candles ('+pct+'%)';
}

function btRenderResults(){
  var el = document.getElementById('bt-trades-table');
  if(!el) return;
  if(!BT.results.length){
    el.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--text3);padding:12px">No trades yet</td></tr>';
    return;
  }
  el.innerHTML = BT.results.slice().reverse().map(function(t){
    var win  = t.result === 'WIN';
    var netCls = win ? 'color:#00d4aa' : 'color:#ff4466';
    return '<tr>'+
      '<td>'+t.date+'</td>'+
      '<td>'+t.entryTime+'</td>'+
      '<td style="font-weight:700;color:'+(t.type==='CALL'?'#00d4aa':'#ff8c42')+'">'+t.type+'</td>'+
      '<td>'+t.source+'</td>'+
      '<td>'+t.dayType+'</td>'+
      '<td>₹'+t.entryPrem+'</td>'+
      '<td>₹'+t.exitPrem+'</td>'+
      '<td style="'+netCls+';font-weight:700">'+(t.net>=0?'+':'')+'₹'+t.net.toFixed(0)+'</td>'+
      '<td>'+t.holdSec+'s</td>'+
      '<td style="font-size:10px;color:var(--text3)">'+t.exitReason+'</td>'+
    '</tr>';
  }).join('');
}

function btRenderSummary(){
  var el = document.getElementById('bt-summary');
  if(!el || !BT.results.length) return;

  var wins   = BT.results.filter(function(t){ return t.result === 'WIN'; });
  var losses = BT.results.filter(function(t){ return t.result === 'LOSS'; });
  var totalNet = BT.results.reduce(function(a,t){ return a+t.net; }, 0);
  var avgWin   = wins.length   ? wins.reduce(function(a,t){ return a+t.net; },0)/wins.length : 0;
  var avgLoss  = losses.length ? losses.reduce(function(a,t){ return a+t.net; },0)/losses.length : 0;
  var winRate  = BT.results.length ? Math.round(wins.length/BT.results.length*100) : 0;
  var profitFactor = avgLoss !== 0 ? Math.abs(avgWin / avgLoss) : 0;
  var avgHold  = BT.results.length ? Math.round(BT.results.reduce(function(a,t){ return a+t.holdSec; },0)/BT.results.length) : 0;

  var netCls = totalNet >= 0 ? 'color:#00d4aa' : 'color:#ff4466';
  el.innerHTML =
    '<div class="bt-stat"><div class="bt-stat-lbl">Total P&L</div>'+
    '<div class="bt-stat-val" style="'+netCls+'">'+(totalNet>=0?'+':'')+'₹'+totalNet.toFixed(0)+'</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Trades</div>'+
    '<div class="bt-stat-val">'+BT.results.length+'</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Win Rate</div>'+
    '<div class="bt-stat-val">'+winRate+'%</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Avg Win</div>'+
    '<div class="bt-stat-val" style="color:#00d4aa">₹'+avgWin.toFixed(0)+'</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Avg Loss</div>'+
    '<div class="bt-stat-val" style="color:#ff4466">₹'+avgLoss.toFixed(0)+'</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Profit Factor</div>'+
    '<div class="bt-stat-val">'+profitFactor.toFixed(2)+'x</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Avg Hold</div>'+
    '<div class="bt-stat-val">'+avgHold+'s</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Wins</div>'+
    '<div class="bt-stat-val" style="color:#00d4aa">'+wins.length+'</div></div>'+
    '<div class="bt-stat"><div class="bt-stat-lbl">Losses</div>'+
    '<div class="bt-stat-val" style="color:#ff4466">'+losses.length+'</div></div>';
}

function btRefreshCachedDatesList(){
  var el = document.getElementById('bt-cached-dates');
  if(!el) return;
  var idx   = (document.getElementById('bt-index-sel') || {}).value || 'BANKNIFTY';
  var dates = btGetCachedDates(idx);
  if(!dates.length){
    el.innerHTML = '<div style="color:var(--text3);font-size:11px">No cached data yet</div>';
    return;
  }
  el.innerHTML = dates.map(function(m){
    var dt = m.date;
    return '<div class="bt-cache-row">'+
      '<span class="bt-cache-date">'+dt+'</span>'+
      '<span class="bt-cache-cnt">'+m.count+' candles</span>'+
      '<button class="bt-cache-use" data-action="btSelectCachedDate" data-arg="'+dt+'">Use</button>'+
      '<button class="bt-cache-del" data-action="btClearCachedDate" data-idx="'+idx+'" data-arg="'+dt+'">✕</button>'+
    '</div>';
  }).join('');
}

function btSelectDate(date){
  var el = document.getElementById('bt-date-input');
  if(el) el.value = date;
}

// ═══════════════════════════════════════════════════════════════
// EXPORT RESULTS AS CSV
// ═══════════════════════════════════════════════════════════════

function btExportCSV(){
  if(!BT.results.length){ alert('No results to export'); return; }
  var hdr = 'Date,EntryTime,ExitTime,Type,Source,DayType,Lots,EntryPrem,ExitPrem,GrossPnL,RoundTripCost,NetPnL,Result,HoldSec,MFE,MAE,ExitReason,IndexEntry,IndexExit';
  var rows = BT.results.map(function(t){
    return [t.date,t.entryTime,t.exitTime,t.type,t.source,t.dayType,t.lots,
            t.entryPrem,t.exitPrem,t.gross,t.rtCost,t.net,t.result,t.holdSec,
            t.mfe,t.mae,'"'+t.exitReason+'"',t.indexEntry,t.indexExit].join(',');
  });
  var csv  = [hdr].concat(rows).join('\n');
  var blob = new Blob([csv], {type:'text/csv'});
  var url  = URL.createObjectURL(blob);
  var a    = document.createElement('a');
  a.href   = url;
  a.download = 'backtest_results_'+btGetISTDateKey()+'.csv';
  a.click();
  URL.revokeObjectURL(url);
}

// ═══════════════════════════════════════════════════════════════
// MAIN ENTRY POINTS — called from HTML buttons
// ═══════════════════════════════════════════════════════════════

async function btRunBacktest(){
  if(BT.running){ btLog('⚠ Backtest already running'); return; }

  var idx  = (document.getElementById('bt-index-sel') || {}).value || 'BANKNIFTY';
  var date = (document.getElementById('bt-date-input') || {}).value || '';

  if(!date){
    btLog('⛔ Select a date first');
    return;
  }

  // Reset results for this run
  BT.results    = [];
  BT.sessionLog = [];
  btRenderResults();
  var sumEl = document.getElementById('bt-summary');
  if(sumEl) sumEl.innerHTML = '';
  var btn = document.getElementById('bt-run-btn');
  if(btn){ btn.disabled = true; btn.textContent = '⏳ Loading...'; }

  var candles = await btFetchDay(idx, date);
  if(!candles || !candles.length){
    btUpdateRunBtn('▶ Run Backtest', false);
    return;
  }

  await btStartReplay(idx, date, candles);
}

function btPauseResume(){
  if(!BT.running) return;
  BT.paused = !BT.paused;
  var btn = document.getElementById('bt-pause-btn');
  if(btn) btn.textContent = BT.paused ? '▶ Resume' : '⏸ Pause';
  btLog(BT.paused ? '⏸ Paused' : '▶ Resumed');
}

function btStop(){
  if(!BT.running) return;
  BT.running = false;
  clearTimeout(BT._timer);
  btRestoreReplayClock();
  btSetDataIsolation(false);
  btLog('■ Stopped by user');
  btUpdateRunBtn('▶ Run Backtest', false);
}

function btSpeedChange(val){
  // val: 1=slow(50ms), 2=normal(8ms), 3=fast(2ms), 4=ultra(0ms)
  var delays = [50, 8, 2, 0];
  BT.tickDelay = delays[Math.min(+val-1, 3)] || 8;
  var labels = ['🐢 Slow','▶ Normal','⚡ Fast','🚀 Ultra'];
  var lbl = document.getElementById('bt-speed-lbl');
  if(lbl) lbl.textContent = labels[Math.min(+val-1, 3)];
}

function btOnIndexChange(){
  btRefreshCachedDatesList();
}

// ═══════════════════════════════════════════════════════════════
// MULTI-DATE BATCH BACKTEST
// ═══════════════════════════════════════════════════════════════

async function btRunBatch(){
  if(BT.running){ btLog('⚠ Backtest already running'); return; }

  var idx       = (document.getElementById('bt-index-sel') || {}).value || 'BANKNIFTY';
  var dateFrom  = (document.getElementById('bt-date-from') || {}).value || '';
  var dateTo    = (document.getElementById('bt-date-to')   || {}).value || '';

  if(!dateFrom || !dateTo){
    btLog('⛔ Select From and To dates for batch run');
    return;
  }

  // Build list of trading days between dates
  var days = [];
  var cur  = new Date(dateFrom+'T00:00:00Z');
  var end  = new Date(dateTo+'T00:00:00Z');
  while(cur <= end){
    var dow = cur.getUTCDay();
    if(dow !== 0 && dow !== 6){ // skip weekends
      days.push(cur.toISOString().slice(0,10));
    }
    cur.setUTCDate(cur.getUTCDate()+1);
  }

  if(!days.length){ btLog('⛔ No trading days in range'); return; }
  if(days.length > 30){ btLog('⚠ Capped at 30 days for batch run'); days = days.slice(-30); }

  BT.results = [];
  BT.sessionLog = [];
  btRenderResults();
  var sumEl = document.getElementById('bt-summary');
  if(sumEl) sumEl.innerHTML = '';
  btLog('📅 Batch: '+days.length+' days | '+idx+' | '+dateFrom+' → '+dateTo);

  for(var i=0; i<days.length; i++){
    if(!BT.running && i > 0) break; // stopped
    var date    = days[i];
    var candles = await btFetchDay(idx, date);
    if(!candles){ btLog('  ⏭ '+date+' skipped (no data)'); continue; }
    BT.running = true;
    await new Promise(function(resolve){
      // wrap replay in a promise so batch waits for each session
      var origFinish = btFinishReplay;
      btFinishReplay = function(savedState){
        origFinish(savedState);
        btFinishReplay = origFinish;
        resolve();
      };
      btStartReplay(idx, date, candles);
    });
    // Small delay between sessions
    await new Promise(function(r){ setTimeout(r, 200); });
  }

  btLog('✅ Batch complete: '+BT.results.length+' total trades across '+days.length+' days');
  btRenderResults();
  btRenderSummary();
}

// Auto-initialise when DOM ready
document.addEventListener('DOMContentLoaded', function(){
  btRefreshCachedDatesList();
});
