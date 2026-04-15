
// v75.2 self-contained runtime guard banner
console.log("🔥 UI SELF-CONTAINED v75.6.2 loaded");

// Critical helpers restored early so live tick/render paths never depend on legacy globals.
if (typeof globalThis.adx !== 'function') {
  globalThis.adx = function adx(candles, n){
    n = n || 14;
    if(!Array.isArray(candles) || candles.length < n + 2) return null;
    var cs = candles.slice(-(n+2));
    var plusDM = [], minusDM = [], trArr = [];
    for(var i=1;i<cs.length;i++){
      var prev = cs[i-1] || {}, cur = cs[i] || {};
      var upMove   = (+cur.h || 0) - (+prev.h || 0);
      var downMove = (+prev.l || 0) - (+cur.l || 0);
      plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
      minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
      var high = +cur.h || 0, low = +cur.l || 0, prevClose = +prev.c || 0;
      trArr.push(Math.max(high-low, Math.abs(high-prevClose), Math.abs(low-prevClose)));
    }
    function wilderSmooth(arr, n){
      if(!arr.length || arr.length < n) return [];
      var s = arr.slice(0,n).reduce(function(a,b){ return a + b; }, 0);
      var res = [s];
      for(var i=n;i<arr.length;i++){
        s = s - s/n + arr[i];
        res.push(s);
      }
      return res;
    }
    var sTR = wilderSmooth(trArr, n);
    var sPDM = wilderSmooth(plusDM, n);
    var sMDM = wilderSmooth(minusDM, n);
    var dxArr = [];
    for(var i=0;i<sTR.length;i++){
      if(!sTR[i]) continue;
      var pDI = 100 * sPDM[i] / sTR[i];
      var mDI = 100 * sMDM[i] / sTR[i];
      var sum = pDI + mDI;
      dxArr.push(sum > 0 ? 100 * Math.abs(pDI - mDI) / sum : 0);
    }
    if(dxArr.length < n) return null;
    return +(dxArr.slice(-n).reduce(function(a,b){ return a + b; }, 0) / n).toFixed(2);
  };
}

if (typeof globalThis.renderFnoInds !== 'function') {
  globalThis.renderFnoInds = function renderFnoIndsFallback(){
    try {
      if(typeof S === 'undefined' || !S || !Array.isArray(S.candles)) return;
      var allCandles = S.candles.concat(S.candleCur ? [S.candleCur] : []);
      var cPrices = allCandles.map(function(c){ return c && c.c; }).filter(function(v){ return v != null; });
      var rsiSnap = (S && S._rsiSnapshot) || {};
      var r9 = (rsiSnap.r9Live !== null && rsiSnap.r9Live !== undefined)
        ? rsiSnap.r9Live
        : ((typeof rsi === 'function' && cPrices.length >= 10) ? rsi(cPrices, 9) : null);
      var e9 = (typeof ema === 'function' && cPrices.length >= 9) ? ema(cPrices, 9) : null;
      var e20 = (typeof ema === 'function' && cPrices.length >= 20) ? ema(cPrices, 20) : null;
      var adxVal = (typeof globalThis.adx === 'function') ? globalThis.adx(allCandles, 14) : null;
      var setText = (typeof t === 'function') ? t : function(id, val){ var el=document.getElementById(id); if(el) el.textContent = val; };
      setText('fno-rsi-val', r9 != null ? String(r9) : '--');
      setText('fno-ema9-val', e9 != null ? '₹'+e9 : '--');
      setText('fno-ema20-val', e20 != null ? '₹'+e20 : '--');
      setText('fno-adx-val', adxVal != null ? String(adxVal) : '--');
    } catch (err) {
      console.error('renderFnoInds fallback failed:', err);
    }
  };
}


if (typeof globalThis.getHigherTimeframeStrength !== 'function') {
  globalThis.getHigherTimeframeStrength = function getHigherTimeframeStrengthFallback(){
    return 1;
  };
}

if (typeof globalThis.renderCashInds !== 'function') {
  globalThis.renderCashInds = function renderCashIndsFallback(){
    try {
      var setText = (typeof t === 'function') ? t : function(id, val){ var el=document.getElementById(id); if(el) el.textContent = val; };
      var price = (typeof S !== 'undefined' && S && isFinite(S.ltp)) ? (+S.ltp).toFixed(2) : '--';
      setText('cash-price-val', price);
    } catch (err) {
      console.error('renderCashInds fallback failed:', err);
    }
  };
}

// GROWW ALGO — UI Layer (Rendering · Journal · Backtester · Persistence)

// ═══════════════════════════════════════════════════════════════
// DEBUG FLAGS
// ═══════════════════════════════════════════════════════════════
const DEBUG_CONT = true; // TREND_CONT diagnostic logging
function isHighWinRateMode(){
  // Default FALSE — ensures 3-min smart cooldown gate is active when strats not yet loaded.
  // Previously defaulted true which silently bypassed all post-loss cooldowns.
  return !S || !S.strats ? false : !!S.strats.highWinRateMode;
}
function isStabilityMode(){
  // Default TRUE — V54 stability locks should always be active by default.
  return !S || !S.strats ? true : !!S.strats.stabilityMode;
}


// ═══════════════════════════════════════════════════════════════
// DEBUG HELPERS
// ═══════════════════════════════════════════════════════════════
function logCont(side, msg){
  if(!DEBUG_CONT) return;
  addLog('debug', '[CONT ' + side + '] ' + msg);
}

// ═══════════════════════════════════════════════════════════════
// FIX #5: FETCH WITH TIMEOUT HELPER (shared with engine.js)
// ═══════════════════════════════════════════════════════════════
function fetchWithTimeout(url, options, timeoutMs) {
  timeoutMs = timeoutMs || 30000; // Default 30 seconds
  
  return new Promise(function(resolve, reject) {
    var controller = new AbortController();
    var timeoutId = setTimeout(function() {
      controller.abort();
      reject(new Error('Request timeout after ' + timeoutMs + 'ms'));
    }, timeoutMs);
    
    fetch(url, Object.assign({}, options, { signal: controller.signal }))
      .then(function(response) {
        clearTimeout(timeoutId);
        resolve(response);
      })
      .catch(function(error) {
        clearTimeout(timeoutId);
        if (error.name === 'AbortError') {
          reject(new Error('Request timeout after ' + timeoutMs + 'ms'));
        } else {
          reject(error);
        }
      });
  });
}



// ═══════════════════════════════════════════════════════════════
// TESTING LAB / HARDENING HELPERS
// ═══════════════════════════════════════════════════════════════
function ensureTestingLabState(){
  if(!window.S) window.S = {};
  if(!S._testingLab){
    S._testingLab = {
      active: false,
      behaviors: [],
      currentIndex: -1,
      currentBehavior: null,
      nextBehavior: null,
      phase: 'idle',
      phaseStartedAt: 0,
      nextSwitchAt: 0,
      behaviorMinutes: 5,
      coolingMinutes: 3,
      cycleCount: 0,
      timer: null,
      countdownTimer: null,
      lastAppliedMode: '',
      lastError: '',
      analyticsVersion: 0
    };
  }
  if(!S._testingLabStats){
    S._testingLabStats = {
      updatedAt: 0,
      behaviors: {},
      optimizer: null
    };
  }
  return S._testingLab;
}

function safeArr(v){ return Array.isArray(v) ? v : []; }
function safeNum(v, d){ v = +v; return Number.isFinite(v) ? v : (d || 0); }
function ensureDynamicParamState(){
  if(!window.S) window.S = {};
  if(!S._dynamicParamState){
    S._dynamicParamState = {
      lastFingerprint: '',
      lastAppliedTs: 0,
      lastSkipLogTs: 0,
      holdMs: 120000
    };
  }
  return S._dynamicParamState;
}
function getDynamicConfBucket(conf){
  conf = +conf || 0;
  if(conf < 55) return 'LOW';
  if(conf < 70) return 'MID';
  if(conf < 85) return 'HIGH';
  return 'EXTREME';
}
function shouldApplyDynamicFingerprint(fp, reason, opts){
  var st = ensureDynamicParamState();
  var now = Date.now();
  opts = opts || {};
  var holdMs = safeNum(opts.holdMs, st.holdMs || 120000);
  var force = !!opts.force;
  if(!force && st.lastFingerprint === fp){
    if(now - (st.lastSkipLogTs || 0) >= 30000){
      addLog('sys','⏸ Smart params unchanged — skipped [' + (reason || 'STABLE') + ']');
      st.lastSkipLogTs = now;
    }
    return false;
  }
  if(!force && st.lastFingerprint && holdMs > 0 && now - (st.lastAppliedTs || 0) < holdMs){
    if(now - (st.lastSkipLogTs || 0) >= 30000){
      addLog('sys','⏸ Smart params hold active — skipped [' + (reason || 'STABLE') + ']');
      st.lastSkipLogTs = now;
    }
    return false;
  }
  st.lastFingerprint = fp;
  st.lastAppliedTs = now;
  st.lastSkipLogTs = 0;
  return true;
}
ensureTestingLabState();
ensureDynamicParamState();
// ═══════════════════════════════════════════════════════════════
// FIX #1: HTML SANITIZATION HELPER - Prevents XSS attacks
// ═══════════════════════════════════════════════════════════════
function escapeHtml(unsafe) {
  if (unsafe === null || unsafe === undefined) return '';
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Safe innerHTML setter - use this instead of direct innerHTML assignment
// v66: real escaping. Caller passes raw text; we set as textContent.
function safeSetHTML(element, html) {
  if (!element) return;
  element.textContent = String(html == null ? '' : html);
}
// v66: helper to escape values for use inside innerHTML templates
function E(v){ return escapeHtml(v); }

// ═══════════════════════════════════════════════════════════════
// BREAK-EVEN & STOP LOSS CONFIGURATION
// ═══════════════════════════════════════════════════════════════
var BE_SL_CONFIG = {
  // BE trigger settings
  beMinR: 0.6,                      // Minimum R-multiple for BE shift
  beMinAgeSeconds: 30,              // Minimum trade age before BE can trigger
  beConfirmation: 'EMA_OR_VWAP',    // Require market structure confirmation
  
  // Premium SL cooldown floors (before BE shift)
  premSLIgnoreSeconds: 30,          // 0-30 sec: ignore premium SL completely
  premSLFloor1Seconds: 60,          // 30-60 sec window
  premSLFloor1: 0.75,               // 25% collapse floor (30-60 sec)
  premSLFloor2Seconds: 90,          // 60-90 sec window
  premSLFloor2: 0.775,              // 22.5% collapse floor (60-90 sec)
  premSLFloorNormal: 0.80,          // 20% collapse floor (90+ sec, normal)
  
  // Index confirmation threshold
  indexConfirmR: 0.35,              // Index must move 0.35R against trade
                                    // tunable if needed (0.3-0.4 range)
  
  // Post-BE premium SL thresholds
  postBENormalCollapse: 0.70,       // 30% collapse + structure failure required
  postBECatastrophic: 0.65,         // 35% collapse exits unconditionally
};


// ═══════════════════════════════════════════════════════════════
// PRICE RENDERING
// ═══════════════════════════════════════════════════════════════
function renderPrice(old){
  var chg=S.ltp-S.prev,pct=S.prev?chg/S.prev*100:0;
  var el=document.getElementById('pltp');
  el.textContent='₹'+S.ltp.toFixed(2);el.className='pltp '+(S.ltp>old?'up':S.ltp<old?'dn':'');
  var ce=document.getElementById('pchg');
  ce.textContent=(chg>=0?'+':'')+chg.toFixed(2)+' ('+(pct>=0?'+':'')+pct.toFixed(2)+'%)';ce.className='pchg '+(chg>=0?'up':'dn');
  var sym=S.mode==='fno'?S.index+' INDEX':S.sym+' / '+S.exch;
  t('psym',sym);t('msym',(S.mode==='fno'?S.index:S.sym)+' · '+(S.mode==='fno'?'FNO':'NSE'));
  t('po',S.open?'₹'+S.open.toFixed(2):'--');t('ph2',S.high?'₹'+S.high.toFixed(2):'--');
  t('pl2',S.low?'₹'+S.low.toFixed(2):'--');t('pp',S.prev?'₹'+S.prev.toFixed(2):'--');
}


function getTrackedPremium(optType, sym){
  var livePremium = optType==='CALL' ? S.fnoCeLtp : S.fnoPeLtp;
  if(sym){
    if(sym === S.fnoCeSym && S.fnoCeLtp > 0) return S.fnoCeLtp;
    if(sym === S.fnoPeSym && S.fnoPeLtp > 0) return S.fnoPeLtp;
  }
  if(S.fnoPos && sym && S.fnoPos.entrySym === sym){
    if(S.fnoLockedLtp > 0) return S.fnoLockedLtp;
    if(S.fnoPos.lastKnownPremium > 0) return S.fnoPos.lastKnownPremium;
  }
  return livePremium > 0 ? livePremium : 0;
}

function getOpenPositionPremium(){
  if(!S.fnoPos) return 0;
  return getTrackedPremium(S.fnoPos.type, S.fnoPos.entrySym);
}

function snapshotEntrySignalPremium(optType){
  var snap = getTrackedPremium(optType, optType==='CALL' ? S.fnoCeSym : S.fnoPeSym);
  if(snap > 0) S._entrySignalSnapshot[optType] = snap;
}

function getSignalLogSlot(){
  if(S.candleCur && S.candleCur.slot !== undefined && S.candleCur.slot !== null) return String(S.candleCur.slot);
  return 'NOSLOT';
}

function logSignalOncePerCandle(type, key, msg){
  if(!S._signalLogSeen) S._signalLogSeen = {};
  var seenKey = getSignalLogSlot() + '|' + key;
  if(S._signalLogSeen[seenKey]) return false;
  S._signalLogSeen[seenKey] = 1;
  addLog(type, msg);
  return true;
}

function getFnoEntryInfraStatus(optType){
  var sym = optType==='CALL' ? S.fnoCeSym : S.fnoPeSym;
  var premium = optType==='CALL' ? S.fnoCeLtp : S.fnoPeLtp;
  if(!S.fnoCeSym || !S.fnoPeSym) return {ready:false, reason:'option symbols not ready'};
  if(!sym) return {ready:false, reason:(optType==='CALL'?'CALL':'PUT')+' symbol not ready'};
  if(!premium || premium <= 0) return {ready:false, reason:(optType==='CALL'?'CALL':'PUT')+' premium not ready'};
  return {ready:true, reason:''};
}

// ═══════════════════════════════════════════════════════════════
// SPARKLINE
// ═══════════════════════════════════════════════════════════════
function drawSpark(){
  var c=document.getElementById('spark');
  if(!c||!c.getContext) return;
  var ctx=c.getContext('2d');
  var data=S.prices.slice(-60);if(data.length<2)return;
  c.width=c.offsetWidth;c.height=72;
  var W=c.width,H=c.height,mn=Math.min.apply(null,data),mx=Math.max.apply(null,data),rng=mx-mn||1,p=3;
  var pts=data.map(function(v,i){return{x:p+(i/(data.length-1))*(W-p*2),y:H-p-((v-mn)/rng)*(H-p*2)};});
  var rising=data[data.length-1]>=data[0],col=rising?'#00e676':'#ff4444';
  var g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,rising?'rgba(0,230,118,0.15)':'rgba(255,68,68,0.15)');g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.clearRect(0,0,W,H);
  ctx.beginPath();ctx.moveTo(pts[0].x,H);pts.forEach(function(p){ctx.lineTo(p.x,p.y);});ctx.lineTo(pts[pts.length-1].x,H);ctx.closePath();ctx.fillStyle=g;ctx.fill();
  ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);pts.forEach(function(p){ctx.lineTo(p.x,p.y);});ctx.strokeStyle=col;ctx.lineWidth=1.5;ctx.stroke();
  var l=pts[pts.length-1];ctx.beginPath();ctx.arc(l.x,l.y,3,0,Math.PI*2);ctx.fillStyle=col;ctx.fill();
}

// ═══════════════════════════════════════════════════════════════
// INDICATORS (CASH)
// ═══════════════════════════════════════════════════════════════
function ema(a,n){if(a.length<n)return null;var k=2/(n+1),v=0;for(var i=0;i<n;i++)v+=a[i];v/=n;for(var i=n;i<a.length;i++)v=a[i]*k+v*(1-k);return+v.toFixed(2);}
// ── Bollinger Bands — period 20, stdDev 2 ─────────────────────
// Returns {upper, mid, lower} or null if insufficient data
// mid  = SMA(20) of close prices
// upper = mid + 2 × stdDev
// lower = mid - 2 × stdDev
function bollingerBands(a, n, mult){
  n    = n    || 20;
  mult = mult || 2;
  if(a.length < n) return null;
  var slice = a.slice(-n);
  // Middle band = Simple Moving Average of last n closes
  var mid = slice.reduce(function(s,x){return s+x;},0) / n;
  // Standard deviation of last n closes
  var variance = slice.reduce(function(s,x){return s+Math.pow(x-mid,2);},0) / n;
  var stdDev   = Math.sqrt(variance);
  return{
    upper: +(mid + mult*stdDev).toFixed(2),
    mid:   +mid.toFixed(2),
    lower: +(mid - mult*stdDev).toFixed(2),
    stdDev: +stdDev.toFixed(2)
  };
}

// ── Volume moving average — 20-period simple average ──────────
function volAvg(vols, n){
  n = n || 20;
  if(vols.length < n) return null;
  var s = vols.slice(-n);
  return s.reduce(function(a,b){return a+b;},0) / n;
}


// Wilder smoothed RSI — matches TradingView/Zerodha standard
// Uses ALL available price history for smoothing convergence
// TradingView uses full history; truncating to n*2+1 causes divergence
function rsi(a,n){
  if(a.length<n+1)return null; // minimum: n+1 prices to compute n changes
  // Seed: simple average of first n gains/losses
  var g=0,l=0;
  for(var i=1;i<=n;i++){
    var ch=a[i]-a[i-1];
    if(ch>0)g+=ch; else l+=Math.abs(ch);
  }
  var ag=g/n, al=l/n;
  // Wilder smoothing over ALL remaining bars — not just n*2+1
  // More history = more converged = closer to TradingView value
  for(var i=n+1;i<a.length;i++){
    ch=a[i]-a[i-1];
    var gain=ch>0?ch:0, loss=ch<0?Math.abs(ch):0;
    ag=(ag*(n-1)+gain)/n;
    al=(al*(n-1)+loss)/n;
  }
  if(al===0)return 100;
  return+(100-(100/(1+ag/al))).toFixed(2);
}

// Legacy price/volume VWAP (simple formula: close × volume)
function vwapFromPriceVolume(prices, volumes){
  if(!prices || !volumes || !prices.length || !volumes.length) return null;

  var tv = 0, pv = 0;
  for(var i = 0; i < prices.length; i++){
    var p = +prices[i], v = +volumes[i];
    if(!isFinite(p) || !isFinite(v) || v <= 0) continue;
    tv += v;
    pv += p * v;
  }
  return tv ? +(pv / tv).toFixed(2) : null;
}

// Compatibility wrapper: routes to appropriate VWAP calculator
function vwap(input, volumes){
  if(Array.isArray(input) && input.length && typeof input[0] === 'object'){
    return vwapIntraday(input); // typical-price candle VWAP (cached)
  }
  return vwapFromPriceVolume(input, volumes); // explicit legacy mode
}

// Throttled warning helper - prevents log flooding on fast ticks
function isTrueDemoMode(){
  return !!(S && S.isDemo && (!S.token || S.token === 'DEMO'));
}

function warnOnce(key, msg, cooldownMs){
  cooldownMs = cooldownMs || 60000; // default 60s
  if(!S._warnOnce) S._warnOnce = {};
  var now = Date.now();
  var last = S._warnOnce[key] || 0;
  if(now - last >= cooldownMs){
    S._warnOnce[key] = now;
    addLog('fno', msg);
  }
}

function atr(a,n){if(a.length<n+1)return null;var r=a.slice(-n-1),tr=[];for(var i=1;i<r.length;i++)tr.push(Math.abs(r[i]-r[i-1]));return+(tr.reduce(function(a,b){return a+b;},0)/tr.length).toFixed(2);}
// trueAtr — Wilder ATR using OHLC candles: max(H-L, |H-prevC|, |L-prevC|).
// Use this for index-level SL placement and R-multiple calculations.
// atr() (above) remains correct for flat premium-sample arrays where OHLC does not exist.
function trueAtr(candles, n){
  if(!candles || candles.length < n+1) return null;
  var cs = candles.slice(-(n+1));
  var trArr = [];
  
  // Calculate True Range for all periods
  for(var i=1; i<cs.length; i++){
    var h=cs[i].h||cs[i].c, l=cs[i].l||cs[i].c, pc=cs[i-1].c;
    trArr.push(Math.max(h-l, Math.abs(h-pc), Math.abs(l-pc)));
  }
  
  // Wilder smoothing: First ATR = simple average of first n periods
  // Then smooth remaining periods: ATR = (prevATR × (n-1) + newTR) / n
  var atr = trArr.slice(0,n).reduce(function(a,b){return a+b;},0) / n;
  for(var i=n; i<trArr.length; i++){
    atr = (atr * (n-1) + trArr[i]) / n;
  }
  
  return +atr.toFixed(2);
}

// ══════════════════════════════════════════════════════════════════════════════
// REALISTIC COST MODEL — Estimate actual trading costs per trade
// ══════════════════════════════════════════════════════════════════════════════

// Get current bid-ask spread as percentage of LTP
function getSpreadPct(bid, ask, ltp){
  if(!bid || !ask || !ltp || bid <= 0 || ltp <= 0) return 0;
  return ((ask - bid) / ltp) * 100;
}

// Estimate slippage dynamically based on market conditions
function estimateSlippagePct(spreadPct, premium, volRatio, cfg){
  var slip = cfg.defaultSlippagePct || 0.0015; // 0.15% base
  
  // Wide spread = poor liquidity = more slippage
  if(spreadPct > 0.8) slip += 0.0010;  // +0.10%
  if(spreadPct > 1.2) slip += 0.0015;  // +0.15% more
  
  // Low premium = wider % moves on small absolute changes
  if(premium < 100) slip += 0.0010;  // +0.10%
  
  // Low volume = harder to fill at mid price
  if(volRatio != null && volRatio < 0.8) slip += 0.0010;  // +0.10%
  
  return slip;
}

// Estimate complete trading cost breakdown
// Returns: {qty, turnoverOneSide, entryCost, exitCost, roundTripCost}
function estimateTradeCost(ctx, cfg){
  // Extract parameters
  var qty = (ctx.lots || 0) * (ctx.lotSize || 0);
  var premium = +ctx.premium || 0;
  var turnoverOneSide = premium * qty;
  
  var brokerage = cfg.brokeragePerOrder || 0;
  var feesPctTurnover = cfg.feesPctTurnover || 0;
  var extraExitPctTurnover = cfg.extraExitPctTurnover || 0;
  var spreadPct = +ctx.spreadPct || 0;
  var slippagePct = +ctx.slippagePct || 0;
  
  // ═══════════════════════════════════════════════════════════════
  // ENTRY COST BREAKDOWN
  // ═══════════════════════════════════════════════════════════════
  var entryBrokerage = brokerage;
  var entryFees = turnoverOneSide * feesPctTurnover;
  var entrySpreadDrag = turnoverOneSide * (spreadPct / 100 * 0.5);  // Half spread on entry
  var entrySlippage = turnoverOneSide * slippagePct;
  
  var entryCost = entryBrokerage + entryFees + entrySpreadDrag + entrySlippage;
  
  // ═══════════════════════════════════════════════════════════════
  // EXIT COST BREAKDOWN
  // ═══════════════════════════════════════════════════════════════
  var exitBrokerage = brokerage;
  var exitFees = turnoverOneSide * (feesPctTurnover + extraExitPctTurnover);  // Add STT
  var exitSpreadDrag = turnoverOneSide * (spreadPct / 100 * 0.5);   // Half spread on exit
  var exitSlippage = turnoverOneSide * slippagePct;
  
  var exitCost = exitBrokerage + exitFees + exitSpreadDrag + exitSlippage;
  
  // ═══════════════════════════════════════════════════════════════
  // RETURN COMPLETE BREAKDOWN
  // ═══════════════════════════════════════════════════════════════
  return {
    qty: qty,
    turnoverOneSide: +(turnoverOneSide.toFixed(2)),
    entryCost: +(entryCost.toFixed(2)),
    exitCost: +(exitCost.toFixed(2)),
    roundTripCost: +((entryCost + exitCost).toFixed(2)),
    // Breakdown for logging/analysis
    breakdown: {
      entryBrokerage: +(entryBrokerage.toFixed(2)),
      entryFees: +(entryFees.toFixed(2)),
      entrySpreadDrag: +(entrySpreadDrag.toFixed(2)),
      entrySlippage: +(entrySlippage.toFixed(2)),
      exitBrokerage: +(exitBrokerage.toFixed(2)),
      exitFees: +(exitFees.toFixed(2)),
      exitSpreadDrag: +(exitSpreadDrag.toFixed(2)),
      exitSlippage: +(exitSlippage.toFixed(2))
    }
  };
}

// Helper: Estimate net P&L after costs
function estimateNetPnL(grossPnL, costObj){
  if(!costObj) return grossPnL;
  return +((grossPnL - costObj.roundTripCost).toFixed(2));
}


function getInfraLockMaxAgeMs(src){
  var st = String(src || '').toUpperCase();
  if(st.indexOf('TREND_CONT_') === 0) return 15000;
  if(st.indexOf('BB_') === 0 || st.indexOf('BB_SQ') === 0 || st.indexOf('RSI_ROCKET') === 0) return 18000;
  if(st.indexOf('RSI_P1_EARLY') === 0 || st.indexOf('RSI_P1') === 0) return 20000;
  return 25000;
}
function getEconomicPolicy(optType, optionPremium, setupQuality, setupType, cfg){
  var st = String(setupType || '').toUpperCase();
  var isDemoLike = !!(S.isDemo || !S.token || S.token === 'DEMO');
  var isTrendContinuation = st.indexOf('TREND_CONT_') === 0;
  var isTrendDay = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
  var policy = {
    minOptionPremium: cfg.minOptionPremium,
    minEdgeRatio: 2.6,
    minNetFloor: null,
    grossAddOn: 0,
    costMultFloor: cfg.minGrossProfitMultiplier || 2.5
  };
  if(isTrendContinuation){
    policy.minEdgeRatio = (st.indexOf('_PREMIUM') > -1) ? 3.8 : 4.3;
    policy.grossAddOn = 150;
    if(isTrendDay && setupQuality >= 7){
      policy.minEdgeRatio = (st.indexOf('_PREMIUM') > -1) ? 3.45 : 3.60;
      policy.costMultFloor = Math.min(policy.costMultFloor, 2.35);
      policy.grossAddOn = 90;
      if(isDemoLike) policy.minOptionPremium = Math.min(policy.minOptionPremium, 80);
    }
  } else if(st === 'RSI_PULLBACK_CALL_EARLY' || st === 'RSI_BOUNCE_PUT_EARLY' || st === 'RSI_P1_EARLY'){
    policy.minEdgeRatio = 3.1;
    policy.grossAddOn = 75;
  } else if(st == 'RSI_PULLBACK_CALL' || st == 'RSI_BOUNCE_PUT' || st == 'RSI_P1'){
    policy.minEdgeRatio = 2.9;
    policy.grossAddOn = 75;
  } else if(st === 'RSI_REVERSAL_CALL' || st === 'RSI_REVERSAL_PUT'){
    policy.minEdgeRatio = 3.3;
  } else if(st.indexOf('BB_') === 0 || st.indexOf('BBSQ') === 0 || st.indexOf('BB_SQ') === 0){
    policy.minEdgeRatio = 2.7;
  }
  if(S.dayType === 'SIDEWAYS_DAY'){
    policy.costMultFloor = Math.max(policy.costMultFloor, 3.8);
    policy.minEdgeRatio = Math.max(policy.minEdgeRatio, 3.8);
  } else if(S.dayType === 'FAKE_BREAKOUT_DAY'){
    policy.costMultFloor = Math.max(policy.costMultFloor, 4.2);
    policy.minEdgeRatio = Math.max(policy.minEdgeRatio, 4.2);
  } else if(S.dayType === 'VOLATILE_EXPIRY_DAY'){
    policy.costMultFloor = Math.max(policy.costMultFloor, 3.2);
  }
  return policy;
}

// Check if trade passes economic viability filter
// Returns: {pass: true/false, reason: string, expectedGross: number, costMult: number}
function passesEconomicFilter(optType, optionPremium, setupQuality, setupType, cfg){
  var result = {pass: true, reason: '', expectedGross: 0, costMult: 0};
  var st = String(setupType || '').toUpperCase();
  var policy = getEconomicPolicy(optType, optionPremium, setupQuality, st, cfg);

  // Gate 1: Minimum option premium
  if(optionPremium < policy.minOptionPremium){
    result.pass = false;
    result.reason = 'Premium too low (₹' + optionPremium.toFixed(0) + ' < ₹' + policy.minOptionPremium + ')';
    return result;
  }
  
  // Gate 2: ATR range check — smooth scaling instead of hard block
  var atr14 = trueAtr(S.candles, 14);
  var minATR = (S.index === 'NIFTY') ? cfg.minATR14_NIFTY : cfg.minATR14_BANKNIFTY;
  var atrFloor = minATR * 0.5;
  if(atr14 && atr14 < atrFloor){
    result.pass = false;
    result.reason = 'Range too compressed (ATR14: ' + atr14.toFixed(0) + ' < floor ' + atrFloor.toFixed(0) + ')';
    return result;
  }
  var atrSoftZone = atr14 && atr14 < minATR;
  var atrScaleFactor = atrSoftZone ? Math.max(0.5, atr14 / minATR) : 1.0;
  
  var baseMult = policy.costMultFloor || cfg.minGrossProfitMultiplier || 2.5;
  var costMult = baseMult;

  if(st.indexOf('TREND_CONT_') === 0){
    if(st.indexOf('_STANDARD') > -1) costMult = Math.max(costMult, 4.5);
    else if(st.indexOf('_PREMIUM') > -1) costMult = Math.max(costMult, 3.4);
    else costMult = Math.max(costMult, 3.8);
  } else if(st === 'RSI_PULLBACK_CALL_EARLY' || st === 'RSI_BOUNCE_PUT_EARLY' || st === 'RSI_P1_EARLY'){
    costMult = Math.max(costMult, 3.1);
  } else if(st === 'RSI_PULLBACK_CALL' || st === 'RSI_BOUNCE_PUT' || st === 'RSI_P1'){
    costMult = Math.max(costMult, 2.9);
  } else if(st === 'RSI_REVERSAL_CALL' || st === 'RSI_REVERSAL_PUT'){
    costMult = Math.max(costMult, 3.4);
  } else if(st.indexOf('BB_') === 0 || st.indexOf('BBSQ') === 0 || st.indexOf('BB_SQ') === 0){
    costMult = Math.max(costMult, 2.6);
  }
  
  if(S.dayType === 'SIDEWAYS_DAY'){
    costMult = Math.max(costMult, 3.8);
  } else if(S.dayType === 'FAKE_BREAKOUT_DAY'){
    costMult = Math.max(costMult, 4.2);
  } else if(S.dayType === 'VOLATILE_EXPIRY_DAY'){
    costMult = Math.max(costMult, 3.2);
  }
  
  var bid = (optType === 'CALL') ? S.fnoCeBid : S.fnoPeBid;
  var ask = (optType === 'CALL') ? S.fnoCeAsk : S.fnoPeAsk;
  var spreadPct = (bid && ask && bid > 0) ? ((ask - bid) / bid * 100) : 0;
  if(spreadPct > 1.5) costMult = Math.max(costMult, 3.8);
  else if(spreadPct > 1.0) costMult = Math.max(costMult, 3.2);

  if(setupQuality >= 9.0 && (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY') && st.indexOf('TREND_CONT_') !== 0){
    costMult = Math.max(costMult * 0.9, 2.3);
  }

  result.costMult = costMult;

  var lotSize = (IDX[S.index] || IDX.NIFTY).lot;

  var moveMult = 1.0;
  if(st.indexOf('TREND_CONT_') === 0) moveMult = (st.indexOf('_PREMIUM') > -1) ? 0.9 : 0.75;
  else if(st === 'RSI_PULLBACK_CALL_EARLY' || st === 'RSI_BOUNCE_PUT_EARLY' || st === 'RSI_P1_EARLY') moveMult = 0.9;
  else if(st === 'RSI_REVERSAL_CALL' || st === 'RSI_REVERSAL_PUT') moveMult = 0.85;
  else if(st.indexOf('BB_') === 0 || st.indexOf('BBSQ') === 0 || st.indexOf('BB_SQ') === 0) moveMult = 1.2;
  else if(st.indexOf('RSI_ROCKET') === 0) moveMult = 1.1;

  var delta = 0.42;
  if(st.indexOf('TREND_CONT_') === 0) delta = (st.indexOf('_PREMIUM') > -1) ? 0.36 : 0.32;
  else if(st === 'RSI_PULLBACK_CALL_EARLY' || st === 'RSI_BOUNCE_PUT_EARLY' || st === 'RSI_P1_EARLY') delta = 0.35;
  else if(st === 'RSI_PULLBACK_CALL' || st === 'RSI_BOUNCE_PUT' || st === 'RSI_P1') delta = 0.40;
  else if(st === 'RSI_REVERSAL_CALL' || st === 'RSI_REVERSAL_PUT') delta = 0.34;
  else if(st.indexOf('BB_') === 0 || st.indexOf('BBSQ') === 0 || st.indexOf('BB_SQ') === 0) delta = 0.50;

  var estimatedMove = atr14 ? atr14 * moveMult : 100;
  var expectedPremiumGain = estimatedMove * delta;
  var effLots = S._dynMaxLots || cfg.lots || 1;
  var effLotsScaled = Math.max(1, Math.floor(effLots * atrScaleFactor));
  var expectedGross = expectedPremiumGain * effLotsScaled * lotSize;

  result.expectedGross = expectedGross;
  result.effLotsScaled = effLotsScaled;
  if(atrSoftZone) result.atrNote = 'ATR soft zone (' + (atr14||0).toFixed(0) + '/' + minATR + ') — lots scaled to ' + effLotsScaled;
  
  var currentSpreadPct = getSpreadPct(bid, ask, optionPremium);
  var volRatio = null;
  if(S._rsiSnapshot && S._rsiSnapshot.volRatio != null) volRatio = S._rsiSnapshot.volRatio;
  var slippagePct = estimateSlippagePct(currentSpreadPct, optionPremium, volRatio, cfg);
  var costEst = estimateTradeCost({
    premium: optionPremium,
    lots: effLots,
    lotSize: lotSize,
    spreadPct: currentSpreadPct,
    slippagePct: slippagePct
  }, cfg);
  
  result.costEstimate = costEst;
  result.roundTripCost = costEst.roundTripCost;
  
  var minRequiredGross = costEst.roundTripCost * costMult;
  minRequiredGross += (policy.grossAddOn || 0);

  var edgeRatio = costEst.roundTripCost > 0 ? (expectedGross / costEst.roundTripCost) : 99;
  var minEdgeRatio = policy.minEdgeRatio || 2.6;
  result.edgeRatio = +edgeRatio.toFixed(2);

  var expectedNet = expectedGross - costEst.roundTripCost;
  result.expectedNet = +expectedNet.toFixed(2);
  var minNetFloor = policy.minNetFloor != null
    ? policy.minNetFloor
    : Math.max(costEst.roundTripCost * 0.90, st.indexOf('TREND_CONT_') === 0 ? 220 : 120);

  if(edgeRatio < minEdgeRatio){
    result.pass = false;
    result.reason = 'Edge ratio too low (' + edgeRatio.toFixed(2) + ' < ' + minEdgeRatio.toFixed(2) + ') | expected ₹' + expectedGross.toFixed(0) + ' vs cost ₹' + costEst.roundTripCost.toFixed(0) + ' | ' + (st||S.dayType);
    return result;
  }

  if(expectedNet < minNetFloor){
    result.pass = false;
    result.reason = 'Expected net too small (₹' + expectedNet.toFixed(0) + ' < ₹' + minNetFloor.toFixed(0) + ') | ' + (st||S.dayType);
    return result;
  }
  
  if(expectedGross < minRequiredGross){
    result.pass = false;
    result.reason = 'Expected gross ₹' + expectedGross.toFixed(0) + ' < ₹' + minRequiredGross.toFixed(0) + 
                    ' (' + costMult.toFixed(1) + '× of ₹' + costEst.roundTripCost.toFixed(0) + ' cost | ' + (st||S.dayType) + ')';
    return result;
  }
  
  return result;
}


// ═══════════════════════════════════════════════════════════════
// SMART ATR MULTIPLIER SYSTEM — Context-Aware Stop Placement
// ═══════════════════════════════════════════════════════════════
// Three-layer adaptive ATR multiplier:
//   Layer 1: Market regime (trend/neutral/chop) based on ADX + day-type
//   Layer 2: Entry source conviction (RSI_P1 vs P2 vs BB breakout)
//   Layer 3: Entry quality score (smooth transitions)
//   Layer 4: Volume confirmation (optional, disabled by default)
// Final multiplier clamped to 1.2× - 2.8× range.
// ═══════════════════════════════════════════════════════════════

function getRegimeMultiplier(adxVal, dayType){
  // Strong day-type classifications override ADX
  if(dayType === 'TREND_DAY' || dayType === 'GAP_TREND_DAY'){
    if(adxVal !== null && adxVal >= 20){
      return 1.5; // Trend confirmed by both day-type AND ADX
    }
    // Strong TREND_DAY classification + weak ADX → 1.7×
    return 1.7;
  }
  
  if(dayType === 'CHOPPY_DAY'){
    return 2.4; // Wide stop - choppy market
  }
  
  if(dayType === 'VOLATILE_EXPIRY_DAY'){
    return 2.15; // Own base - volatile but not full chop
  }
  
  if(dayType === 'GAP_FADE_DAY'){
    return 1.9; // Neutral
  }
  
  // ADX-based classification when day-type is uncertain/weak
  if(adxVal !== null){
    if(adxVal >= 20){
      return 1.5; // Trend confirmed by ADX
    }
    if(adxVal < 20){
      return 2.4; // Choppy confirmed by ADX
    }
  }
  
  // Uncertain day type + weak/null ADX → 1.9× (neutral)
  return 1.9;
}

function getEntrySourceModifier(entrySource){
  if(!entrySource) return 0; // Unknown source fallback
  
  switch(entrySource){
    case 'RSI_P1':
      return -0.15; // High conviction - confirmed alignment
    
    case 'RSI_ROCKET':
      return -0.05; // Moderately high conviction
    
    case 'RSI_P1_EARLY':
      return +0.20; // Early entry - no prev high/low break yet
    
    case 'RSI_P2':
      return +0.25; // Very early - EMA cross only
    
    case 'BB_SQ':
    case 'BB_PRE':
    case 'BB_NRM':
      return +0.30; // Breakout - standard BB
    
    case 'BB_NRM_NDH':
    case 'BB_NRM_NDL':
      return +0.35; // Near day highs/lows - slightly wider
    
    default:
      return 0; // Unknown source
  }
}

function getQualityModifier(score){
  if(score === null || score === undefined) return 0; // Missing score fallback
  
  // Smooth transitions to avoid sharp bucket edges
  if(score >= 8) return -0.12; // Excellent quality
  if(score === 7) return -0.08; // Good quality
  if(score >= 5) return 0;      // Medium quality (5-6)
  if(score === 4) return +0.10; // Marginal quality
  return +0.18;                 // Low quality (≤3)
}

function getVolumeModifier(volRatio, useVolumeModifier, isPaper){
  // Disabled by default
  if(!useVolumeModifier) return 0;
  
  // Disabled in demo/paper mode
  if(isPaper) return 0;
  
  if(volRatio === null || volRatio === undefined) return 0; // Missing volume fallback
  
  // Small range: ±0.10 max
  if(volRatio >= 2.0) return -0.10; // Strong volume = conviction
  if(volRatio < 1.3) return +0.10;  // Weak volume = caution
  
  return 0; // Normal volume - no adjustment
}

function getSmartATRMultiplier(context, legacyMult){
  // Extract context
  var adxVal = context.adxVal;
  var dayType = context.dayType;
  var entrySource = context.entrySource;
  var entryScore = context.entryScore;
  var volRatio = context.volRatio;
  var isPaper = context.isPaper;
  
  // Layer 1: Regime
  var regimeMult = getRegimeMultiplier(adxVal, dayType);
  
  // Layer 2: Entry source
  var sourceMod = getEntrySourceModifier(entrySource);
  
  // Layer 3: Quality score
  var scoreMod = getQualityModifier(entryScore);
  
  // Layer 4: Volume (optional)
  var volMod = getVolumeModifier(volRatio, USE_VOLUME_ATR_MODIFIER, isPaper);
  
  // Combine
  var smartMult = regimeMult + sourceMod + scoreMod + volMod;
  
  // Clamp to safe range: 1.2× to 2.8×
  smartMult = Math.max(1.2, Math.min(2.8, smartMult));
  
  // Build comprehensive log data for analysis
  var logData = {
    legacy_mult: legacyMult.toFixed(2),
    smart_mult: smartMult.toFixed(2),
    regime_base: regimeMult.toFixed(2),
    source_mod: (sourceMod >= 0 ? '+' : '') + sourceMod.toFixed(2),
    score_mod: (scoreMod >= 0 ? '+' : '') + scoreMod.toFixed(2),
    volume_mod: (volMod >= 0 ? '+' : '') + volMod.toFixed(2),
    regime_bucket: dayType || 'UNKNOWN',
    adx_val: adxVal !== null ? adxVal.toFixed(1) : 'null',
    entry_source: entrySource || 'unknown',
    entry_score: entryScore !== null ? entryScore : 'null',
    vol_ratio: volRatio !== null ? volRatio.toFixed(2) : 'null'
  };
  
  return {
    multiplier: smartMult,
    logData: logData
  };
}

// ── ADX (Average Directional Index) — trend strength filter ──
// ADX < 20 = choppy/ranging market → block RSI entries (SC3 whipsaw guard)
// Uses candle H/L/C — no external data needed
// Returns ADX value 0-100 (higher = stronger trend)
function adx(candles, n){
  n = n || 14;
  if(candles.length < n+2) return null;
  var cs = candles.slice(-(n+2));
  var plusDM=[], minusDM=[], trArr=[];
  for(var i=1;i<cs.length;i++){
    var upMove  = cs[i].h - cs[i-1].h;
    var downMove= cs[i-1].l - cs[i].l;
    plusDM.push( upMove>downMove && upMove>0 ? upMove : 0);
    minusDM.push(downMove>upMove && downMove>0 ? downMove : 0);
    trArr.push(Math.max(cs[i].h-cs[i].l, Math.abs(cs[i].h-cs[i-1].c), Math.abs(cs[i].l-cs[i-1].c)));
  }
  // Wilder smooth
  function wilderSmooth(arr,n){
    var s=arr.slice(0,n).reduce(function(a,b){return a+b;},0);
    var res=[s];
    for(var i=n;i<arr.length;i++){s=s-s/n+arr[i];res.push(s);}
    return res;
  }
  var sTR=wilderSmooth(trArr,n);
  var sPDM=wilderSmooth(plusDM,n);
  var sMDM=wilderSmooth(minusDM,n);
  var dxArr=[];
  for(var i=0;i<sTR.length;i++){
    if(!sTR[i])continue;
    var pDI=100*sPDM[i]/sTR[i], mDI=100*sMDM[i]/sTR[i];
    var sum=pDI+mDI;
    dxArr.push(sum>0 ? 100*Math.abs(pDI-mDI)/sum : 0);
  }
  if(dxArr.length<n)return null;
  return+(dxArr.slice(-n).reduce(function(a,b){return a+b;})/n).toFixed(2);
}

// ═══════════════════════════════════════════════════════════════
// DUAL-MODE TRADING SYSTEM — Time-Based Mode Detection
// ═══════════════════════════════════════════════════════════════
// Returns current trading mode based on IST time.
// OPENING (9:15-9:40): Fast, aggressive, momentum capture
// TRANSITION (9:40-11:30): Blend of speed + quality
// STRUCTURED (11:30-14:45): Precision, full filtering
// LATE_SESSION (14:45-15:15): Tightened — expiry/close risk
// ═══════════════════════════════════════════════════════════════

function getTradingMode(){
  if(!USE_DUAL_MODE) return 'STRUCTURED'; // If disabled, always use structured mode
  
  var istNow = getIST();
  var hours = istNow.getUTCHours();
  var mins = istNow.getUTCMinutes();
  var timeInMinutes = hours * 60 + mins;
  
  var marketOpen   = 9 * 60 + 15;    // 9:15 AM
  var transition   = 9 * 60 + 40;    // 9:40 AM  (was 10:00)
  var structured   = 11 * 60 + 30;   // 11:30 AM
  var lateSession  = 14 * 60 + 45;   // 2:45 PM
  var lateEnd      = 15 * 60 + 15;   // 3:15 PM

  if(timeInMinutes < transition)  return 'OPENING';
  if(timeInMinutes < structured)  return 'TRANSITION';
  if(timeInMinutes >= lateSession && timeInMinutes < lateEnd) return 'LATE_SESSION';
  return 'STRUCTURED';
}

// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// HTF / ORDER FLOW — STUBS (removed: always returned neutral/0)
// ═══════════════════════════════════════════════════════════════
// getHigherTimeframeStrength: requires 60+ 5-min candles (5 hrs)
// to return anything other than NEUTRAL=1. In practice always
// returned 1 → scoreHTF=0 every tick. Removed per-tick 15-min rebuild.
//
// analyzeOrderFlow: reads fnoCeBid/fnoCeAsk which are always 0
// because Groww /live-data/quote returns HTTP 400 for FNO symbols
// (engine.js line 2656). Returns null every call → scoreFlow always 0.
//
// Both stubs kept so all call-sites compile without changes.
function getHigherTimeframeStrength(){ return 1; }  // neutral — no bonus/penalty
function analyzeOrderFlow(){ return null; }          // no bid/ask data


function renderCashInds(){
  var cfg=getCfg(),p=S.prices,v=S.vols;
  var e9=ema(p,cfg.ef),e21=ema(p,cfg.es),r=rsi(p,cfg.rp),vw=vwap(p,v),at=atr(p,14);
  t('ie9',e9?'₹'+e9:'--');t('ie21',e21?'₹'+e21:'--');t('irsi',r!==null?r:'--');t('ivwap',vw?'₹'+vw:'--');t('iatr',at?'₹'+at:'--');
  if(e9&&e21){badge('be',e9>e21?'BUY':'SELL');t('itr',e9>e21?'BULLISH':'BEARISH');badge('bt',e9>e21?'BUY':'SELL');}
  if(r!==null)badge('br',r<30?'BUY':r>70?'SELL':'HOLD');
  if(vw&&S.ltp){
    badge('bv',S.ltp>vw?'BUY':'SELL');
    var dist=(S.ltp-vw)/vw*100;
    t('ivwap-dist',(dist>=0?'+':'')+dist.toFixed(2)+'%');
    var pvEl=document.getElementById('bvwap-pos');if(pvEl){pvEl.textContent=S.ltp>vw?'ABOVE':'BELOW';pvEl.className='ib '+(S.ltp>vw?'ibuy':'isell');}
  }
}

// ═══════════════════════════════════════════════════════════════
// INDICATORS (F&O — 5-min candle RSI + EMA9/EMA20)
// ═══════════════════════════════════════════════════════════════
function renderFnoInds(){
  // Include forming candle — matches TradingView live RSI display
  var allCandles = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  // Seconds until next 5-min IST candle close (clock-aligned)
  var istNow   = getIST();
  var secInSlot= (istNow.getUTCMinutes()%5)*60 + istNow.getUTCSeconds();
  var secsLeft = 300 - secInSlot;
  var liveCandles= allCandles.filter(function(c){return !c.historical;});
  var liveCount  = liveCandles.length;
  var seedCount  = allCandles.length - liveCount;

  var cPrices = allCandles.map(function(c){return c.c;});
  var cVols   = allCandles.map(function(c){return c.v;});

  // ══════════════════════════════════════════════════════════════════
  // RSI DISPLAY FIX: Use RSI snapshot for consistency
  // ══════════════════════════════════════════════════════════════════
  // The snapshot is created in computeFnoSig() and ensures all three displays
  // (Indicators panel, CALL readiness, PUT readiness) show the exact same RSI.
  // Fallback to direct calculation if snapshot not ready yet.
  var rsiSnap = S._rsiSnapshot || {};
  var r9 = (rsiSnap.r9Live !== null && rsiSnap.r9Live !== undefined) 
    ? rsiSnap.r9Live 
    : (cPrices.length >= 10 ? rsi(cPrices, 9) : null);

  // ── EMA9 and EMA20 ────────────────────────────────────────────
  var e9  = cPrices.length >= 9  ? ema(cPrices, 9)  : null;
  var e20 = cPrices.length >= 20 ? ema(cPrices, 20) : null;
  var e9p  = cPrices.length >= 10 ? ema(cPrices.slice(0,-1), 9)  : null;
  var e20p = cPrices.length >= 21 ? ema(cPrices.slice(0,-1), 20) : null;

  // Display EMA values
  t('fno-ema9-val',  e9  ? '₹'+e9  : '--');
  t('fno-ema20-val', e20 ? '₹'+e20 : '--');

  // EMA9 badge: above/below EMA20
  var ema9Badge  = document.getElementById('fno-ema9-badge');
  var ema20Badge = document.getElementById('fno-ema20-badge');
  var emaCross   = document.getElementById('fno-ema-cross');
  var emaCrossBadge = document.getElementById('fno-ema-cross-badge');

  if(e9 && e20){
    var bullish = e9 > e20;
    ema9Badge.textContent  = bullish ? 'ABOVE EMA20' : 'BELOW EMA20';
    ema9Badge.className    = 'ib '+(bullish?'ibuy':'isell');
    ema20Badge.textContent = bullish ? 'SUPPORT' : 'RESISTANCE';
    ema20Badge.className   = 'ib '+(bullish?'ibuy':'isell');

    // EMA crossover detection and display
    var justCrossedUp   = e9p && e20p && e9p <= e20p && e9 > e20;
    var justCrossedDown = e9p && e20p && e9p >= e20p && e9 < e20;
    if(justCrossedUp){
      emaCross.textContent      = 'EMA9 ▲ crossed ABOVE EMA20';
      emaCrossBadge.textContent = 'BULL CROSS';
      emaCrossBadge.className   = 'ib ibuy';
    } else if(justCrossedDown){
      emaCross.textContent      = 'EMA9 ▼ crossed BELOW EMA20';
      emaCrossBadge.textContent = 'BEAR CROSS';
      emaCrossBadge.className   = 'ib isell';
    } else {
      emaCross.textContent      = bullish ? 'EMA9 > EMA20 (gap: '+(e9-e20).toFixed(1)+')' :
                                            'EMA9 < EMA20 (gap: '+(e20-e9).toFixed(1)+')';
      emaCrossBadge.textContent = bullish ? 'BULLISH TREND' : 'BEARISH TREND';
      emaCrossBadge.className   = 'ib '+(bullish?'ibuy':'isell');
    }
  } else {
    ema9Badge.textContent='--'; ema9Badge.className='ib ihold';
    ema20Badge.textContent='--'; ema20Badge.className='ib ihold';
    emaCross.textContent = 'Need '+Math.max(0,20-cPrices.length)+' more candles';
    emaCrossBadge.textContent='BUILDING'; emaCrossBadge.className='ib ihold';
  }
  // ── VWAP display — today's candles only (excludes historical seed) ──
  var vwapDisp = vwapIntraday(allCandles);
  var vwapValEl = document.getElementById('fno-vwap-val');
  var vwapBdgEl = document.getElementById('fno-vwap-badge');
  if(vwapDisp && S.ltp){
    vwapValEl.textContent = '₹'+vwapDisp;
    var aboveVwapDisp = S.ltp > vwapDisp;
    vwapBdgEl.textContent = aboveVwapDisp ? '▲ ABOVE (CALL side)' : '▼ BELOW (PUT side)';
    vwapBdgEl.className   = 'ib '+(aboveVwapDisp?'ibuy':'isell');
  } else {
    vwapValEl.textContent='-- (waiting for today candle)';
    vwapBdgEl.textContent='BUILDING'; vwapBdgEl.className='ib ihold';
  }

  // ── Bollinger Bands display ────────────────────────────────────
  var bbDisp = bollingerBands(cPrices, 20, 2);
  var vAvgDisp = volAvg(allCandles.map(function(c){return c.v;}), 20);
  var curVolDisp = S.candleCur ? S.candleCur.v : 0;
  var volRatioDisp = vAvgDisp ? (curVolDisp/vAvgDisp) : 0;

  if(bbDisp){
    t('fno-bb-upper', '₹'+bbDisp.upper);
    t('fno-bb-mid',   '₹'+bbDisp.mid);
    t('fno-bb-lower', '₹'+bbDisp.lower);
    var bbUpperSt = document.getElementById('fno-bb-upper-st');
    var bbMidSt   = document.getElementById('fno-bb-mid-st');
    var bbLowerSt = document.getElementById('fno-bb-lower-st');
    var bbSigEl   = document.getElementById('fno-bb-sig');
    var bbSigBdg  = document.getElementById('fno-bb-sig-badge');
    // Price position relative to bands
    if(S.ltp > bbDisp.upper){
      bbUpperSt.textContent='ABOVE ▲'; bbUpperSt.className='ib ibuy';
      bbMidSt.textContent='SUPPORT';   bbMidSt.className='ib ibuy';
      bbLowerSt.textContent='FAR';     bbLowerSt.className='ib ihold';
      bbSigEl.textContent='LONG BREAKOUT'; bbSigBdg.textContent='BULL'; bbSigBdg.className='ib ibuy';
    } else if(S.ltp < bbDisp.lower){
      bbUpperSt.textContent='FAR';       bbUpperSt.className='ib ihold';
      bbMidSt.textContent='RESISTANCE';  bbMidSt.className='ib isell';
      bbLowerSt.textContent='BELOW ▼';   bbLowerSt.className='ib isell';
      bbSigEl.textContent='SHORT BREAKOUT'; bbSigBdg.textContent='BEAR'; bbSigBdg.className='ib isell';
    } else {
      bbUpperSt.textContent='RESISTANCE'; bbUpperSt.className='ib ihold';
      bbMidSt.textContent='INSIDE BAND'; bbMidSt.className='ib ihold';
      bbLowerSt.textContent='SUPPORT';    bbLowerSt.className='ib ihold';
      bbSigEl.textContent='INSIDE BANDS'; bbSigBdg.textContent='NEUTRAL'; bbSigBdg.className='ib ihold';
    }
  } else {
    t('fno-bb-upper','--'); t('fno-bb-mid','--'); t('fno-bb-lower','--');
    t('fno-bb-sig', 'Need '+Math.max(0,20-cPrices.length)+' more candles');
  }
  // Volume ratio display
  var volBadgeEl = document.getElementById('fno-vol-badge');
  if(vAvgDisp && volRatioDisp > 0){
    t('fno-vol-ratio', volRatioDisp.toFixed(2)+'× avg');
    volBadgeEl.textContent = volRatioDisp>=1.5 ? '🔥 SPIKE!' : volRatioDisp>=1.0 ? 'NORMAL' : 'LOW';
    volBadgeEl.className   = 'ib '+(volRatioDisp>=1.5?'ibuy':volRatioDisp>=1.0?'ihold':'isell');
  } else {
    t('fno-vol-ratio','--'); if(volBadgeEl){volBadgeEl.textContent='--';volBadgeEl.className='ib ihold';}
  }

  // Show candle progress — only write RSI value once we have enough candles
  // for a stable reading. Keep this in sync with computeFnoSig()/engTick().
  if(allCandles.length < FNO_MIN_TRADE_CANDLES){
    var need2 = FNO_MIN_TRADE_CANDLES - allCandles.length;
    t('fno-rsi-num', '--');
    t('fno-rsi-val', '--');
    t('fno-rsi-zone','Building candles... '+allCandles.length+'/'+FNO_MIN_TRADE_CANDLES+' ('+Math.ceil(need2*5)+'min)');
    var fill2=document.getElementById('rsi-fill');
    if(fill2){fill2.style.width='0%';fill2.style.background='var(--text3)';}
    var rbi2=document.getElementById('fno-rsi-badge');
    if(rbi2){rbi2.textContent='BUILDING';rbi2.className='ib ihold';}
    return;
  }

  var rsiLabel = r9 !== null ? r9 : '--';
  t('fno-rsi-num', rsiLabel);
  t('fno-rsi-val', rsiLabel);

  // Time remaining until next 5-min IST candle close
  var nowIST2   = new Date(Date.now() + 5.5*60*60000);
  secInSlot = (nowIST2.getUTCMinutes()%5)*60 + nowIST2.getUTCSeconds();
  var minLeft   = Math.floor(secsLeft/60), secRem = secsLeft%60;
  var candleInfo = liveCount+' live + '+seedCount+' hist | next close in '+
                  minLeft+'m'+String(secRem).padStart(2,'0')+'s';
  t('fno-rsi-zone', r9===null ? 'Computing...' : candleInfo);

  if(r9===null) return;

  var inNeutral = (r9>=45 && r9<=55);

  var fill=document.getElementById('rsi-fill');
  fill.style.width=r9+'%';
  if(inNeutral) fill.style.background='var(--text3)';
  else fill.style.background = r9>65?'var(--buy)':r9>55?'rgba(0,230,118,.6)':
                                r9>45?'var(--accent)':r9>40?'var(--warn)':'var(--fno)';

  // Zone label
  var zone, zbadge;
  if(r9>65)       { zone='OVERBOUGHT (EXIT CALL)';    zbadge='BUY';  }
  else if(r9>55)  { zone='BULLISH (CALL ZONE)';       zbadge='BUY';  }
  else if(inNeutral){ zone='⚪ NEUTRAL ZONE — NO NEW TRADES'; zbadge='HOLD'; }
  else if(r9>40)  { zone='CAUTION (APPROACHING PUT)'; zbadge='HOLD'; }
  else            { zone='BEARISH (PUT BUY)';          zbadge='SELL'; }
  t('fno-rsi-zone', zone);

  var rbi=document.getElementById('fno-rsi-badge');
  if(inNeutral){ rbi.textContent='NEUTRAL'; rbi.className='ib ihold'; }
  else { rbi.textContent=r9>55?'BULLISH':r9<=40?'BEARISH':'CAUTION'; rbi.className='ib '+(r9>55?'ibuy':r9<=40?'ifno':'ihold'); }

  // ── Auto Index SL display ─────────────────────────────────────
  var idxSlVal = document.getElementById('fno-index-sl-val');
  var idxSlBdg = document.getElementById('fno-index-sl-badge');
  if(idxSlVal && idxSlBdg){
    if(S.fnoPos && S.fnoIndexSL > 0){
      var distPts = S.fnoPos.type==='CALL'
        ? S.ltp - S.fnoIndexSL        // positive = safe distance
        : S.fnoIndexSL - S.ltp;       // positive = safe distance
      var pct = S.fnoPos.entryIndex>0 ? Math.abs(distPts/S.fnoPos.entryIndex*100) : 0;
      idxSlVal.textContent = '₹'+S.fnoIndexSL.toFixed(0)+
                             ' ('+(distPts>=0?'+':'')+distPts.toFixed(0)+'pts / '+
                             (distPts>=0?'+':'')+pct.toFixed(2)+'%)';
      idxSlBdg.textContent = distPts < 0
        ? '🚨 BREACHED'
        : distPts < 20 ? '⚠ CLOSE' : '✓ SAFE (ATR×1.5)';
      idxSlBdg.className = 'ib '+(distPts<0?'isell':distPts<20?'ifno':'ibuy');
    } else {
      idxSlVal.textContent = '--';
      idxSlBdg.textContent = 'INACTIVE';
      idxSlBdg.className   = 'ib ihold';
    }
  }
  var callSt=document.getElementById('fno-call-status');
  var putSt =document.getElementById('fno-put-status');

  if(S.fnoPos && S.fnoPos.type==='CALL'){
    callSt.textContent='IN POSITION'; callSt.className='ib ibuy';
  } else if(inNeutral){
    callSt.textContent='BLOCKED 45–55'; callSt.className='ib ihold';
  } else if(r9>55){
    callSt.textContent='ARMED'; callSt.className='ib ibuy';
  } else {
    callSt.textContent='WATCHING'; callSt.className='ib ihold';
  }

  if(S.fnoPos && S.fnoPos.type==='PUT'){
    putSt.textContent='IN POSITION'; putSt.className='ib ifno';
  } else if(inNeutral){
    putSt.textContent='BLOCKED 45–55'; putSt.className='ib ihold';
  } else if(r9<=40){
    putSt.textContent='ARMED'; putSt.className='ib ifno';
  } else {
    putSt.textContent='WATCHING'; putSt.className='ib ihold';
  }

  // Exit status — entry-source-aware display
  var cex=document.getElementById('fno-call-exit-st');
  var pex=document.getElementById('fno-put-exit-st');
  var vw = vwapDisp || null; // alias for exit status checks below
  if(S.fnoPos && S.fnoPos.type==='CALL'){
    var src = getOpenTradeSetupType(S.fnoPos) || getLiveSignalSource() || '?';
    var exitNow = false, exitDetail = '';
    if((src === 'RSI_P1' || src === 'RSI_P1_EARLY' || src === 'RSI_PULLBACK_CALL' || src === 'RSI_PULLBACK_CALL_EARLY' || src === 'RSI_REVERSAL_CALL')){
      var emaBearNow = e9 && e20 && e9 < e20;
      var vwapLostNow = vw && S.ltp < vw;
      exitNow = (r9 >= 65 && emaBearNow) || vwapLostNow;
      exitDetail = exitNow
        ? (vwapLostNow ? 'VWAP LOST' : 'RSI≥65+EMA')
        : '[P1] peak:'+S.rsiPeak.toFixed(1)+' EMA:'+(emaBearNow?'BEAR':'BULL');
    } else if(src === 'RSI_P2'){
      var emaBearNow2 = e9 && e20 && e9 < e20;
      var vwapLostNow2 = vw && S.ltp < vw;
      exitNow = r9 >= 65 || emaBearNow2 || vwapLostNow2;
      exitDetail = exitNow
        ? (r9>=65?'RSI≥65':emaBearNow2?'EMA LOST':'VWAP LOST')
        : '[P2] RSI:'+r9.toFixed(1);
    } else if(src === 'BB_SQ' || src === 'BB_NRM'){
      // RSI is never an exit trigger for BB — show it as a warning level only
      var bbMidNow  = bb && S.ltp < bb.mid;
      var bbReNow   = bb && S.fnoEntryBBUpper > 0 && S.ltp < S.fnoEntryBBUpper;
      exitNow = bbMidNow || bbReNow;
      var rsiWarnBB = r9 >= 72 ? ' ⚠RSI:'+r9.toFixed(0) : '';
      exitDetail = exitNow
        ? (bbMidNow ? 'BELOW BB MID' : 'BACK IN BANDS')
        : '[BB] mid:₹'+(bb?bb.mid.toFixed(0):'--')+rsiWarnBB;
    } else {
      var dropFromPk = S.rsiPeak - r9;
      exitNow = r9>=65 || (S.rsiPeak>=65 && dropFromPk>=5);
      exitDetail = exitNow ? 'EXIT' : 'peak:'+S.rsiPeak.toFixed(1);
    }
    cex.textContent = exitNow ? '⚡ EXIT NOW — '+exitDetail : 'HOLDING — '+exitDetail;
    cex.className   = 'ib '+(exitNow ? 'isell' : 'ibuy');
  } else { cex.textContent='--'; cex.className='ib ihold'; }

  if(S.fnoPos && S.fnoPos.type==='PUT'){
    var srcP = getOpenTradeSetupType(S.fnoPos) || getLiveSignalSource() || '?';
    var exitNowP = false, exitDetailP = '';
    if((srcP === 'RSI_P1' || srcP === 'RSI_P1_EARLY' || srcP === 'RSI_BOUNCE_PUT' || srcP === 'RSI_BOUNCE_PUT_EARLY' || srcP === 'RSI_REVERSAL_PUT')){
      var emaBullNowP = e9 && e20 && e9 > e20;
      var vwapAbvNowP = vw && S.ltp > vw;
      exitNowP = (r9 <= 35 && emaBullNowP) || vwapAbvNowP;
      exitDetailP = exitNowP
        ? (vwapAbvNowP ? 'VWAP RECLAIMED' : 'RSI≤35+EMA')
        : '[P1] RSI:'+r9.toFixed(1)+' EMA:'+(emaBullNowP?'BULL':'BEAR');
    } else if(srcP === 'RSI_P2'){
      var emaBullNowP2 = e9 && e20 && e9 > e20;
      var vwapAbvNowP2 = vw && S.ltp > vw;
      exitNowP = r9 <= 35 || emaBullNowP2 || vwapAbvNowP2;
      exitDetailP = exitNowP
        ? (r9<=35?'RSI≤35':emaBullNowP2?'EMA BULL':'VWAP UP')
        : '[P2] RSI:'+r9.toFixed(1);
    } else if(srcP === 'BB_SQ' || srcP === 'BB_NRM'){
      // RSI is never an exit trigger for BB PUT — show as warning level only
      var bbMidNowP = bb && S.ltp > bb.mid;
      var bbReNowP  = bb && S.fnoEntryBBLower > 0 && S.ltp > S.fnoEntryBBLower;
      exitNowP = bbMidNowP || bbReNowP;
      var rsiWarnBBP = r9 <= 28 ? ' ⚠RSI:'+r9.toFixed(0) : '';
      exitDetailP = exitNowP
        ? (bbMidNowP ? 'ABOVE BB MID' : 'BACK IN BANDS')
        : '[BB] mid:₹'+(bb?bb.mid.toFixed(0):'--')+rsiWarnBBP;
    } else {
      exitNowP = r9 > 55;
      exitDetailP = exitNowP ? 'RSI>55' : 'RSI:'+r9.toFixed(1);
    }
    pex.textContent = exitNowP ? '⚡ EXIT NOW — '+exitDetailP : 'HOLDING — '+exitDetailP;
    pex.className   = 'ib '+(exitNowP ? 'isell' : 'ifno');
  } else { pex.textContent='--'; pex.className='ib ihold'; }
}

// ═══════════════════════════════════════════════════════════════
// SIGNAL COMPUTATION
// ═══════════════════════════════════════════════════════════════
function computeCashSig(){
  var cfg=getCfg(),p=S.prices,v=S.vols;
  var e9=ema(p,cfg.ef),e21=ema(p,cfg.es),r=rsi(p,cfg.rp),vw=vwap(p,v),at=atr(p,14);
  var s1='HOLD',s2='HOLD',s3='HOLD';
  if(S.strats.ema&&e9&&e21)s1=e9>e21?'BUY':'SELL';
  if(S.strats.rsi&&r!==null)s2=r<30?'BUY':r>70?'SELL':'HOLD';
  if(S.strats.vwap&&vw&&S.ltp){
    if(S.strats.vwapMode==='trend') s3=S.ltp>vw?'BUY':'SELL';
    else s3=S.ltp<vw*0.995?'BUY':S.ltp>vw*1.005?'SELL':'HOLD';
  }
  var b=[s1,s2,s3].filter(function(x){return x==='BUY';}).length;
  var s=[s1,s2,s3].filter(function(x){return x==='SELL';}).length;
  var sig='HOLD',conf=0;
  if(b>=2){sig='BUY';conf=Math.round(b/3*100);}
  if(s>=2){sig='SELL';conf=Math.round(s/3*100);}
  if(S.strats.vwapGate&&vw&&S.ltp){
    if(sig==='BUY'&&S.ltp<vw){sig='HOLD';conf=0;}
    if(sig==='SELL'&&S.ltp>vw){sig='HOLD';conf=0;}
  }
  return{sig:sig,conf:conf,s1:s1,s2:s2,s3:s3,at:at,vw:vw};
}


// ─────────────────────────────────────────────────────────────
// CLEAN CONTINUATION HELPERS
// Purpose: unify continuation permission/quality/safety so
// good trend context can actually reach BASE/STANDARD/PREMIUM.
// ─────────────────────────────────────────────────────────────
function getContModeName(){
  return (typeof S !== 'undefined' && S && S._adaptiveRsiMode) ? S._adaptiveRsiMode : 'STANDARD';
}
function getContModeBonus(modeName){
  if(modeName === 'MOMENTUM') return 1.00;
  if(modeName === 'SHALLOW') return 0.60;
  if(modeName === 'STANDARD') return 0.20;
  return -0.50;
}
// ── RSI_ROCKET Fibonacci Retracement Score ─────────────────────────────────
// Computes a score adjustment based on where the current close sits within
// the Fibonacci retracement of the most recent impulse leg.
//
// For CALL (bullish impulse):
//   legLow  = min low of last N live candles (the pullback trough)
//   legHigh = session high before current candle (the impulse peak)
//   retrace = (legHigh - curClose) / (legHigh - legLow) × 100
//
// For PUT (bearish impulse):
//   legHigh = max high of last N live candles (the rally peak)
//   legLow  = session low before current candle (the impulse trough)
//   retrace = (curClose - legLow) / (legHigh - legLow) × 100
//
// Score adjustments (applied as soft component — never a hard block):
//   33–55% retrace (38.2–50% Fib sweet zone)  → +0.50
//   55–68% retrace (50–61.8% Fib)             → +0.20
//   20–33% retrace (shallow — weak pullback)  →  0.00 (neutral)
//   < 20%  retrace (minimal — barely dipped)  → -0.50
//   > 75%  retrace (deep — impulse may fail)  → -0.50
//   68–75% retrace (borderline deep)          → -0.20
//   Insufficient data / zero range            →  0.00 (pass-through)
//
function computeFibScore(direction, liveCandles, curCdl, sessionHigh, sessionLow){
  var lookback = Math.min(20, liveCandles.length > 1 ? liveCandles.length - 1 : 0);
  if(lookback < 3 || !curCdl) return { score: 0, retrace: null, label: 'FIB:--' };

  var recentCdls = liveCandles.slice(-lookback - 1, -1); // exclude forming candle
  var curClose   = curCdl.c;
  var legHigh, legLow, retrace;

  if(direction === 'CALL'){
    // Impulse was upward. Price pulled back. legHigh = session high (impulse peak).
    // legLow = trough of the pullback = min low of recent candles.
    legHigh = (sessionHigh > 0) ? sessionHigh : Math.max.apply(null, recentCdls.map(function(c){ return c.h; }));
    legLow  = Math.min.apply(null, recentCdls.map(function(c){ return c.l; }));
    if(legHigh <= legLow) return { score: 0, retrace: null, label: 'FIB:--' };
    retrace = (legHigh - curClose) / (legHigh - legLow) * 100;
  } else {
    // Impulse was downward. Price rallied. legLow = session low (impulse trough).
    // legHigh = peak of the rally = max high of recent candles.
    legLow  = (sessionLow > 0) ? sessionLow : Math.min.apply(null, recentCdls.map(function(c){ return c.l; }));
    legHigh = Math.max.apply(null, recentCdls.map(function(c){ return c.h; }));
    if(legHigh <= legLow) return { score: 0, retrace: null, label: 'FIB:--' };
    retrace = (curClose - legLow) / (legHigh - legLow) * 100;
  }

  // Clamp retrace to [0, 100] — defensive
  retrace = Math.max(0, Math.min(100, retrace));

  var fibScore, fibZone;
  if(retrace >= 33 && retrace < 55){
    fibScore = 0.50; fibZone = '38.2-50%✓';
  } else if(retrace >= 55 && retrace < 68){
    fibScore = 0.20; fibZone = '50-61.8%';
  } else if(retrace >= 20 && retrace < 33){
    fibScore = 0.00; fibZone = 'shallow';
  } else if(retrace >= 68 && retrace < 75){
    fibScore = -0.20; fibZone = 'borderline-deep';
  } else if(retrace < 20){
    fibScore = -0.50; fibZone = 'minimal(<20%)';
  } else {
    fibScore = -0.50; fibZone = 'deep(>75%)';
  }

  var label = 'FIB:'+retrace.toFixed(1)+'%('+fibZone+'):'+(fibScore>=0?'+':'')+fibScore.toFixed(2);
  return { score: fibScore, retrace: +retrace.toFixed(1), label: label };
}

function getContThresholds(regime, modeName){
  // Light hybrid touch: keep the continuation ladder intact, but trim the base floors
  // slightly so near-miss trend continuation setups can reach the contextual soft-pass.
  var base = 0.55, standard = 1.20, premium = 2.45;
  if(regime === 'TREND_DAY' || regime === 'STRONG_TREND' || regime === 'GAP_TREND_DAY'){
    base -= 0.05; standard -= 0.10; premium -= 0.15;
  }
  if(modeName === 'MOMENTUM'){
    base -= 0.05; standard -= 0.10;
  } else if(modeName === 'STRICT'){
    base += 0.45; standard += 0.45; premium += 0.45;
  }
  return { base:+base.toFixed(2), standard:+standard.toFixed(2), premium:+premium.toFixed(2) };
}
function getContinuationEmaGate(ctx){
  ctx = ctx || {};
  var sideAligned = ctx.direction === 'CALL' ? !!ctx.emaBull : !!ctx.emaBear;
  var oppositeAligned = ctx.direction === 'CALL' ? !!ctx.emaBear : !!ctx.emaBull;
  var trendDay = !!(ctx.dayType === 'TREND_DAY' || ctx.dayType === 'GAP_TREND_DAY' || ctx.dayType === 'STRONG_TREND');
  var timingShape = !!(ctx.pullbackRejected || ctx.vwapRejected || ctx.persistence || ctx.candleAligned || ctx.structureGood);
  var strongDirectionalRsi = ctx.direction === 'CALL' ? (ctx.r9 >= 58) : (ctx.r9 <= 42);
  var softFlatOk = !!(
    ctx.emaFlat &&
    trendDay &&
    !ctx.extended &&
    timingShape &&
    (sideAligned || strongDirectionalRsi)
  );

  if(!ctx.emaFlat){
    return {
      state: sideAligned ? 'CLEAR' : 'OPPOSED',
      hardBlock: !sideAligned,
      sideOk: sideAligned,
      softFlat: false,
      penalty: 0,
      supportBonus: sideAligned ? 0.10 : 0,
      reason: sideAligned ? 'EMA_CLEAR' : 'EMA_OPPOSED'
    };
  }

  if(oppositeAligned && !softFlatOk){
    return {
      state: 'OPPOSED',
      hardBlock: true,
      sideOk: false,
      softFlat: false,
      penalty: -0.40,
      supportBonus: 0,
      reason: 'EMA_FLAT_OPPOSED'
    };
  }

  if(softFlatOk){
    return {
      state: 'SOFT_FLAT',
      hardBlock: false,
      sideOk: true,
      softFlat: true,
      penalty: -0.22,
      supportBonus: 0.08,
      reason: 'EMA_FLAT_SOFT'
    };
  }

  return {
    state: 'NEUTRAL_FLAT',
    hardBlock: true,
    sideOk: false,
    softFlat: false,
    penalty: -0.30,
    supportBonus: 0,
    reason: 'EMA_FLAT'
  };
}
function shouldRelaxContinuationSqueeze(ctx){
  if(!ctx || !ctx.squeezeBlocked) return false;
  var relaxedTrendRegime = !!(ctx.dayType === 'TREND_DAY' || ctx.dayType === 'GAP_TREND_DAY' || ctx.dayType === 'STRONG_TREND');
  var emaGate = getContinuationEmaGate(ctx);
  var sideOk = !!emaGate.sideOk;
  var timingOk = !!(ctx.pullbackRejected || ctx.vwapRejected || ctx.persistence);
  var structureOk = !!(ctx.candleAligned || ctx.structureGood);
  var dist = ctx.distFromVwapPct;
  var distOk = (dist === null || dist === undefined || dist <= 0.90);
  var confOk = (ctx.dayConfidence || 0) >= 60;
  var executionClean = !ctx.badSpread && !ctx.badPremiumJump && !ctx.badPremium;
  return !!(
    ctx.trendRegime &&
    relaxedTrendRegime &&
    confOk &&
    sideOk &&
    timingOk &&
    structureOk &&
    distOk &&
    executionClean &&
    !ctx.extended &&
    !emaGate.hardBlock &&
    !ctx.positionOpen &&
    !ctx.sideLocked
  );
}
function getContSafetyBlock(ctx){
  var relaxSqueeze = shouldRelaxContinuationSqueeze(ctx);
  var emaGate = getContinuationEmaGate(ctx);
  if(ctx.squeezeBlocked && !relaxSqueeze) return 'BB_SQUEEZE';
  if(ctx.positionOpen) return 'POSITION_OPEN';
  if(ctx.sideLocked) return 'SIDE_LOCK';
  if(ctx.badSpread) return 'SPREAD';
  if(ctx.badPremiumJump) return 'PREMIUM_JUMP';
  if(ctx.badPremium) return 'PREMIUM_SANITY';
  if(ctx.extended) return 'EXTENDED';
  if(emaGate.hardBlock) return emaGate.reason || 'EMA_FLAT';
  return '';
}
function getRsiDirectionalRegime(r9){
  if(r9 === null || r9 === undefined) return 'NEUTRAL';
  if(r9 >= 55) return 'BULL';
  if(r9 <= 45) return 'BEAR';
  return 'NEUTRAL';
}
function getContPermission(ctx){
  var trendOk = !!ctx.trendRegime;
  var emaGate = getContinuationEmaGate(ctx);
  var sideOk = !!emaGate.sideOk;
  var hardVwapOk = ctx.direction === 'CALL' ? !!ctx.aboveVwap : !!ctx.belowVwap;
  var persistenceOk = !!ctx.persistence;
  var trueDemoMode = isTrueDemoMode();
  var strictMode = ctx.rsiMode === 'STRICT';
  // In true demo, STRICT should be a confidence penalty, not a hard kill switch.
  var modeOk = !strictMode || trueDemoMode;
  var structureTimingOk = !!(ctx.candleAligned && ctx.structureGood);
  // Persistence is no longer a permission requirement. It is a trend-confidence input only.
  var timingOk = !!(ctx.pullbackRejected || ctx.vwapRejected || structureTimingOk);
  var dist = ctx.distFromVwapPct;
  var relaxedTrendRegime = !!(ctx.dayType === 'TREND_DAY' || ctx.dayType === 'GAP_TREND_DAY' || ctx.dayType === 'STRONG_TREND');
  var relaxSqueeze = shouldRelaxContinuationSqueeze(ctx);
  var strongDirectionalRsi = ctx.direction === 'CALL' ? (ctx.r9 >= 58) : (ctx.r9 <= 42);

  var regimeState = 'OPPOSED';
  if(ctx.direction === 'CALL'){
    if(ctx.rsiRegime === 'BULL') regimeState = 'MATCH';
    else if(ctx.rsiRegime === 'NEUTRAL') regimeState = 'NEUTRAL';
  } else {
    if(ctx.rsiRegime === 'BEAR') regimeState = 'MATCH';
    else if(ctx.rsiRegime === 'NEUTRAL') regimeState = 'NEUTRAL';
  }

  var strongTrendContext = !!(
    trendOk && sideOk && relaxedTrendRegime && !ctx.extended &&
    (regimeMatchesDirection(ctx.direction, ctx.rsiRegime) || strongDirectionalRsi)
  );

  var distHardLimit    = strongTrendContext ? 1.85 : (relaxedTrendRegime ? 1.20 : 0.90);
  var distSoftLimit    = strongTrendContext ? 1.35 : (relaxedTrendRegime ? 1.00 : 0.78);
  var extremeDistLimit = strongTrendContext ? 4.50 : (relaxedTrendRegime ? 2.80 : 1.05);
  var extremeDistBlock = (dist !== null && dist !== undefined && dist > extremeDistLimit);

  var softRetraceOk = false;
  var softTrendOk = false;
  var softVwapTrendOk = false;
  var vwapNearOk = false;
  var vwapStretchOk = false;
  var softCandleOk = false;
  var softStructureOk = false;
  var continuationOverrideOk = false;
  var penalty = 0;
  var fail = [];

  if(modeOk && !ctx.extended && dist !== null && dist !== undefined && dist <= 0.40){
    if(ctx.direction === 'CALL') softRetraceOk = !!(ctx.emaBull && ctx.r9 >= 52 && ctx.r9 <= 72);
    else softRetraceOk = !!(ctx.emaBear && ctx.r9 <= 48 && ctx.r9 >= 28);
  }

  if(modeOk && !ctx.extended && dist !== null && dist !== undefined && dist <= distSoftLimit){
    softTrendOk = !!(trendOk && sideOk && (structureTimingOk || ctx.structureGood || ctx.candleAligned));
    if(softTrendOk && !hardVwapOk && !persistenceOk && !softRetraceOk){
      penalty = Math.min(penalty, -0.15);
    }
  }

  if(modeOk && !ctx.extended && dist !== null && dist !== undefined && dist <= 0.30){
    vwapNearOk = !!(trendOk && sideOk);
  }

  if(modeOk && !ctx.extended && trendOk && sideOk && (structureTimingOk || ctx.structureGood) && timingOk && dist !== null && dist !== undefined && dist <= 0.65){
    softVwapTrendOk = true;
    penalty = Math.min(penalty, -0.10);
  }

  if(modeOk && !ctx.extended && relaxedTrendRegime && trendOk && sideOk && !hardVwapOk && !persistenceOk && (timingOk || structureTimingOk || ctx.candleAligned || ctx.structureGood) && dist !== null && dist !== undefined && dist > distSoftLimit && dist <= distHardLimit){
    vwapStretchOk = true;
    penalty = Math.min(penalty, dist > 1.55 ? -0.25 : -0.15);
  }

  if(trendOk && sideOk && (timingOk || structureTimingOk) && ctx.structureGood && !ctx.candleAligned){
    softCandleOk = true;
    penalty = Math.min(penalty, -0.08);
  }
  if(trendOk && sideOk && (timingOk || structureTimingOk) && ctx.candleAligned && !ctx.structureGood){
    softStructureOk = true;
    penalty = Math.min(penalty, -0.08);
  }

  var regimeSupport = regimeState !== 'OPPOSED';
  var vwapLocationSupport = !!(hardVwapOk || softRetraceOk || softTrendOk || softVwapTrendOk || vwapNearOk || vwapStretchOk);
  var vwapSupport = !!vwapLocationSupport;
  var candleSupport = !!(ctx.candleAligned || softCandleOk);
  var structureSupport = !!(ctx.structureGood || softStructureOk);
  var timingSupport = !!(timingOk || structureTimingOk);

  var supportCount = 0;
  if(regimeSupport) supportCount++;
  if(vwapSupport) supportCount++;
  if(timingSupport) supportCount++;
  if(candleSupport) supportCount++;
  if(structureSupport) supportCount++;

  var shapeCount = 0;
  if(timingSupport) shapeCount++;
  if(candleSupport) shapeCount++;
  if(structureSupport) shapeCount++;

  var contextSupportCount = 0;
  if(vwapLocationSupport) contextSupportCount++;
  if(persistenceOk) penalty = Math.min(penalty, -0.05);
  if(timingSupport) contextSupportCount++;
  if(regimeSupport) contextSupportCount++;

  var hasTrendContinuationShape = !!(strongTrendContext && candleSupport && structureSupport && timingSupport);
  if(hasTrendContinuationShape && !vwapSupport && !extremeDistBlock && (dist === null || dist === undefined || dist <= distHardLimit)){
    continuationOverrideOk = true;
    penalty = Math.min(penalty, -0.22);
  }

  if(regimeState === 'NEUTRAL') penalty = Math.min(penalty, -0.08);
  else if(regimeState === 'OPPOSED') penalty = Math.min(penalty, strongTrendContext ? -0.12 : -0.22);
  if(relaxSqueeze) penalty = Math.min(penalty, -0.08);
  if(emaGate.softFlat) penalty = Math.min(penalty, emaGate.penalty);

  var distOk = !extremeDistBlock && ((dist === null || dist === undefined) ? true : (dist <= distHardLimit || vwapStretchOk || continuationOverrideOk));

  var permissionScore = 0;
  if(regimeState === 'MATCH') permissionScore += 1.00;
  else if(regimeState === 'NEUTRAL') permissionScore += 0.52;
  else if(strongTrendContext) permissionScore += 0.35;
  if(vwapLocationSupport) permissionScore += 0.80;
  else if(strongTrendContext && distOk) permissionScore += 0.35;
  if(persistenceOk) permissionScore += 0.20;
  if(timingOk) permissionScore += 0.90;
  else if(structureTimingOk) permissionScore += 0.65;
  else if(ctx.candleAligned || ctx.structureGood) permissionScore += 0.35;
  if(candleSupport) permissionScore += 0.55;
  if(structureSupport) permissionScore += 0.55;
  if(strongTrendContext) permissionScore += 0.35;
  if(relaxSqueeze) permissionScore += 0.15;
  if(continuationOverrideOk) permissionScore += 0.35;
  if(sideOk && trendOk && contextSupportCount >= 2) permissionScore += 0.20;
  if(sideOk && trendOk && shapeCount >= 2) permissionScore += 0.15;
  if(emaGate.softFlat) permissionScore += emaGate.supportBonus || 0;
  permissionScore = +permissionScore.toFixed(2);

  var permissionThreshold = 2.10;
  if(relaxedTrendRegime) permissionThreshold = 1.95;
  if(strongTrendContext) permissionThreshold = 1.80;
  if(strictMode) permissionThreshold += (trueDemoMode ? 0.08 : 0.20);
  if(regimeState === 'OPPOSED' && !strongTrendContext) permissionThreshold += 0.10;
  if(emaGate.softFlat) permissionThreshold += 0.10;
  if(sideOk && trendOk && contextSupportCount >= 2) permissionThreshold -= 0.10;
  if(sideOk && trendOk && shapeCount >= 2) permissionThreshold -= 0.10;
  permissionThreshold = +Math.max(1.65, permissionThreshold).toFixed(2);

  var minContextSupport = strongTrendContext ? 1 : 2;
  var minShapeSupport = (strongTrendContext && contextSupportCount >= 2) ? 0 : 1;
  // Keep demo slightly forgiving on scoring, but do not lower raw shape/context
  // requirements for continuation auto-trading. Earlier versions let weak
  // VWAP_SOFT / CANDLE_SOFT setups pass too easily in demo and those became
  // instant emergency exits.

  // Permission rebalance:
  // strong EMA-aligned continuation setups should pass with enough evidence,
  // not only near-perfect agreement across every support layer.
  var allow = !!(
    modeOk && !ctx.extended && trendOk && sideOk && !extremeDistBlock &&
    permissionScore >= permissionThreshold &&
    (contextSupportCount >= minContextSupport || continuationOverrideOk) &&
    (shapeCount >= minShapeSupport || continuationOverrideOk)
  );

  if(!trendOk) fail.push('TREND');
  if(emaGate.reason === 'EMA_FLAT_SOFT') fail.push('EMA_FLAT_SOFT');
  else if(!sideOk) fail.push('EMA_SIDE_MISMATCH');
  if(strictMode && !trueDemoMode) fail.push('STRICT_MODE');
  else if(strictMode && trueDemoMode) fail.push('STRICT_MODE_SOFT');
  if(ctx.extended) fail.push('EXTENDED');
  if(regimeState === 'NEUTRAL') fail.push('RSI_REGIME_SOFT_NEUTRAL');
  if(regimeState === 'OPPOSED') fail.push('RSI_REGIME_SOFT_OPPOSED');
  if(!vwapLocationSupport && !continuationOverrideOk) fail.push('VWAP_SUPPORT');
  if(!timingSupport) fail.push('TIMING');
  if(!candleSupport) fail.push('CANDLE');
  if(!structureSupport) fail.push('STRUCTURE');
  if(extremeDistBlock) fail.push('VWAP_DIST_EXTREME');
  else if(!distOk) fail.push('VWAP_DIST');
  else if(vwapStretchOk) fail.push('VWAP_STRETCH_SOFT');
  if(!allow && contextSupportCount < minContextSupport && !continuationOverrideOk) fail.push('CONTEXT_'+contextSupportCount+'/'+minContextSupport);
  if(!allow && shapeCount < minShapeSupport && !continuationOverrideOk) fail.push('SHAPE_'+shapeCount+'/'+minShapeSupport);
  if(allow && continuationOverrideOk) fail.push('CONTINUATION_MODE_OVERRIDE');
  if(allow && regimeState !== 'MATCH') fail.push('REGIME_OVERRIDE_'+regimeState);
  if(allow && supportCount < 5) fail.push('SUPPORT_'+supportCount+'/5');
  if(allow && shapeCount < 3) fail.push('SHAPE_'+shapeCount+'/3');

  var thresholdPassed = permissionScore >= permissionThreshold;
  var allowNearMiss = !thresholdPassed && modeOk && !ctx.extended && trendOk && sideOk && !extremeDistBlock && contextSupportCount >= 1 && shapeCount >= 1 && permissionScore >= Math.max(1.35, +(permissionThreshold * 0.72).toFixed(2));
  // Distance stretch is intentionally no longer a hard-rule block unless it reaches the
  // extreme risk bucket. That keeps VWAP/persistence/location as soft scoring inputs.
  var blockedByHardRule = !!(!trendOk || emaGate.hardBlock || (!modeOk && !trueDemoMode) || ctx.extended || extremeDistBlock);
  if(allowNearMiss){
    allow = true;
    penalty = Math.min(penalty, -0.12);
  }
  var supportFlags = [
    trendOk ? 'TREND_OK' : '',
    sideOk ? (ctx.direction === 'CALL' ? 'EMA_BULL_SUPPORT' : 'EMA_BEAR_SUPPORT') : '',
    hardVwapOk ? (ctx.direction === 'CALL' ? 'ABOVE_VWAP' : 'BELOW_VWAP') : '',
    persistenceOk ? 'PERSISTENCE_OK' : ''
  ].filter(Boolean);
  return {
    allow: allow,
    trendOk: !!trendOk,
    sideOk: !!sideOk,
    modeOk: !!modeOk,
    distOk: !!distOk,
    extended: !!ctx.extended,
    extremeDistBlock: !!extremeDistBlock,
    blockedByHardRule: blockedByHardRule,
    supportFlags: supportFlags,
    thresholdPassed: thresholdPassed,
    allowNearMiss: allowNearMiss,
    regimeSupport: !!regimeSupport,
    vwapLocationSupport: !!vwapLocationSupport,
    contextSupportCount: contextSupportCount,
    vwapSupport: !!vwapSupport,
    candleSupport: !!candleSupport,
    structureSupport: !!structureSupport,
    hardVwapOk: !!hardVwapOk,
    persistenceOk: !!persistenceOk,
    softRetraceOk: !!softRetraceOk,
    softTrendOk: !!softTrendOk,
    softVwapTrendOk: !!softVwapTrendOk,
    vwapNearOk: !!vwapNearOk,
    vwapStretchOk: !!vwapStretchOk,
    softCandleOk: !!softCandleOk,
    softStructureOk: !!softStructureOk,
    continuationOverrideOk: !!continuationOverrideOk,
    relaxSqueeze: !!relaxSqueeze,
    strongTrendContext: !!strongTrendContext,
    structureTimingOk: !!structureTimingOk,
    timingOk: !!timingOk,
    timingSupport: !!timingSupport,
    regimeState: regimeState,
    supportCount: supportCount,
    shapeCount: shapeCount,
    permissionScore: permissionScore,
    permissionThreshold: permissionThreshold,
    penalty: penalty,
    reasons: fail,
    reasonText: fail.length ? fail.join(',') : 'OK'
  };
}
function regimeMatchesDirection(direction, rsiRegime){
  if(direction === 'CALL') return rsiRegime === 'BULL';
  if(direction === 'PUT') return rsiRegime === 'BEAR';
  return false;
}

function scoreContQuality(ctx){
  var score = 0;
  var parts = [];
  function add(name, val){
    if(!val) return;
    score += val;
    parts.push(name+':' + (val>=0?'+':'') + val.toFixed(2));
  }
  add('MODE', getContModeBonus(ctx.rsiMode));
  add('LOC', ctx.locationScore || 0);
  var rej = 0;
  if(ctx.pullbackRejected) rej += 0.95;
  if(ctx.vwapRejected) rej += 0.75;
  add('REJ', rej);
  add('CANDLE', ctx.candleAligned ? 0.45 : -0.20);
  add('STRUCT', ctx.structureGood ? 0.55 : -0.10);
  var emaGate = getContinuationEmaGate(ctx);
  if(emaGate.softFlat) add('EMA_FLAT_SOFT', emaGate.penalty || -0.22);

  // Continuation-quality layer:
  // favor early structured pullbacks, penalize late extended chase entries.
  var r9q = ctx.r9 || 50;
  var noPullback = !ctx.pullbackRejected && !ctx.vwapRejected;
  var distE9 = (ctx.distFromE9Pct === null || ctx.distFromE9Pct === undefined) ? null : +ctx.distFromE9Pct;
  var distVwap = (ctx.distFromVwapPct === null || ctx.distFromVwapPct === undefined) ? null : +ctx.distFromVwapPct;
  var barsRun = Math.max(0, ctx.barsRun || 0);
  var chaseRisk = false;
  var fastFailRisk = false;
  var reversalRisk = false;
  var churnRisk = false;
  var stretchedRsi = false;

  // RSI peak/trough quality penalty — fires when entering near RSI exhaustion zone
  // WITHOUT a genuine pullback.
  if(noPullback){
    if(ctx.direction === 'CALL'){
      if(r9q >= 64){
        add('RSI_PEAK', -0.60);
        stretchedRsi = true;
      } else if(r9q > 62){
        add('RSI_PEAK', -0.38);
        stretchedRsi = true;
      }
    } else {
      if(r9q <= 36){
        add('RSI_TROUGH', -0.60);
        stretchedRsi = true;
      } else if(r9q < 38){
        add('RSI_TROUGH', -0.38);
        stretchedRsi = true;
      }
    }
  }

  if(ctx.trendRegime){
    var balancedPullback = !!(
      (ctx.pullbackRejected || ctx.vwapRejected) &&
      (distE9 === null || (distE9 >= 0.08 && distE9 <= 0.55)) &&
      (distVwap === null || distVwap <= 0.75)
    );
    if(balancedPullback) add('PB_QUALITY', 0.40);

    var earlyContinuation = !!(
      (ctx.pullbackRejected || ctx.vwapRejected || ctx.structureGood) &&
      barsRun > 0 && barsRun <= 2 &&
      !ctx.extended
    );
    if(earlyContinuation) add('EARLY_LEG', 0.25);

    if(noPullback && barsRun >= 3){
      add('CHASE_RUN', -0.45);
      chaseRisk = true;
    }
    if(noPullback && distE9 !== null && distE9 > 0.45){
      add('CHASE_E9', distE9 > 0.70 ? -0.55 : -0.30);
      chaseRisk = true;
    }
    if(noPullback && distVwap !== null && distVwap > 0.75){
      add('CHASE_VWAP', distVwap > 1.10 ? -0.50 : -0.25);
      chaseRisk = true;
    }
    if(noPullback && ctx.nearDayExtreme && barsRun >= 2){
      add('DAY_EXTREME_CHASE', -0.25);
      chaseRisk = true;
    }

    // Anti fast-fail logic:
    // stretched RSI + stretched VWAP + no pullback is the most common immediate failure shape.
    if(noPullback && stretchedRsi && distVwap !== null && distVwap > 0.80){
      add('FASTFAIL_SHAPE', distVwap > 1.05 ? -0.70 : -0.45);
      fastFailRisk = true;
      chaseRisk = true;
    }

    if(!ctx.structureGood && !ctx.pullbackRejected && !ctx.vwapRejected && ctx.persistence){
      add('WEAK_CONT_SHAPE', -0.28);
      reversalRisk = true;
    }
    if(!ctx.structureGood && ctx.candleAligned && noPullback){
      add('REVERSAL_RISK', -0.22);
      reversalRisk = true;
    }
    if(!ctx.structureGood && !ctx.candleAligned){
      add('NO_SHAPE', -0.35);
      churnRisk = true;
    }
    if(chaseRisk && !ctx.structureGood) add('CHASE_SHAPE', -0.20);
    if(churnRisk && !ctx.persistence) add('CHURN_RISK', -0.18);
  }

  return {
    total:+score.toFixed(2),
    parts:parts.join(' '),
    chaseRisk:!!chaseRisk,
    fastFailRisk:!!fastFailRisk,
    reversalRisk:!!reversalRisk,
    churnRisk:!!churnRisk,
    stretchedRsi:!!stretchedRsi,
    noPullback:!!noPullback
  };
}


function getLiveSignalSource(){
  if(S && S.liveSignal && S.liveSignal.setupType) return S.liveSignal.setupType;
  return S.fnoEntrySrc || '';
}
function setLiveSignalSource(setupType, extras){
  var st = String(setupType || '');
  S.liveSignal = Object.assign({}, S.liveSignal || {}, extras || {}, {
    setupType: st,
    setupFamily: getSetupFamilyName(st)
  });
  S.fnoEntrySrc = st;
  return st;
}
function clearLiveSignalSource(){
  S.liveSignal = Object.assign({}, S.liveSignal || {}, { setupType:'', setupFamily:'' });
  S.fnoEntrySrc = '';
}
function getPendingEntryContext(){
  return S.pendingEntry || null;
}
function armPendingEntryFromSignal(x){
  if(!x) return null;
  var setupType = String((x.setupType || x.source || getLiveSignalSource() || '')).trim();
  var ctx = {
    side: x.sig || x.side || '',
    setupType: setupType,
    setupFamily: getSetupFamilyName(setupType),
    reason: x.reason || '',
    confidence: Number.isFinite(+x.conf) ? +x.conf : 0,
    score: x.sig === 'PUT' ? +(x.entryScorePut || 0) : +(x.entryScoreCall || 0),
    r9: Number.isFinite(+x.r9) ? +x.r9 : null,
    armedAt: Date.now(),
    signalSnapshot: {
      sig: x.sig || '',
      state: x.state || '',
      dayType: S.dayType || '',
      dayConf: +(S.dayConf || 0),
      e9: Number.isFinite(+x.e9) ? +x.e9 : null,
      e20: Number.isFinite(+x.e20) ? +x.e20 : null,
      vw: Number.isFinite(+x.vw) ? +x.vw : null,
      r9: Number.isFinite(+x.r9) ? +x.r9 : null
    }
  };
  S.pendingEntry = ctx;
  return ctx;
}
function getExecutionEntryContext(fallbackSide, fallbackRsi){
  var pending = getPendingEntryContext();
  var lastSig = S._lastSig || {};
  var setupType = String((pending && pending.setupType) || lastSig.setupType || getLiveSignalSource() || '').trim();
  var side = (pending && pending.side) || lastSig.sig || fallbackSide || '';
  var reason = (pending && pending.reason) || lastSig.reason || '';
  var confidence = (pending && Number.isFinite(+pending.confidence)) ? +pending.confidence : (Number.isFinite(+lastSig.conf) ? +lastSig.conf : 0);
  var score = (pending && Number.isFinite(+pending.score)) ? +pending.score : (side === 'PUT' ? +(lastSig.entryScorePut || 0) : +(lastSig.entryScoreCall || 0));
  var r9 = (pending && pending.r9 != null) ? pending.r9 : (Number.isFinite(+fallbackRsi) ? +fallbackRsi : (Number.isFinite(+lastSig.r9) ? +lastSig.r9 : null));
  var signalSnapshot = (pending && pending.signalSnapshot) || {
    sig: lastSig.sig || side || '',
    state: lastSig.state || '',
    dayType: S.dayType || '',
    dayConf: +(S.dayConf || 0),
    e9: Number.isFinite(+lastSig.e9) ? +lastSig.e9 : null,
    e20: Number.isFinite(+lastSig.e20) ? +lastSig.e20 : null,
    vw: Number.isFinite(+lastSig.vw) ? +lastSig.vw : null,
    r9: Number.isFinite(+lastSig.r9) ? +lastSig.r9 : r9
  };
  return {
    side: side,
    setupType: setupType,
    setupFamily: getSetupFamilyName(setupType),
    reason: reason,
    confidence: confidence,
    score: score,
    r9: r9,
    signalSnapshot: signalSnapshot,
    sourceForLogs: setupType || getLiveSignalSource() || 'UNKNOWN'
  };
}
function getOpenTradeSetupType(pos){
  pos = pos || S.fnoPos || null;
  if(pos && pos.setupType) return String(pos.setupType || '');
  return '';
}
function getOpenTradeSetupFamily(pos){
  return getSetupFamilyName(getOpenTradeSetupType(pos));
}
function updateOpenTradeSetupType(nextSetupType){
  if(!S.fnoPos) return '';
  var st = String(nextSetupType || '');
  S.fnoPos.setupType = st;
  S.fnoPos.setupFamily = getSetupFamilyName(st);
  return st;
}
function getOpenTradeContext(){
  var pos = S.fnoPos || null;
  if(!pos) return null;
  return {
    type: getOpenTradeSetupType(pos),
    family: getOpenTradeSetupFamily(pos),
    reason: pos.entryReason || '',
    signalSnapshot: pos.entrySignalSnapshot || null
  };
}

function getRecentSameSideExit(side){
  if(!side || S.lastExitType !== side) return null;
  var meta = S.lastExitMeta || null;
  return {
    side: side,
    ts: meta && meta.ts ? meta.ts : (S._lastExitTime || 0),
    pnl: meta && Number.isFinite(+meta.pnl) ? +meta.pnl : 0,
    reason: meta && meta.reason ? String(meta.reason) : '',
    quality: String(S.lastExitQuality || ''),
    index: Number.isFinite(+S.lastExitIndex) ? +S.lastExitIndex : 0,
    premium: Number.isFinite(+S.lastExitPremium) ? +S.lastExitPremium : 0
  };
}
function getContinuationBreakBuffer(side, snap){
  var arr = (snap && snap.allCandles) || [];
  var a = 0;
  try{ a = typeof atr === 'function' ? +(atr(arr, 14) || 0) : 0; }catch(_e){ a = 0; }
  var px = +(snap && snap.ltp || S.ltp || 0);
  var floor = side === 'CALL' ? 10 : 10;
  var atrBuf = a > 0 ? (a * 0.12) : 0;
  var pxBuf = px > 0 ? (px * 0.00018) : 0;
  return +Math.max(floor, atrBuf, pxBuf).toFixed(2);
}

function deriveContinuationMaturityPhase(side, snap, opp){
  var r9 = +(snap && snap.r9 || 0);
  var barsRun = side === 'CALL' ? countRecentBullBars((snap && snap.allCandles) || []) : countRecentBearBars((snap && snap.allCandles) || []);
  var exh = +(opp && opp.exhaustionScore || 0);
  if(exh >= 1.35) return 'EXHAUSTION';
  if(barsRun >= 4 || exh >= 0.95) return 'LATE';
  if(barsRun >= 2) return 'MID';
  if((side === 'CALL' && r9 >= 66) || (side === 'PUT' && r9 <= 34)) return 'LATE';
  return 'EARLY';
}
function evaluateResumeRenewalState(side, snap, opp){
  var recentExit = getRecentSameSideExit(side);
  var cur = snap && snap.curCdl ? snap.curCdl : null;
  var prev = snap && snap.prevCdl ? snap.prevCdl : null;
  var price = +(snap && snap.ltp || 0);
  var ema9 = +(snap && snap.ema9 || 0);
  var vwap = +(snap && snap.vwap || 0);
  var maturityPhase = deriveContinuationMaturityPhase(side, snap, opp);
  var barsRun = side === 'CALL' ? countRecentBullBars((snap && snap.allCandles) || []) : countRecentBearBars((snap && snap.allCandles) || []);
  var buffer = getContinuationBreakBuffer(side, snap);
  var renewedBreak = false;
  var reclaimClose = false;
  var momentumRepair = false;
  if(cur && prev){
    if(side === 'CALL'){
      renewedBreak = cur.h > prev.h && cur.c >= prev.h;
      reclaimClose = cur.c >= Math.max(prev.h, ema9, vwap);
      momentumRepair = cur.c >= cur.o && price >= ema9;
    } else {
      renewedBreak = cur.l < prev.l && cur.c <= prev.l;
      reclaimClose = cur.c <= Math.min(prev.l, ema9, vwap || prev.l);
      momentumRepair = cur.c <= cur.o && price <= ema9;
    }
  }
  if(recentExit && recentExit.index > 0 && cur){
    if(side === 'CALL' && cur.h > recentExit.index + buffer) renewedBreak = true;
    if(side === 'PUT' && cur.l < recentExit.index - buffer) renewedBreak = true;
  }
  var renewalQualified = !!(opp && opp.reclaimActive) && trendStructureIntact(side, snap) && reclaimClose && momentumRepair && (renewedBreak || barsRun <= 2);
  var baseLate = (maturityPhase === 'LATE' || maturityPhase === 'EXHAUSTION' || +(opp && opp.exhaustionScore || 0) >= 1.0 || barsRun >= 4);
  if(recentExit && recentExit.pnl > 0 && recentExit.ts && (Date.now() - recentExit.ts) <= 120000 && !renewedBreak){
    renewalQualified = false;
  }
  return {
    maturityPhase: maturityPhase,
    barsRun: barsRun,
    renewedBreak: !!renewedBreak,
    reclaimClose: !!reclaimClose,
    momentumRepair: !!momentumRepair,
    renewalQualified: !!renewalQualified,
    baseLate: !!baseLate
  };
}
function computeContinuationFreshness(side, snap, meta){
  meta = meta || {};
  var price = +(snap && snap.ltp || 0);
  var prev = snap && snap.prevCdl ? snap.prevCdl : null;
  var cur = snap && snap.curCdl ? snap.curCdl : null;
  var vwap = +(snap && snap.vwap || 0);
  var r9 = +(snap && snap.r9 || 0);
  var barsRun = +(meta.barsRun || 0);
  var recentExit = getRecentSameSideExit(side);
  var reasonBits = [];
  var blockReason = '';
  var label = 'CONTINUATION';
  var scoreAdj = 0;
  var sizeMult = 1.0;
  var ageMs = recentExit && recentExit.ts ? (Date.now() - recentExit.ts) : 0;
  var buffer = getContinuationBreakBuffer(side, snap);
  var freshBreak = false;
  var oppType = String(meta.opportunityType || '').toUpperCase();
  var isResume = oppType === 'PULLBACK_RESUME';
  var reclaimReady = !!meta.reclaimActive;
  var renewalQualified = !isResume || !!meta.renewalQualified;
  var lateByRsi = side === 'CALL' ? r9 >= 67 : (r9 > 0 && r9 <= 33);
  var lateByVwap = false;
  if(price > 0 && vwap > 0){
    var distVwapPct = Math.abs((price - vwap) / vwap) * 100;
    lateByVwap = distVwapPct >= 0.85;
  }
  var lateByMaturity = String(meta.maturityPhase || '').toUpperCase() === 'LATE' || String(meta.maturityPhase || '').toUpperCase() === 'EXHAUSTION' || !!meta.lateEntry;
  var lateByExhaustion = +(meta.exhaustionScore || 0) >= 1.0;
  var lateByBars = barsRun >= 4;
  if(cur && prev){
    if(side === 'CALL') freshBreak = cur.h > prev.h && cur.c >= prev.h;
    else freshBreak = cur.l < prev.l && cur.c <= prev.l;
  }
  if(recentExit && recentExit.index > 0 && cur){
    if(side === 'CALL' && cur.h > (recentExit.index + buffer)) freshBreak = true;
    if(side === 'PUT' && cur.l < (recentExit.index - buffer)) freshBreak = true;
  }
  if(isResume && !renewalQualified){
    label = 'RECYCLED';
    scoreAdj = -1.7;
    sizeMult = 0;
    blockReason = 'RESUME_RENEWAL_NOT_CONFIRMED';
    reasonBits.push('resume lacks structural renewal');
  } else if(recentExit && ageMs <= 120000 && !freshBreak && reclaimReady){
    label = 'RECYCLED';
    scoreAdj = -1.6;
    sizeMult = 0;
    blockReason = 'RECYCLED_AFTER_EXIT';
    reasonBits.push('same-side recent exit without fresh break');
  } else if(recentExit && ageMs <= 90000 && recentExit.pnl > 0 && !freshBreak){
    label = 'RECYCLED';
    scoreAdj = -1.4;
    sizeMult = 0;
    blockReason = 'SAME_SIDE_REENTRY_NO_NEW_STRUCTURE';
    reasonBits.push('profit exit too recent without new structure');
  } else if(isResume && !!meta.baseLate && !freshBreak){
    label = 'LATE';
    scoreAdj = -1.15;
    sizeMult = 0;
    blockReason = 'LATE_RESUME_NO_RENEWAL';
    reasonBits.push('base continuation already late');
  } else if(lateByMaturity || lateByExhaustion || lateByBars || lateByRsi || lateByVwap){
    label = 'LATE';
    scoreAdj = -1.05;
    sizeMult = 0;
    blockReason = 'LATE_CONTINUATION';
    if(lateByMaturity) reasonBits.push('late maturity');
    if(lateByExhaustion) reasonBits.push('exhaustion');
    if(lateByBars) reasonBits.push('extended bar run');
    if(lateByRsi) reasonBits.push('RSI stretched');
    if(lateByVwap) reasonBits.push('VWAP distance stretched');
  } else if(reclaimReady){
    label = 'RECLAIM';
    scoreAdj = isResume ? 0.22 : 0.45;
    sizeMult = String(meta.reclaimStrength || '') === 'STRONG' ? (isResume ? 0.88 : 1.0) : (isResume ? 0.72 : 0.82);
    reasonBits.push(isResume ? 'renewed pullback reclaim' : 'pullback reclaim');
  } else if(freshBreak){
    label = 'FRESH_BREAK';
    scoreAdj = 0.6;
    sizeMult = 1.0;
    reasonBits.push('fresh structural break');
  } else {
    label = 'CONTINUATION';
    scoreAdj = 0.05;
    sizeMult = 0.68;
    reasonBits.push('trend intact but not fresh');
  }
  return {
    label: label,
    scoreAdj: +scoreAdj.toFixed(2),
    sizeMult: +Math.max(0, Math.min(1, sizeMult)).toFixed(2),
    block: !!blockReason,
    blockReason: blockReason,
    recentExitAgeMs: ageMs || 0,
    freshBreak: !!freshBreak,
    reclaimReady: !!reclaimReady,
    reason: reasonBits.join(', ')
  };
}
function applyContinuationFreshnessToCandidate(candidate, snap){
  if(!candidate || candidate.family !== 'TREND_CONT') return candidate;
  var m = candidate.meta || {};
  var fr = computeContinuationFreshness(candidate.side, snap, {
    opportunityType: candidate.opportunityType || m.opportunityType || '',
    reclaimActive: !!m.reclaimActive,
    reclaimStrength: m.reclaimStrength || '',
    maturityPhase: m.maturityPhase || '',
    exhaustionScore: +(m.exhaustionScore || 0),
    lateEntry: !!m.lateEntry,
    barsRun: +(m.barsRun || 0),
    renewalQualified: !!m.renewalQualified,
    baseLate: !!m.baseLate
  });
  candidate.meta = Object.assign({}, m, {
    freshness: fr.label,
    freshnessReason: fr.reason,
    freshnessScoreAdj: fr.scoreAdj,
    freshnessSizeMult: fr.sizeMult,
    freshnessBlocked: fr.block,
    freshnessBlockReason: fr.blockReason,
    freshBreak: fr.freshBreak,
    recentExitAgeMs: fr.recentExitAgeMs
  });
  if(fr.label === 'RECLAIM') candidate.baseScore = +(candidate.baseScore + 0.10).toFixed(2);
  else if(fr.label === 'FRESH_BREAK') candidate.baseScore = +(candidate.baseScore + 0.18).toFixed(2);
  return candidate;
}

function getSetupFamilyName(setupType){
  var st = String(setupType || '').toUpperCase();
  if(st.indexOf('TREND_CONT_') === 0) return 'TREND_CONT';
  if(st.indexOf('RSI_PULLBACK_CALL_EARLY') === 0) return 'RSI_P1_EARLY';
  if(st.indexOf('RSI_BOUNCE_PUT_EARLY') === 0) return 'RSI_P1_EARLY';
  if(st.indexOf('RSI_PULLBACK_CALL') === 0) return 'RSI_P1';
  if(st.indexOf('RSI_BOUNCE_PUT') === 0) return 'RSI_P1';
  if(st.indexOf('RSI_REVERSAL_CALL') === 0) return 'RSI_P1';
  if(st.indexOf('RSI_REVERSAL_PUT') === 0) return 'RSI_P1';
  if(st.indexOf('RSI_P1_EARLY') === 0) return 'RSI_P1_EARLY';
  if(st.indexOf('RSI_P1') === 0) return 'RSI_P1';
  if(st.indexOf('RSI_P2') === 0) return 'RSI_P2';
  if(st.indexOf('RSI_ROCKET') === 0) return 'RSI_ROCKET';
  if(st.indexOf('BB_') === 0 || st.indexOf('BBSQ') === 0 || st.indexOf('BB_SQ') === 0) return 'BB_BREAKOUT';
  return st || 'UNKNOWN';
}

function buildExecutionEdgeProfile(side, x, setupType, setupQuality){
  var st = String(setupType || '').toUpperCase();
  var fam = getSetupFamilyName(st);
  var trendRegime = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
  var dayConf = +(S.dayConf || 0);
  var volRatio = (S._rsiSnapshot && S._rsiSnapshot.volRatio != null) ? +(S._rsiSnapshot.volRatio || 0) : null;
  var bid = side === 'CALL' ? S.fnoCeBid : S.fnoPeBid;
  var ask = side === 'CALL' ? S.fnoCeAsk : S.fnoPeAsk;
  var premium = getEntryPremiumForSide(side);
  var spreadPct = getSpreadPct(bid, ask, premium);
  var liveRangePct = 0;
  if(x && x.h && x.l && S.ltp) liveRangePct = Math.abs((x.h - x.l) / S.ltp) * 100;

  var profile = {
    family: fam,
    score: 0,
    threshold: 4.4,
    spreadPct: spreadPct,
    liveRangePct: liveRangePct,
    volRatio: volRatio,
    premium: premium,
    notes: [],
    hardBlock: '',
    pass: true,
    blocker: '',
    softBlock: ''
  };

  if(!premium || premium <= 0){
    profile.hardBlock = 'Option premium unavailable';
    profile.blocker = 'PREMIUM_UNAVAILABLE';
    profile.pass = false;
    return profile;
  }

  if(fam === 'TREND_CONT'){
    profile.threshold = 5.2;
    if(st.indexOf('_STANDARD') > -1){
      profile.hardBlock = 'v75 continuation policy — standard continuation is detect-only';
      profile.blocker = 'CONT_LOCKDOWN';
      profile.pass = false;
      return profile;
    }
    if(!trendRegime){
      profile.hardBlock = 'Continuation requires TREND_DAY / GAP_TREND_DAY';
      profile.blocker = 'DAY_MODE';
      profile.pass = false;
      return profile;
    }
    if(dayConf < 58){
      profile.hardBlock = 'Continuation confidence too low ('+dayConf+'% < 58%)';
      profile.blocker = 'DAY_CONFIDENCE';
      profile.pass = false;
      return profile;
    }
  } else if(st.indexOf('RSI_PULLBACK_CALL_EARLY') === 0 || st.indexOf('RSI_BOUNCE_PUT_EARLY') === 0 || fam === 'RSI_P1_EARLY'){
    profile.threshold = 4.7;
  } else if(st.indexOf('RSI_PULLBACK_CALL') === 0 || st.indexOf('RSI_BOUNCE_PUT') === 0 || fam === 'RSI_P1'){
    profile.threshold = 4.2;
  } else if(st.indexOf('RSI_REVERSAL_') === 0){
    profile.threshold = 4.9;
  } else if(fam === 'BB_BREAKOUT'){
    profile.threshold = 4.15;
  } else if(fam === 'RSI_ROCKET'){
    profile.threshold = 4.4;
  } else {
    profile.threshold = 4.3;
  }

  if(setupQuality >= 8.5){ profile.score += 2.0; profile.notes.push('Q+2.0'); }
  else if(setupQuality >= 7.5){ profile.score += 1.6; profile.notes.push('Q+1.6'); }
  else if(setupQuality >= 6.5){ profile.score += 1.15; profile.notes.push('Q+1.15'); }
  else if(setupQuality >= 5.8){ profile.score += 0.7; profile.notes.push('Q+0.7'); }
  else if(setupQuality >= 5.0){ profile.score += 0.25; profile.notes.push('Q+0.25'); }
  else { profile.score -= 0.45; profile.notes.push('Q-0.45'); }

  if(dayConf >= 75){ profile.score += 1.45; profile.notes.push('DAY+1.45'); }
  else if(dayConf >= 62){ profile.score += 1.05; profile.notes.push('DAY+1.05'); }
  else if(dayConf >= 52){ profile.score += 0.65; profile.notes.push('DAY+0.65'); }
  else if(dayConf >= 45){ profile.score += 0.20; profile.notes.push('DAY+0.20'); }
  else { profile.score -= 0.55; profile.notes.push('DAY-0.55'); }

  if(volRatio !== null){
    if(volRatio >= 1.35){ profile.score += 1.0; profile.notes.push('VOL+1.0'); }
    else if(volRatio >= 1.10){ profile.score += 0.65; profile.notes.push('VOL+0.65'); }
    else if(volRatio >= 0.95){ profile.score += 0.20; profile.notes.push('VOL+0.20'); }
    else { profile.score -= 0.55; profile.notes.push('VOL-0.55'); }
  }

  if(spreadPct <= 0.55){ profile.score += 0.95; profile.notes.push('SPR+0.95'); }
  else if(spreadPct <= 0.85){ profile.score += 0.65; profile.notes.push('SPR+0.65'); }
  else if(spreadPct <= 1.10){ profile.score += 0.15; profile.notes.push('SPR+0.15'); }
  else if(spreadPct <= 1.35){ profile.score -= 0.45; profile.notes.push('SPR-0.45'); }
  else if(spreadPct <= 1.60){
    profile.softBlock = 'Spread stretched ('+spreadPct.toFixed(2)+'% > 1.35%)';
    profile.notes.push('SPR_SOFT');
    profile.score -= 0.85;
  } else {
    profile.hardBlock = 'Spread too wide ('+spreadPct.toFixed(2)+'% > 1.60%)';
    profile.blocker = 'SPREAD';
    profile.pass = false;
    return profile;
  }

  if(liveRangePct <= 0.10){ profile.score += 0.15; profile.notes.push('IMP+0.15'); }
  else if(liveRangePct <= 0.28){ profile.score += 0.65; profile.notes.push('IMP+0.65'); }
  else if(liveRangePct <= 0.40){ profile.score += 0.15; profile.notes.push('IMP+0.15'); }
  else if(liveRangePct <= 0.52){ profile.score -= 0.45; profile.notes.push('IMP-0.45'); }
  else if(liveRangePct <= 0.62){
    profile.softBlock = profile.softBlock || 'Impulse stretched ('+liveRangePct.toFixed(2)+'% candle)';
    profile.notes.push('IMP_SOFT');
    profile.score -= 0.85;
  } else {
    profile.hardBlock = 'Impulse too stretched ('+liveRangePct.toFixed(2)+'% candle)';
    profile.blocker = 'STRETCH';
    profile.pass = false;
    return profile;
  }

  if(fam === 'TREND_CONT'){
    if(trendRegime) { profile.score += 0.65; profile.notes.push('REG+0.65'); }
    if(volRatio !== null && volRatio < 1.05){
      profile.hardBlock = 'Continuation volume too soft ('+volRatio.toFixed(2)+' < 1.05)';
      profile.blocker = 'FOLLOW_THROUGH_FAIL';
      profile.pass = false;
      return profile;
    }
  } else if(fam === 'RSI_P1' || fam === 'RSI_P1_EARLY'){
    if(trendRegime) { profile.score += 0.35; profile.notes.push('REG+0.35'); }
    if(S.dayType === 'SIDEWAYS_DAY'){ profile.score -= 0.35; profile.notes.push('DAYMODE-0.35'); }
  } else if(fam === 'BB_BREAKOUT'){
    if(S.dayType === 'VOLATILE_EXPIRY_DAY' || trendRegime){ profile.score += 0.35; profile.notes.push('REG+0.35'); }
  }

  return profile;
}
function getContinuationQualityGate(ctx, quality, totalScore, thresholds){
  quality = quality || {};
  thresholds = thresholds || {};
  var effBase = Number.isFinite(thresholds.base) ? thresholds.base : 0;
  var standard = Number.isFinite(thresholds.standard) ? thresholds.standard : effBase + 0.60;
  var premium = Number.isFinite(thresholds.premium) ? thresholds.premium : standard + 0.60;
  var allow = true;
  var tierCap = null;
  var reasons = [];

  if(quality.fastFailRisk){
    var severeFastFail = !!(
      quality.noPullback &&
      quality.stretchedRsi &&
      ctx.distFromVwapPct !== null && ctx.distFromVwapPct !== undefined &&
      ctx.distFromVwapPct > 1.00
    );
    if(severeFastFail && totalScore < premium){
      allow = false;
      reasons.push('QUALITY_FAST_FAIL_SEVERE');
    } else if(totalScore < (standard + 0.15)){
      allow = false;
      reasons.push('QUALITY_FAST_FAIL');
    } else {
      tierCap = 'STANDARD';
      reasons.push('QUALITY_FAST_FAIL_TIER_CAP');
    }
  }

  if(allow && quality.reversalRisk){
    if(totalScore < (standard + 0.10)){
      allow = false;
      reasons.push('QUALITY_REVERSAL_RISK');
    } else {
      tierCap = tierCap || 'STANDARD';
      reasons.push('QUALITY_REVERSAL_TIER_CAP');
    }
  }

  if(allow && quality.churnRisk){
    if(totalScore < standard){
      allow = false;
      reasons.push('QUALITY_CHURN_RISK');
    } else {
      tierCap = 'BASE_REENTRY';
      reasons.push('QUALITY_CHURN_TIER_CAP');
    }
  }

  if(allow && quality.chaseRisk && totalScore < effBase + (ctx && ctx.emaFlat ? 0.10 : 0.20)){
    allow = false;
    reasons.push('QUALITY_LATE_CHASE');
  }

  return {
    allow: !!allow,
    tierCap: tierCap,
    reasonText: reasons.join('|') || 'OK'
  };
}

function getFnoLotUnit(){
  return +(S.fnoLot || (IDX[S.index]||IDX.NIFTY).lot || 1);
}
function getQtyLots(qty){
  var lotUnit = getFnoLotUnit();
  return lotUnit > 0 ? +(qty / lotUnit).toFixed(2) : qty;
}
function getSafeScaleOutQty(remainQty, profile){
  var lotUnit = getFnoLotUnit();
  var openLots = lotUnit > 0 ? Math.floor((remainQty || 0) / lotUnit) : 0;
  if(openLots < 2) return 0;
  var exitLots;
  if(profile === 'RUNNER'){
    exitLots = Math.max(1, Math.floor(openLots / 3));
  } else if(profile === 'DEFENSIVE'){
    exitLots = Math.max(1, Math.ceil(openLots / 2));
  } else {
    exitLots = Math.max(1, Math.floor(openLots / 2));
  }
  if(exitLots >= openLots) exitLots = openLots - 1;
  return Math.max(0, exitLots * lotUnit);
}
function buildPositionIntelligence(meta){
  meta = meta || {};
  var src = meta.source || getLiveSignalSource() || '';
  var tier = meta.tier || S._entryTier || '';
  var qualityTotal = +(meta.qualityTotal || 0);
  var trendConf = +(meta.dayConf || S.dayConf || 0);
  var chaseRisk = !!meta.chaseRisk;
  var earlyEntry = !!meta.earlyEntry;
  var profile = 'BALANCED';

  if(src.indexOf('RANGE_REV_') === 0 || src.indexOf('RANGE_REVERSION') === 0){
    profile = 'RANGE_SCALP';
  } else if(src.indexOf('TREND_CONT_') === 0){
    if(!chaseRisk && (tier === 'PREMIUM' || qualityTotal >= 1.45 || (trendConf >= 80 && qualityTotal >= 0.90))){
      profile = 'RUNNER';
    } else if(chaseRisk || tier === 'AGGRESSIVE' || tier === 'BASE' || qualityTotal < 0.20){
      profile = 'DEFENSIVE';
    }
  } else if(src.indexOf('RSI_P1') === 0){
    profile = (trendConf >= 78 && !earlyEntry) ? 'RUNNER' : 'BALANCED';
  } else if(src.indexOf('RSI_P2') === 0){
    profile = 'DEFENSIVE';
  } else if(src.indexOf('BB_') === 0){
    profile = (trendConf >= 75 && !chaseRisk) ? 'BALANCED' : 'DEFENSIVE';
  }

  return {
    profile: profile,
    partialRAdj: profile === 'RUNNER' ? 0.10 : profile === 'DEFENSIVE' ? -0.10 : profile === 'RANGE_SCALP' ? -0.30 : 0,
    trailRAdj: profile === 'RUNNER' ? 0.20 : profile === 'DEFENSIVE' ? -0.10 : profile === 'RANGE_SCALP' ? -0.45 : 0,
    trailAtrMult: profile === 'RUNNER' ? 0.95 : profile === 'DEFENSIVE' ? 0.55 : profile === 'RANGE_SCALP' ? 0.42 : 0.75,
    scaleOutLabel: profile === 'RUNNER' ? 'LIGHT' : profile === 'DEFENSIVE' ? 'FAST' : profile === 'RANGE_SCALP' ? 'SCALP' : 'HALF',
    qualityTotal: qualityTotal,
    chaseRisk: chaseRisk,
    entryTier: tier || 'STANDARD',
    source: src || 'UNKNOWN',
    dayConf: trendConf
  };
}
function describePositionIntelligence(pi){
  if(!pi) return 'PROFILE:BALANCED';
  return 'PROFILE:'+pi.profile+
    ' | SCALE:'+pi.scaleOutLabel+
    ' | TRAIL_ATR:'+pi.trailAtrMult.toFixed(2)+
    ' | q:'+((pi.qualityTotal!==undefined&&pi.qualityTotal!==null)?(+pi.qualityTotal).toFixed(2):'--')+
    ' | tier:'+(pi.entryTier||'--')+
    (pi.chaseRisk ? ' | CHASE_RISK' : '');
}
function scoreContTimingPenalty(ctx){
  var hasTiming = !!(ctx.pullbackRejected || ctx.vwapRejected || ctx.candleAligned);
  return hasTiming ? 0 : -0.40;
}
function getAdaptiveContThreshold(ctx, thresholds, totalScore){
  // Adaptive threshold system for continuation entries.
  // Goal: reduce near-threshold false rejects without inflating the whole score universe.
  var adj = 0;
  var parts = [];
  function add(name, val){
    if(!val) return;
    adj += val;
    parts.push(name+':' + val.toFixed(2));
  }
  var sideOk = ctx.direction === 'CALL' ? !!ctx.emaBull : !!ctx.emaBear;
  var timingStrong = !!(ctx.pullbackRejected || ctx.vwapRejected || ctx.persistence);
  var structureStrong = !!(ctx.candleAligned && ctx.structureGood);
  var decentLocation = (ctx.locationScore || 0) >= -0.15;
  var momentumStrong = !!(
    (ctx.direction === 'CALL' && ctx.r9 >= 58) ||
    (ctx.direction === 'PUT'  && ctx.r9 <= 42)
  );

  if(ctx.trendRegime && sideOk && !ctx.extended) add('TREND', -0.20);
  if(timingStrong) add('TIMING', -0.15);
  if(structureStrong) add('STRUCT', -0.10);
  if(momentumStrong) add('MOMENTUM', -0.10);
  if(ctx.rsiMode === 'STRICT') add('STRICT_GIVEBACK', 0.10);
  if(!decentLocation) add('LOCATION_GIVEBACK', 0.10);

  // RSI exhaustion penalty — reduces the maximum threshold ease when RSI is in the
  // upper zone for CALL (> 62) or lower zone for PUT (< 38).
  // At peak RSI the dominant risk is mean-reversion, not continuation. The adaptive
  // ease was dissolving the threshold to negative at RSI 63-66, allowing entries that
  // had zero pullback quality. This penalty ensures the floor stays meaningful:
  //   RSI 63-65 (CALL) / 35-37 (PUT): +0.15 (moderate exhaustion risk — raise floor)
  //   RSI 65-66 (CALL) / 34-35 (PUT): +0.25 (elevated exhaustion — significant raise)
  // These ranges are bounded by the ceilings already set in baseReentryCall (r9 <= 66)
  // and _skipCallCont (r9 > 72 hard block), so no overlap with extreme zone.
  var r9ctx = ctx.r9 || 50;
  if(ctx.direction === 'CALL'){
    if(r9ctx > 65) add('RSI_PEAK_HEAVY', 0.25);
    else if(r9ctx > 62) add('RSI_PEAK_LIGHT', 0.15);
  } else {
    if(r9ctx < 35) add('RSI_TROUGH_HEAVY', 0.25);
    else if(r9ctx < 38) add('RSI_TROUGH_LIGHT', 0.15);
  }

  var maxEase = (ctx.rsiMode === 'STRICT') ? 0.30 : 0.60;
  if(adj < -maxEase) adj = -maxEase;
  if(adj > 0.10) adj = 0.10;

  var effectiveBase = +(thresholds.base + adj).toFixed(2);
  var effectiveStandard = +(thresholds.standard + Math.min(adj, 0)).toFixed(2);
  var effectivePremium = +(thresholds.premium + Math.min(adj, 0)).toFixed(2);
  var deficitBase = +(effectiveBase - totalScore).toFixed(2);
  var deficitRaw = +(thresholds.base - totalScore).toFixed(2);
  return {
    base: effectiveBase,
    standard: effectiveStandard,
    premium: effectivePremium,
    deficitBase: deficitBase,
    rawDeficit: deficitRaw,
    adjustment: +adj.toFixed(2),
    parts: parts.join(' '),
    allow: totalScore >= effectiveBase,
    nearMiss: deficitBase > 0 && deficitBase <= 0.35,
    adaptiveUsed: effectiveBase !== thresholds.base
  };
}


function decideContinuationExecution(options){
  options = options || {};
  var hardBlocked = !!options.hardBlocked;
  var baseSignal = !!options.baseSignal;
  var supportiveRegime = !!options.supportiveRegime;
  var qualityGateAllow = (options.qualityGateAllow !== false);
  var effectiveScore = +(options.effectiveScore || 0);
  var threshold = +(options.threshold || 0);
  var reducedThreshold = +(options.reducedThreshold || 0);

  if(hardBlocked || !baseSignal) return { action:'HOLD', size:'NONE', reason:'HARD_BLOCK_OR_NO_BASE' };
  if(qualityGateAllow && effectiveScore >= threshold) return { action:'ENTER', size:'FULL', reason:'FULL_SCORE_PASS' };
  if(supportiveRegime && effectiveScore >= reducedThreshold) return { action:'ENTER', size:'REDUCED', reason: qualityGateAllow ? 'REDUCED_SCORE_PASS' : 'REDUCED_QUALITY_OVERRIDE' };
  return { action:'HOLD', size:'NONE', reason:'SCORE_BELOW_EXECUTION_MIN' };
}

// LEGACY: continuation tier decision
// Retained during staged migration. Must not remain the final execution authority
// once the regime/setup/quality/execution pipeline is fully cut over.
function getContinuationTierDecision(ctx){
  ctx = ctx || {};

  var CFG = {
    premiumSize: 1.00,
    standardSize: 0.70,
    aggressiveSize: 0.50,
    aggressiveThresholdFactor: 0.78,
    strongTrendConfidence: 0.60,
    requireContextForAggressive: 1,
    requireShapeForStandard: 1,
    blockAggressiveOnSevereOnly: true
  };

  var contextSupport = +(ctx.contextSupport || 0);
  var shapeSupport = +(ctx.shapeSupport || 0);
  var permScore = +(ctx.permScore || 0);
  var permThreshold = +(ctx.permThreshold || 0);
  var trendConfidence = +(ctx.trendConfidence || 0);

  var optType = ctx.optType || '';
  var ema9 = +(ctx.ema9 || 0);
  var ema20 = +(ctx.ema20 || 0);

  var persistenceOk = !!ctx.persistenceOk;
  var allowPremium = !!ctx.allowPremium;
  var allowStandard = !!ctx.allowStandard;
  var permAllow = !!ctx.permAllow;
  var adaptiveAllow = !!ctx.adaptiveAllow;
  var qualityGateAllow = (ctx.qualityGateAllow !== false);
  var qualityTierCap = ctx.qualityTierCap || '';
  var qualityReasonText = ctx.qualityReasonText || '';
  var hardVwapOk = !!ctx.hardVwapOk;
  var timingOk = !!ctx.timingOk;
  var softVwap = !!ctx.softVwap;
  var softCandle = !!ctx.softCandle;
  var softStructure = !!ctx.softStructure;
  var supportiveRegime = !!ctx.supportiveRegime;
  var supportiveConfidence = !!ctx.supportiveConfidence;
  var hardBlocked = !!ctx.hardBlocked;
  var extended = !!ctx.extended;
  var distFromVwapPct = ctx.distFromVwapPct;
  var reqBase = Number.isFinite(ctx.reqBase) ? ctx.reqBase : null;
  var adaptiveBase = Number.isFinite(ctx.adaptiveBase) ? ctx.adaptiveBase : permThreshold;
  var adaptiveStandard = Number.isFinite(ctx.adaptiveStandard) ? ctx.adaptiveStandard : adaptiveBase;
  var adaptivePremium = Number.isFinite(ctx.adaptivePremium) ? ctx.adaptivePremium : adaptiveStandard;
  var totalScore = +(ctx.totalScore || 0);

  var noHardRisk = !hardBlocked && !extended;
  var hasContext = contextSupport >= CFG.requireContextForAggressive;
  var hasShape = shapeSupport >= 1;
  var distOk = (distFromVwapPct !== null && distFromVwapPct !== undefined) ? (+distFromVwapPct <= 1.10) : true;

  var emaAligned =
    (optType === 'CALL' && ema9 > ema20) ||
    (optType === 'PUT' && ema9 < ema20);

  var strongTrendSupport =
    (emaAligned && persistenceOk) ||
    (emaAligned && trendConfidence >= CFG.strongTrendConfidence) ||
    (emaAligned && supportiveRegime && hasContext);

  var nearThreshold = permScore >= (permThreshold * CFG.aggressiveThresholdFactor);
  var scoreNear = Number.isFinite(adaptiveBase) ? (totalScore >= (adaptiveBase - 0.30)) : nearThreshold;

  var severeRisk =
    qualityReasonText.indexOf('QUALITY_FAST_FAIL_SEVERE') !== -1 ||
    qualityReasonText.indexOf('QUALITY_LATE_CHASE') !== -1 ||
    qualityReasonText.indexOf('EXTREME_CHASE') !== -1;

  var softRisk = !!(softVwap || softCandle || softStructure);
  var continuationClean = !!(
    hardVwapOk &&
    timingOk &&
    shapeSupport >= 2 &&
    contextSupport >= 2 &&
    !softRisk
  );

  var executionThreshold = Math.max(1.50, Math.min(3.00, Number.isFinite(adaptiveBase) ? adaptiveBase : permThreshold || 1.50));
  var reducedThreshold = +(executionThreshold * 0.70).toFixed(2);
  var executionPenalty = 0;
  if(!permAllow) executionPenalty += 0.35;
  if(!adaptiveAllow) executionPenalty += 0.25;
  if(!qualityGateAllow) executionPenalty += 0.20;
  if(softRisk) executionPenalty += 0.10;
  var executionScore = +(totalScore - executionPenalty + (persistenceOk ? 0.15 : 0)).toFixed(2);

  var moderateRisk =
    severeRisk ||
    qualityReasonText.indexOf('QUALITY_FAST_FAIL') !== -1 ||
    qualityReasonText.indexOf('QUALITY_REVERSAL_RISK') !== -1 ||
    qualityReasonText.indexOf('QUALITY_CHURN_RISK') !== -1;

  var decision = {
    allow: false,
    tier: 'SKIP',
    mode: 'SKIP',
    aggressive: false,
    adaptiveEntry: false,
    reason: 'NO_ENTRY_TIER',
    sizeMultiplier: 0,
    debug: {
      contextSupport: contextSupport,
      shapeSupport: shapeSupport,
      permScore: permScore,
      permThreshold: permThreshold,
      trendConfidence: trendConfidence,
      emaAligned: emaAligned,
      persistenceOk: persistenceOk,
      supportiveRegime: supportiveRegime,
      supportiveConfidence: supportiveConfidence,
      severeRisk: severeRisk,
      moderateRisk: moderateRisk,
      nearThreshold: nearThreshold,
      scoreNear: scoreNear,
      distOk: distOk
    }
  };

  if(allowPremium && continuationClean && !severeRisk){
    decision.allow = true;
    decision.tier = 'PREMIUM';
    decision.mode = 'PREMIUM';
    decision.reason = 'PREMIUM_PASS';
    decision.sizeMultiplier = CFG.premiumSize;
  } else if(
    allowStandard &&
    qualityGateAllow &&
    !severeRisk &&
    shapeSupport >= 2 &&
    contextSupport >= 2 &&
    !softCandle &&
    !(softVwap && !persistenceOk)
  ){
    decision.allow = true;
    decision.tier = 'STANDARD';
    decision.mode = 'STANDARD';
    decision.reason = 'STANDARD_PASS';
    decision.sizeMultiplier = CFG.standardSize;
  } else if(
    supportiveRegime &&
    supportiveConfidence &&
    noHardRisk &&
    qualityGateAllow &&
    hasContext &&
    distOk &&
    nearThreshold &&
    (
      hasShape ||
      strongTrendSupport ||
      (hasContext && !hasShape && emaAligned)
    )
  ){
    if(!(CFG.blockAggressiveOnSevereOnly ? severeRisk : moderateRisk)){
      decision.allow = true;
      decision.tier = 'AGGRESSIVE';
      decision.mode = 'AGGRESSIVE';
      decision.aggressive = true;
      decision.adaptiveEntry = true;
      decision.reason = hasShape ? 'AGGRESSIVE_SHAPE' : (strongTrendSupport ? 'AGGRESSIVE_STRONG_TREND' : 'AGGRESSIVE_EARLY_TREND');
      decision.sizeMultiplier = CFG.aggressiveSize;
    }
  } else if(
    permAllow &&
    adaptiveAllow &&
    qualityGateAllow &&
    !softRisk &&
    !severeRisk &&
    shapeSupport >= 2 &&
    contextSupport >= 2 &&
    (hardVwapOk || persistenceOk) &&
    timingOk
  ){
    decision.allow = true;
    decision.tier = 'STANDARD';
    decision.mode = 'STANDARD';
    decision.adaptiveEntry = (totalScore < (reqBase || adaptiveBase || totalScore));
    decision.reason = decision.adaptiveEntry ? 'STANDARD_ADAPTIVE' : 'STANDARD_BASE';
    decision.sizeMultiplier = CFG.standardSize;
  }

  if(decision.allow && qualityTierCap === 'STANDARD' && decision.tier === 'PREMIUM'){
    decision.tier = 'STANDARD';
    decision.mode = 'STANDARD';
    decision.reason += '|TIER_CAP_STANDARD';
    decision.sizeMultiplier = CFG.standardSize;
  }
  if(decision.allow && qualityTierCap === 'BASE_REENTRY'){
    if(decision.tier === 'PREMIUM' || decision.tier === 'STANDARD'){
      decision.tier = 'AGGRESSIVE';
      decision.mode = 'AGGRESSIVE';
      decision.aggressive = true;
      decision.reason += '|TIER_CAP_AGGRESSIVE';
      decision.sizeMultiplier = CFG.aggressiveSize;
    }
  }
  if(decision.allow && decision.tier === 'AGGRESSIVE' && !supportiveRegime){
    decision.allow = false;
    decision.tier = 'SKIP';
    decision.mode = 'SKIP';
    decision.reason = 'AGGRESSIVE_REGIME_OFF';
    decision.aggressive = false;
    decision.adaptiveEntry = false;
    decision.sizeMultiplier = 0;
  }

  if(!decision.allow){
    var execDecision = decideContinuationExecution({
      hardBlocked: hardBlocked || extended,
      baseSignal: supportiveRegime && hasContext && distOk,
      supportiveRegime: supportiveRegime,
      qualityGateAllow: qualityGateAllow,
      effectiveScore: executionScore,
      threshold: executionThreshold,
      reducedThreshold: reducedThreshold
    });
    if(execDecision.action === 'ENTER'){
      decision.allow = true;
      decision.tier = execDecision.size === 'FULL' ? 'STANDARD' : 'AGGRESSIVE';
      decision.mode = execDecision.size === 'FULL' ? 'STANDARD' : 'REDUCED';
      decision.aggressive = execDecision.size !== 'FULL';
      decision.adaptiveEntry = true;
      decision.reason = execDecision.reason;
      decision.sizeMultiplier = execDecision.size === 'FULL' ? CFG.standardSize : CFG.aggressiveSize;
    }
  }

  decision.debug.executionScore = executionScore;
  decision.debug.executionThreshold = executionThreshold;
  decision.debug.reducedThreshold = reducedThreshold;

  return decision;
}

function getContinuationEntryPlan(ctx, perm, qualityGate, adaptive, totalScore, options){
  perm = perm || {};
  qualityGate = qualityGate || {};
  adaptive = adaptive || {};
  options = options || {};
  var req = options.req || {};
  var dayType = ctx && ctx.dayType ? ctx.dayType : '';
  var supportiveRegime = !!(perm.strongTrendContext || dayType === 'TREND_DAY' || dayType === 'GAP_TREND_DAY' || dayType === 'STRONG_TREND');
  var supportiveConfidence = +(ctx && ctx.dayConfidence || 0) >= 68;

  return getContinuationTierDecision({
    optType: ctx && ctx.direction,
    ema9: ctx && ctx.ema9,
    ema20: ctx && ctx.ema20,
    trendConfidence: +(ctx && ctx.dayConfidence || 0) / 100,
    contextSupport: perm.contextSupportCount || 0,
    shapeSupport: perm.shapeCount || 0,
    permScore: perm.permissionScore,
    permThreshold: perm.permissionThreshold,
    persistenceOk: !!perm.persistenceOk,
    allowPremium: !!(perm.allow && totalScore >= adaptive.premium),
    allowStandard: !!(perm.allow && totalScore >= adaptive.standard),
    permAllow: !!perm.allow,
    adaptiveAllow: !!adaptive.allow,
    qualityGateAllow: !!qualityGate.allow,
    qualityTierCap: qualityGate.tierCap || '',
    qualityReasonText: qualityGate.reasonText || '',
    hardVwapOk: !!perm.hardVwapOk,
    timingOk: !!perm.timingOk,
    softVwap: !!(perm.softVwapTrendOk || perm.vwapNearOk || perm.vwapStretchOk),
    softCandle: !!perm.softCandleOk,
    softStructure: !!perm.softStructureOk,
    supportiveRegime: supportiveRegime,
    supportiveConfidence: supportiveConfidence,
    hardBlocked: !!perm.blockedByHardRule,
    extended: !!(ctx && ctx.extended),
    distFromVwapPct: ctx && ctx.distFromVwapPct,
    adaptiveBase: adaptive.base,
    adaptiveStandard: adaptive.standard,
    adaptivePremium: adaptive.premium,
    reqBase: req.base,
    totalScore: totalScore
  });
}


var FNO_MIN_TRADE_CANDLES = 21; // v69.1: ensure EMA20 / BB20 / prev-EMA are ready before live scoring


function getTradingModeLabel(){
  if(S.isDemo) return 'DEMO';
  if(S.token && S.token !== 'DEMO') return 'LIVE';
  return 'PAPER';
}
function normalizeCandidateReason(reason){
  return (reason||'').replace(/\s+/g,' ').trim();
}
function inferCandidateCategory(reason, status){
  var txt = (reason||'').toUpperCase();
  if(status === 'FILLED') return 'FILLED';
  if(status === 'APPROVED') return 'APPROVED';
  if(status === 'TAKEN') return 'FILLED';
  if(status === 'PENDING') return 'PENDING';
  if(status === 'SIGNAL') return 'SIGNAL';
  if(txt.indexOf('PHASE FILTER') > -1 || txt.indexOf('PHASE ') > -1) return 'PHASE';
  if(txt.indexOf('ECONOMIC FILTER') > -1 || txt.indexOf('EXPECTED GROSS') > -1 || txt.indexOf('EXPECTED NET') > -1 || txt.indexOf('EDGE RATIO') > -1 || txt.indexOf(' COST ') > -1) return 'ECONOMIC';
  if(txt.indexOf('NO_ENTRY_TIER') > -1 || txt.indexOf('TIER PLAN NO_ENTRY_TIER') > -1) return 'NO_ENTRY_TIER';
  if(txt.indexOf('EMA_FLAT') > -1) return 'EMA_FLAT';
  if(txt.indexOf('TOO LATE') > -1 || txt.indexOf('LATE ENTRY') > -1 || txt.indexOf('ENTRY TOO LATE') > -1) return 'LATE_ENTRY';
  if(txt.indexOf('NO FRESH RANGE EXPANSION') > -1 || txt.indexOf('NO_RANGE_EXPANSION') > -1) return 'NO_RANGE_EXPANSION';
  if(txt.indexOf('WAITING FOR BETTER FOLLOW-THROUGH') > -1 || txt.indexOf('FOLLOW-THROUGH') > -1) return 'FOLLOW_THROUGH_FAIL';
  if(txt.indexOf('PHASE') > -1 && txt.indexOf('WARM') > -1) return 'WARMUP';
  if(txt.indexOf('WAITING FOR OPTION FEED') > -1 || txt.indexOf('SETUP PENDING') > -1 || txt.indexOf('OPTION SYMBOL') > -1 || txt.indexOf('INFRA') > -1) return 'INFRA';
  if(txt.indexOf('CONFIRMING ') > -1) return 'CONFIRMATION';
  if(txt.indexOf('ENTRIES BLOCKED') > -1 || txt.indexOf('DAY MODE') > -1 || txt.indexOf('NO-TRADE WINDOW') > -1) return 'DAY_MODE';
  if(txt.indexOf('WARMING UP') > -1 || txt.indexOf('HISTORY LOADED') > -1) return 'WARMUP';
  if(txt.indexOf('RSI ') > -1 && (txt.indexOf('BLOCKED') > -1 || txt.indexOf('WAITING FOR PULLBACK') > -1)) return 'RSI_EXTREME';
  if(txt.indexOf('MARKET PERMISSION FAILED') > -1 || txt.indexOf('PERMISSION:') > -1){
    var m = (reason||'').match(/\[([^\]]+)\]\s*$/);
    return m && m[1] ? ('PERMISSION:' + m[1]) : 'PERMISSION';
  }
  if(txt.indexOf('STRICT_MODE_SOFT') > -1) return 'STRICT_MODE_SOFT';
  if(txt.indexOf('SCOREDEFICIT') > -1 || txt.indexOf('EFFBASE') > -1 || txt.indexOf(' < BASE ') > -1 || txt.indexOf('RAW ') > -1) return 'SCORE';
  if(txt.indexOf('EXECUTION SCORE') > -1) return 'EXECUTION_SCORE';
  if(txt.indexOf('CONTINUATION POLICY') > -1 || txt.indexOf('DETECT-ONLY') > -1) return 'CONT_LOCKDOWN';
  if(txt.indexOf('SPREAD TOO WIDE') > -1) return 'SPREAD';
  if(txt.indexOf('IMPULSE TOO STRETCHED') > -1 || txt.indexOf('IMPULSE CANDLE TOO LARGE') > -1) return 'STRETCH';
  if(txt.indexOf('ENTRY POLICY BLOCKED') > -1){
    if(txt.indexOf('EMA_FLAT') > -1) return 'EMA_FLAT';
    if(txt.indexOf('NO_ENTRY_TIER') > -1) return 'NO_ENTRY_TIER';
    if(txt.indexOf('TOO LATE') > -1) return 'LATE_ENTRY';
    return 'EXECUTION_POLICY';
  }
  if(txt.indexOf('BLOCKED') > -1) {
    var m2 = (reason||'').match(/BLOCKED\s+([A-Z_]+)/i);
    if(m2 && m2[1]) return 'BLOCKED_' + String(m2[1]).toUpperCase();
    return 'EXECUTION_POLICY';
  }
  return 'INFO';
}


function getCanonicalSetupType(x, fallbackFamily){
  var st = String((x && x.setupType) || S.fnoEntrySrc || fallbackFamily || '').toUpperCase();
  if(!st && fallbackFamily) st = String(fallbackFamily || '').toUpperCase();
  return st;
}
function getEntryPremiumForSide(side){
  return side === 'CALL' ? (S.fnoCeLtp || 0) : (S.fnoPeLtp || 0);
}
function evaluateExecutionSetupGate(side, x, setupType, setupQuality){
  var st = String(setupType || '').toUpperCase();
  var result = { pass:true, category:'EXECUTION_READY', reason:'', score:0, threshold:0, notes:'', advisory:false, blocker:'', reduced:false, sizeMultiplier:1 };
  var profile = buildExecutionEdgeProfile(side, x, st, setupQuality || 0);
  var family = getSetupFamilyName(st);

  result.score = +(profile.score || 0).toFixed(2);
  result.threshold = +(profile.threshold || 0).toFixed(2);
  result.notes = (profile.notes || []).join(' ');
  result.blocker = profile.blocker || '';

  var blocker = String(profile.blocker || '').toUpperCase();
  var allowReducedOnFail = ['EXECUTION_POLICY','EXECUTION_SCORE','CONT_LOCKDOWN','FOLLOW_THROUGH_FAIL','DAY_CONFIDENCE','DAY_MODE'].indexOf(blocker) > -1;

  if(!profile.pass){
    if(allowReducedOnFail){
      result.pass = true;
      result.advisory = true;
      result.reduced = true;
      result.sizeMultiplier = family === 'TREND_CONT' ? 0.50 : 0.60;
      result.category = blocker || ((profile.family === 'TREND_CONT') ? 'CONT_LOCKDOWN' : 'EXECUTION_POLICY');
      result.reason = 'Execution policy softened to reduced entry — ' + (profile.hardBlock || 'Execution policy blocked');
      return result;
    }
    result.pass = false;
    result.category = blocker || ((profile.family === 'TREND_CONT') ? 'CONT_LOCKDOWN' : 'EXECUTION_POLICY');
    result.reason = profile.hardBlock || 'Execution policy blocked';
    return result;
  }

  var deficit = +(result.threshold - result.score).toFixed(2);
  result.deficit = deficit;

  if(result.score < result.threshold){
    var severeMiss = deficit >= (family === 'TREND_CONT' ? 0.85 : 1.10);
    result.advisory = true;
    result.reduced = true;
    result.sizeMultiplier = severeMiss ? (family === 'TREND_CONT' ? 0.45 : 0.55) : (family === 'TREND_CONT' ? 0.55 : 0.70);
    result.category = severeMiss ? 'EXECUTION_SCORE' : 'EXECUTION_NEAR_MISS';
    result.reason = (severeMiss ? 'Execution score soft-pass' : 'Execution score near miss') +
      ' ('+result.score.toFixed(2)+' < '+result.threshold.toFixed(2)+') | '+(profile.notes||[]).join(' ');
  }

  if(profile.softBlock){
    result.advisory = true;
    result.reduced = true;
    result.sizeMultiplier = Math.min(result.sizeMultiplier || 1, 0.65);
    result.notes = (result.notes ? result.notes + ' | ' : '') + profile.softBlock;
    if(!result.reason) result.reason = profile.softBlock;
  }

  return result;
}
function setPendingOrderAudit(side, source, score, r9, reason, meta){
  S._pendingOrderAudit = {
    side: side || '',
    source: source || '',
    score: score || 0,
    r9: r9,
    reason: reason || '',
    meta: meta || {},
    ts: Date.now()
  };
}
function logTakenCandidate(side, source, score, r9, reason){
  setPendingOrderAudit(side, source, score, r9, reason);
  logSetupCandidate({side:side, source:source||'', status:'APPROVED', category:'APPROVED', blockStage:'execution', reason:reason || ('◈ '+side+' BUY approved'), score:score||0, r9:r9, dayType:S.dayType||'--'});
  postRuntimeEvent('EXECUTION_APPROVED',{ side:side||'', setup:source||'', reason:reason||'', payload:{ score:score||0, r9:r9, dayType:S.dayType||'' } });
}
function logOrderFilledCandidate(side, source, score, r9, reason){
  logSetupCandidate({side:side, source:source||'', status:'FILLED', category:'FILLED', blockStage:'filled', reason:reason || ('◈ '+side+' BUY filled'), score:score||0, r9:r9, dayType:S.dayType||'--'});
  postRuntimeEvent('ORDER_FILLED',{ side:side||'', setup:source||'', reason:reason||'', symbol:(S.fnoPos && S.fnoPos.entrySym) || '', payload:{ score:score||0, r9:r9, premium:(S.fnoPos && S.fnoPos.entryPrice) || 0, dayType:S.dayType||'' } });
}

function postRuntimeEvent(type, payload){
  try{
    if(window.RuntimeOps && typeof window.RuntimeOps.postEvent === 'function'){
      window.RuntimeOps.postEvent(Object.assign({ type:type, source:'ui', mode:(S.isDemo ? 'SIM' : 'LIVE') }, payload||{}));
    }
  }catch(_e){}
}

function logSetupCandidate(o){
  if(!S.setupCandidates) S.setupCandidates = [];
  var reason = normalizeCandidateReason(o && o.reason);
  var status = (o && o.status) || 'BLOCKED';
  var side = (o && o.side) || '';
  var source = (o && o.source) || (S.fnoEntrySrc || '');
  var family = (o && o.family) || (source ? getEntrySourceFamily(source) : '');
  var score = 0;
  if(o && o.score !== undefined && o.score !== null && o.score !== '') score = +o.score || 0;
  var item = {
    ts: ts(),
    tms: Date.now(),
    side: side,
    source: source,
    status: status,
    category: (o && o.category) || inferCandidateCategory(reason, status),
    blockStage: (o && o.blockStage) || '',
    reason: reason,
    score: +score.toFixed ? +score.toFixed(2) : score,
    r9: (o && o.r9 !== undefined && o.r9 !== null) ? +(+o.r9).toFixed(2) : null,
    dayType: (o && o.dayType) || S.dayType || '--',
    mode: getTradingModeLabel(),
    phase: (typeof FourPhaseWarmup !== 'undefined' && FourPhaseWarmup && typeof FourPhaseWarmup.getCurrentPhase === 'function')
      ? FourPhaseWarmup.getCurrentPhase((S.candles||[]).filter(function(c){ return !c.historical; }).length)
      : null,
    family: family,
    setupId: (o && o.setupId) || source || '',
    opportunityType: (o && o.opportunityType) || '',
    trendState: (o && o.trendState) || '',
    missedIgnition: !!(o && o.missedIgnition),
    pullbackDepthPct: (o && o.pullbackDepthPct !== undefined && o.pullbackDepthPct !== null && o.pullbackDepthPct !== '') ? +(+o.pullbackDepthPct).toFixed(4) : null,
    validity: (o && o.validity) || '',
    qualityLabel: (o && o.qualityLabel) || '',
    qualityScore: (o && o.qualityScore !== undefined && o.qualityScore !== null && o.qualityScore !== '') ? +(+o.qualityScore).toFixed(2) : null,
    execLabel: (o && o.execLabel) || '',
    execAction: (o && o.execAction) || '',
    execSize: (o && o.execSize !== undefined && o.execSize !== null && o.execSize !== '') ? +(+o.execSize).toFixed(2) : null,
    execReason: (o && o.execReason) || '',
    rank: (o && o.rank !== undefined && o.rank !== null && o.rank !== '') ? +(+o.rank).toFixed(2) : null,
    pullbackGrade: (o && o.pullbackGrade) || '',
    pullbackHealth: (o && o.pullbackHealth) || '',
    maturityPhase: (o && o.maturityPhase) || '',
    reclaimStrength: (o && o.reclaimStrength) || '',
    expansionState: (o && o.expansionState) || '',
    transitionState: (o && o.transitionState) || '',
    chopState: (o && o.chopState) || '',
    exhaustionScore: (o && o.exhaustionScore !== undefined && o.exhaustionScore !== null && o.exhaustionScore !== '') ? +(+o.exhaustionScore).toFixed(2) : null,
    premiumDecayRisk: (o && o.premiumDecayRisk) ? 'Y' : '',
    vwapAccepted: (o && o.vwapAccepted) ? 'Y' : '',
    finalDecision: (o && o.finalDecision) || ''
  };
  var last = S.setupCandidates.length ? S.setupCandidates[S.setupCandidates.length-1] : null;
  var dedupeWindowMs = status === 'TAKEN' ? 1500 : 5000;
  if(last && last.status === item.status && last.side === item.side && last.category === item.category && last.reason === item.reason && (item.tms - last.tms) < dedupeWindowMs){
    return;
  }
  S.setupCandidates.push(item);
  if(S.setupCandidates.length > 2000) S.setupCandidates = S.setupCandidates.slice(-2000);
}
function getSetupCandidateStats(){
  var items = S.setupCandidates || [];
  var out = { total: items.length, blocked:0, taken:0, pending:0, signaled:0, byCategory:{} };
  items.forEach(function(it){
    if(it.status === 'TAKEN') out.taken++;
    else if(it.status === 'BLOCKED') out.blocked++;
    else if(it.status === 'PENDING') out.pending++;
    else if(it.status === 'SIGNAL') out.signaled++;
    out.byCategory[it.category] = (out.byCategory[it.category]||0) + 1;
  });
  return out;
}
function exportCandidates(){
  var rows = [['Time','Mode','Status','Category','BlockStage','Side','Source','Family','SetupId','Validity','QualityLabel','QualityScore','ExecLabel','ExecAction','ExecSize','ExecReason','Rank','PullbackGrade','PullbackHealth','MaturityPhase','ReclaimStrength','ExpansionState','TransitionState','ChopState','ExhaustionScore','PremiumDecayRisk','VWAPAccepted','FinalDecision','Score','RSI','DayType','Phase','Reason']];
  (S.setupCandidates||[]).forEach(function(c){
    rows.push([c.ts,c.mode,c.status,c.category,c.blockStage||'',c.side,c.source,c.family||'',c.setupId||'',c.validity||'',c.qualityLabel||'',c.qualityScore===null||c.qualityScore===undefined?'':c.qualityScore,c.execLabel||'',c.execAction||'',c.execSize===null||c.execSize===undefined?'':c.execSize,c.execReason||'',c.rank===null||c.rank===undefined?'':c.rank,c.pullbackGrade||'',c.pullbackHealth||'',c.maturityPhase||'',c.reclaimStrength||'',c.expansionState||'',c.transitionState||'',c.chopState||'',c.exhaustionScore===null||c.exhaustionScore===undefined?'':c.exhaustionScore,c.premiumDecayRisk||'',c.vwapAccepted||'',c.finalDecision||'',c.score,c.r9===null?'':c.r9,c.dayType,c.phase===null?'':c.phase,'"'+String(c.reason||'').replace(/"/g,"'")+'"']);
  });
  downloadCSV(rows, 'setup_candidates_'+getISTDateKey()+'.csv');
}
window.exportCandidates = exportCandidates;

function getEntrySourceFamily(src){
  src = String(src||'').toUpperCase();
  if(!src) return 'UNKNOWN';
  if(src.indexOf('TREND_CONT_') === 0) return 'TREND_CONT';
  if(src.indexOf('BB_SQ') === 0) return 'BB_SQ';
  if(src.indexOf('BB_NRM') === 0 || src.indexOf('BB_PRE') === 0) return 'BB_BREAKOUT';
  if(src.indexOf('RSI_ROCKET') === 0) return 'RSI_ROCKET';
  if(src.indexOf('RSI_P1_EARLY') === 0) return 'RSI_P1_EARLY';
  if(src.indexOf('RSI_P2') === 0) return 'RSI_P2';
  if(src.indexOf('RSI_P1') === 0) return 'RSI_P1';
  return src;
}
function getBehaviorSetupPlan(dayType){
  var dt = String(dayType||'UNKNOWN');
  var map = {
    TREND_DAY: {
      preferred:['TREND_CONT','RSI_P1','RSI_P1_EARLY','BB_BREAKOUT','RSI_ROCKET'],
      blocked:[]
    },
    GAP_TREND_DAY: {
      preferred:['TREND_CONT','RSI_P1_EARLY','RSI_ROCKET','BB_BREAKOUT','RSI_P1'],
      blocked:[]
    },
    SIDEWAYS_DAY: {
      preferred:['RANGE_REVERSION'],
      blocked:['TREND_CONT','RSI_P1','RSI_P1_EARLY','RSI_REVERSION','BB_BREAKOUT','SQUEEZE_BREAKOUT','RSI_ROCKET']
    },
    FAKE_BREAKOUT_DAY: {
      preferred:['RANGE_REVERSION'],
      blocked:['TREND_CONT']
    },
    VOLATILE_EXPIRY_DAY: {
      preferred:['RSI_ROCKET','BB_BREAKOUT','TREND_CONT','RSI_P1','RANGE_REVERSION'],
      blocked:[]
    },
    UNKNOWN: {
      preferred:['RANGE_REVERSION','BB_BREAKOUT','RSI_P1'],
      blocked:[]
    }
  };
  return map[dt] || map.UNKNOWN;
}

function tryTrendResumeLiveEntry(side, snap, plan){
  if(!S.flags) S.flags = {};
  if(S.flags.trendPullbackResume === false) return null;

  var liveSnap = snap || buildSignalSnapshot();
  var opp = updateTrendOpportunityState(liveSnap);
  if(!opp || opp.side !== side) return null;
  if(!(opp.state === 'PULLBACK' || opp.state === 'RECLAIM')) return null;
  if(opp.pullbackDepthPct < 0.15 || opp.pullbackDepthPct > 0.55) return null;
  if(opp.exhaustionScore >= 1.5 || !opp.reclaimActive) return null;

  var qualityTotal = +(plan.qualityTotal||0);
  var totalScore = +(plan.totalScore||0);
  var thresholdBase = +(plan.thresholdBase||0);
  var r9 = +(plan.r9||0);
  var reclaimStrength = (opp.pullbackDepthPct >= 0.20 && opp.pullbackDepthPct <= 0.40)
    ? 'STRONG'
    : ((opp.pullbackDepthPct >= 0.15 && opp.pullbackDepthPct <= 0.50) ? 'ACCEPTABLE' : 'WEAK');
  var renewal = evaluateResumeRenewalState(side, liveSnap, opp);

  if(side === 'CALL' && !(plan.emaAligned && plan.aboveVwap && plan.candleAligned && r9 >= 48 && r9 <= 70)) return null;
  if(side === 'PUT' && !(plan.emaAligned && plan.belowVwap && plan.candleAligned && r9 <= 52 && r9 >= 30)) return null;
  if(!renewal.renewalQualified) return null;
  if(renewal.baseLate && !renewal.renewedBreak) return null;

  var minResumeScore = Math.max(thresholdBase - 0.20, 0.55);
  if(qualityTotal < 1.80 || totalScore < minResumeScore) return null;

  var tier = 'STANDARD';
  var entryType = renewal.renewedBreak ? 'RENEWED_BREAK' : 'CONFIRMED';

  var confBase = Math.round(side === 'CALL' ? r9 : (100-r9));
  var conf = Math.min(90, Math.max(60, confBase));
  if(reclaimStrength === 'STRONG') conf = Math.min(92, conf + 3);
  if(renewal.renewedBreak) conf = Math.min(94, conf + 3);

  return {
    source: side === 'CALL' ? 'TREND_CONT_CALL_RESUME' : 'TREND_CONT_PUT_RESUME',
    tier: tier,
    reason: 'PULLBACK_RESUME_CONFIRMED',
    conf: conf,
    opp: {
      state: opp.state,
      pullbackDepthPct: opp.pullbackDepthPct,
      exhaustionScore: opp.exhaustionScore,
      reclaimStrength: reclaimStrength,
      transitionState: renewal.renewedBreak ? 'RENEWAL' : 'RECLAIM',
      entryType: entryType,
      maturityPhase: renewal.maturityPhase,
      barsRun: renewal.barsRun,
      renewedBreak: renewal.renewedBreak,
      renewalQualified: renewal.renewalQualified,
      baseLate: renewal.baseLate
    }
  };
}

function getRegimeWeights(dayType){
  var dt = String(dayType||'UNKNOWN');
  var w = { TREND_CONT:1.00, SQUEEZE_BREAKOUT:1.00, RANGE_REVERSION:1.00, RSI_REVERSION:1.00 };
  if(dt === 'TREND_DAY'){
    w.TREND_CONT = 1.15; w.SQUEEZE_BREAKOUT = 1.00; w.RANGE_REVERSION = 0.82; w.RSI_REVERSION = 0.92;
  }else if(dt === 'GAP_TREND_DAY'){
    w.TREND_CONT = 1.18; w.SQUEEZE_BREAKOUT = 1.03; w.RANGE_REVERSION = 0.78; w.RSI_REVERSION = 0.90;
  }else if(dt === 'SIDEWAYS_DAY'){
    w.TREND_CONT = 0.72; w.SQUEEZE_BREAKOUT = 0.96; w.RANGE_REVERSION = 1.20; w.RSI_REVERSION = 1.05;
  }else if(dt === 'FAKE_BREAKOUT_DAY'){
    w.TREND_CONT = 0.78; w.SQUEEZE_BREAKOUT = 1.05; w.RANGE_REVERSION = 1.12; w.RSI_REVERSION = 1.02;
  }else if(dt === 'VOLATILE_EXPIRY_DAY'){
    w.TREND_CONT = 1.04; w.SQUEEZE_BREAKOUT = 1.06; w.RANGE_REVERSION = 0.92; w.RSI_REVERSION = 1.00;
  }
  return w;
}
function downloadCSV(rows, filename){
  var csv  = rows.map(function(r){ return r.join(','); }).join('\n');
  var blob = new Blob([csv], {type:'text/csv'});
  var url  = URL.createObjectURL(blob);
  var a    = document.createElement('a');
  a.href   = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
window.downloadCSV = downloadCSV;
function logCandidateAudit(o){
  if(!S.candidateAuditLog) S.candidateAuditLog = [];
  // v68.10: in backtest, BT.replayTs holds the current replay candle's timestamp;
  // use it for the display 'ts' so audit CSV Time column shows actual market time (IST).
  // Keep 'tms' as wall-clock so the dedup window below stays semantically unchanged.
  var _rts = (typeof BT !== 'undefined' && BT && +BT.replayTs) || 0;
  var item = {
    ts: ts(_rts || undefined),
    tms: Date.now(),
    behavior: (o && o.behavior) || S.dayType || '--',
    side: (o && o.side) || '',
    source: (o && o.source) || '',
    family: (o && o.family) || getEntrySourceFamily((o && o.source) || ''),
    stage: (o && o.stage) || 'EVAL',
    decision: (o && o.decision) || '',
    score: (o && o.score !== undefined && o.score !== null && o.score !== '') ? +(+o.score).toFixed(2) : null,
    threshold: (o && o.threshold !== undefined && o.threshold !== null && o.threshold !== '') ? +(+o.threshold).toFixed(2) : null,
    reason: normalizeCandidateReason((o && o.reason) || ''),
    planPreferred: (o && o.planPreferred) || '',
    planBlocked: (o && o.planBlocked) || ''
  };
  var last = S.candidateAuditLog.length ? S.candidateAuditLog[S.candidateAuditLog.length - 1] : null;
  // v68.10: dedup window uses wall-clock tms (not replay time): in backtest, many
  // candidate evaluations land at the same replay second, so a replay-based window
  // would collapse legitimate distinct evaluations into one. Wall-clock keeps dedup
  // behavior identical to live mode and unchanged from pre-v68.10.
  var sameReplaySlice = !!(last && last.ts === item.ts && last.stage === item.stage && last.behavior === item.behavior &&
    last.side === item.side && last.family === item.family && last.decision === item.decision && last.reason === item.reason);
  if(sameReplaySlice) return;
  if(last && last.stage === item.stage && last.behavior === item.behavior && last.side === item.side &&
     last.family === item.family && last.decision === item.decision && last.reason === item.reason &&
     (item.tms - last.tms) < 4000){
    return;
  }
  S.candidateAuditLog.push(item);
  if(S.candidateAuditLog.length > 4000) S.candidateAuditLog = S.candidateAuditLog.slice(-4000);
}
function exportCandidateAudit(){
  var rows = [['Time','Behavior','Side','Source','Family','Stage','Decision','Score','Threshold','Quality','Timing','Perm','PlanPreferred','PlanBlocked','Reason']];
  (S.candidateAuditLog||[]).forEach(function(c){
    var p = c.parts||{};
    rows.push([c.ts,c.behavior,c.side,c.source,c.family,c.stage,c.decision,c.score===null?'':c.score,c.threshold===null?'':c.threshold,(p.quality==null?'':p.quality),(p.timing==null?'':p.timing),(p.perm==null?'':p.perm),'"'+String(c.planPreferred||'').replace(/"/g,"'")+'"','"'+String(c.planBlocked||'').replace(/"/g,"'")+'"','"'+String(c.reason||'').replace(/"/g,"'")+'"']);
  });
  downloadCSV(rows, 'candidate_audit_'+getISTDateKey()+'.csv');
}
window.exportCandidateAudit = exportCandidateAudit;

function logPipelineStage(o){
  if(!S.pipelineAudit) S.pipelineAudit = [];
  var item = {
    ts: ts(),
    tms: Date.now(),
    stage: (o && o.stage) || '',
    family: (o && o.family) || '',
    side: (o && o.side) || '',
    setupId: (o && o.setupId) || '',
    status: (o && o.status) || '',
    validity: (o && o.validity) || '',
    quality: (o && o.quality) || '',
    exec: (o && o.exec) || '',
    rank: (o && o.rank !== undefined && o.rank !== null) ? +(+o.rank).toFixed(2) : null,
    dayType: (o && o.dayType) || S.dayType || '--',
    stableRegime: (S.regimeState && S.regimeState.stableType) || '--',
    reason: (o && o.reason) || '',
    notes: (o && o.notes) || ''
  };
  S.pipelineAudit.push(item);
  if(S.pipelineAudit.length > 3000) S.pipelineAudit = S.pipelineAudit.slice(-3000);
}
function exportPipelineAudit(){
  var rows = [['Time','Stage','Family','Side','SetupId','Status','Validity','Quality','Exec','Rank','DayType','StableRegime','Reason','Notes']];
  (S.pipelineAudit||[]).forEach(function(r){
    rows.push([r.ts,r.stage,r.family,r.side,r.setupId,r.status,r.validity,r.quality,r.exec,r.rank===null?'':r.rank,r.dayType,r.stableRegime,'"'+String(r.reason||'').replace(/"/g,"'")+'"','"'+String(r.notes||'').replace(/"/g,"'")+'"']);
  });
  downloadCSV(rows, 'pipeline_audit_'+getISTDateKey()+'.csv');
}
window.exportPipelineAudit = exportPipelineAudit;

function summarizeCandidateForAudit(c){
  if(!c) return null;
  var m = c.meta || {}, q = c.quality || {}, e = c.execProfile || {}, v = c.validity || {};
  return {
    family: c.family || '',
    setupId: c.setupId || '',
    source: c.source || '',
    side: c.side || '',
    validity: v.ok === false ? (v.blocker || 'FAIL') : (v.ok === true ? 'PASS' : ''),
    qualityLabel: q.label || '',
    qualityScore: q.score !== undefined && q.score !== null ? +(+q.score).toFixed(2) : null,
    qualityNotes: q.notes ? (Array.isArray(q.notes) ? q.notes.join('|') : String(q.notes)) : '',
    execLabel: e.label || '',
    execAction: e.action || '',
    execSize: e.size !== undefined && e.size !== null ? +(+e.size).toFixed(2) : null,
    execReason: e.reason || '',
    rank: c.rank !== undefined && c.rank !== null ? +(+c.rank).toFixed(2) : null,
    pullbackGrade: m.pullbackGrade || '',
    pullbackHealth: m.pullbackHealth || '',
    maturityPhase: m.maturityPhase || '',
    reclaimStrength: m.reclaimStrength || '',
    freshness: m.freshness || '',
    freshnessReason: m.freshnessReason || '',
    expansionState: m.expansionState || '',
    transitionState: m.transitionState || '',
    chopState: m.chopState || '',
    exhaustionScore: m.exhaustionScore !== undefined && m.exhaustionScore !== null ? +(+m.exhaustionScore).toFixed(2) : null,
    premiumDecayRisk: m.premiumDecayRisk ? 'Y' : '',
    vwapAccepted: m.vwapAccepted ? 'Y' : '',
    finalDecision: e.action === 'ENTER' ? (e.label || 'ENTER') : (e.reason || e.label || '')
  };
}
function findShadowCandidateForAudit(side, source){
  var items = S._lastShadowCandidates || [];
  if(!items.length) return null;
  side = side || '';
  source = String(source || '').toUpperCase();
  var best = null;
  items.forEach(function(it){
    if(side && it.side && it.side !== side) return;
    if(source && (String(it.setupId||'').toUpperCase() === source || String(it.family||'').toUpperCase() === source || String(it.source||'').toUpperCase() === source)){
      if(!best || (it.rank||-999) > (best.rank||-999)) best = it;
    }
  });
  if(best) return best;
  items.forEach(function(it){
    if(side && it.side && it.side !== side) return;
    if(!best || (it.rank||-999) > (best.rank||-999)) best = it;
  });
  return best;
}
function holdSignal(reason, extra){
  extra = extra || {};
  return { sig:'HOLD', conf:extra.conf||0, r9:(extra.r9!=null?extra.r9:null), reason:reason||'HOLD', rawSig:'HOLD', neutralZone:!!extra.neutralZone, bias:extra.bias||'NEUTRAL', state:extra.state||'HOLD', vw:(extra.vw!=null?extra.vw:null), bb:(extra.bb!=null?extra.bb:null) };
}
function buildSignalSnapshot(){
  var allCandles = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var liveCandles = allCandles.filter(function(c){ return !c.historical; });
  if(allCandles.length < (typeof FNO_MIN_TRADE_CANDLES !== 'undefined' ? FNO_MIN_TRADE_CANDLES : 12)) return { ready:false, holdReason:'WARMUP', allCandles:allCandles, liveCandles:liveCandles };
  if(!liveCandles.length) return { ready:false, holdReason:'PREMARKET', allCandles:allCandles, liveCandles:liveCandles };
  var cPrices = allCandles.map(function(c){ return c.c; });
  var curCdl = allCandles[allCandles.length-1] || null;
  var prevCdl = allCandles.length >= 2 ? allCandles[allCandles.length-2] : null;
  var r9 = cPrices.length >= 10 ? rsi(cPrices, 9) : null;
  var r9Prev = cPrices.length > 10 ? rsi(cPrices.slice(0,-1), 9) : r9;
  var closedPrices = (S.candles||[]).map(function(c){ return c.c; });
  var ema9 = closedPrices.length >= 9 ? ema(closedPrices, 9) : null;
  var ema20 = closedPrices.length >= 20 ? ema(closedPrices, 20) : null;
  var ema9Prev = closedPrices.length >= 10 ? ema(closedPrices.slice(0,-1), 9) : ema9;
  var ema20Prev = closedPrices.length >= 21 ? ema(closedPrices.slice(0,-1), 20) : ema20;
  var bb = closedPrices.length >= 20 ? bollingerBands(closedPrices, 20, 2) : null;
  var atr14 = (typeof atr === 'function' && (S.candles||[]).length >= 15) ? atr((S.candles||[]), 14) : null;
  var vwap = (typeof getIntradayVwap === 'function') ? getIntradayVwap() : null;
  return {
    ready: !!(curCdl && r9 != null), holdReason:'', allCandles:allCandles, liveCandles:liveCandles, curCdl:curCdl, prevCdl:prevCdl, ltp:+(S.ltp||curCdl.c||0),
    r9:r9, r9Prev:r9Prev, ema9:ema9, ema20:ema20, ema9Prev:ema9Prev, ema20Prev:ema20Prev, vwap:vwap, bb:bb, atr14:atr14, dayType:S.dayType||'UNKNOWN', dayConf:+(S.dayConf||0),
    ceLtp:+(S.fnoCeLtp||0), peLtp:+(S.fnoPeLtp||0), ceSpreadPct:+(S.fnoCeSpreadPct||0), peSpreadPct:+(S.fnoPeSpreadPct||0), maxSpreadPct:+((typeof CFG!=='undefined'&&CFG&&CFG.maxSpreadPct)||0.8),
    maxPremiumAllowed:+((typeof CFG!=='undefined'&&CFG&&CFG.maxOptionPremium)||999999), neutralZone:!!S._neutralZone, raw:{}
  };
}
function updateRegimeState(snap){
  if(!S.regimeState){ S.regimeState = { stableType:snap.dayType||'UNKNOWN', pendingType:null, pendingCount:0, strength:+(snap.dayConf||0), lastChangeTs:Date.now() }; }
  var st=S.regimeState, rawType=snap.dayType||'UNKNOWN', rawConf=+(snap.dayConf||0);
  if(rawType === st.stableType){ st.pendingType=null; st.pendingCount=0; st.strength=+(st.strength*0.65 + rawConf*0.35).toFixed(2); return { rawType:rawType, stableType:st.stableType, confidence:st.strength, transition:false, weights:getRegimeWeights(st.stableType) }; }
  if(st.pendingType !== rawType){ st.pendingType=rawType; st.pendingCount=1; } else st.pendingCount += 1;
  var needBars = rawConf >= 80 ? 2 : 3; var minHoldMs = 2*60*1000;
  if(st.pendingCount >= needBars && (Date.now()-st.lastChangeTs) >= minHoldMs){ st.stableType=rawType; st.strength=rawConf; st.lastChangeTs=Date.now(); st.pendingType=null; st.pendingCount=0; }
  return { rawType:rawType, stableType:st.stableType, confidence:+(st.strength||rawConf||0), transition:rawType!==st.stableType, weights:getRegimeWeights(st.stableType) };
}
function resetTrendOpportunity(){
  S.trendOpp = {
    side:null, state:'NONE', regimeTag:null,
    startedTs:0, lastUpdateTs:0,
    impulseHigh:null, impulseLow:null, baseHigh:null, baseLow:null,
    pullbackDepthPct:0, reclaimActive:false,
    missedIgnition:false, lastIgnitionBlockedReason:'',
    exhaustionScore:0, lastOpportunityType:''
  };
  return S.trendOpp;
}
function detectTrendSideFromSnap(snap){
  var bull = snap.dayType !== 'SIDEWAYS_DAY' && snap.dayConf >= 45 && snap.ema9 > snap.ema20 && snap.ltp >= snap.vwap;
  var bear = snap.dayType !== 'SIDEWAYS_DAY' && snap.dayConf >= 45 && snap.ema9 < snap.ema20 && snap.ltp <= snap.vwap;
  if(bull) return 'CALL';
  if(bear) return 'PUT';
  return null;
}
function getSidewaysContinuationDecision(side, ctx){
  ctx = ctx || {};
  var dayType = ctx.dayType || 'UNKNOWN';
  if(dayType !== 'SIDEWAYS_DAY' && dayType !== 'FAKE_BREAKOUT_DAY' && dayType !== 'RANGE_BOUND') return { suppress:false, code:'', reason:'' };
  var ltp = +(ctx.ltp || 0), vwap = +(ctx.vwap || 0), ema9 = +(ctx.ema9 || 0), ema20 = +(ctx.ema20 || 0), r9 = ctx.r9;
  var bb = ctx.bb || null, curCdl = ctx.curCdl || null;
  var distVwapPct = (ltp > 0 && vwap > 0) ? Math.abs((ltp - vwap) / vwap) * 100 : null;
  var emaGapPct = (ltp > 0 && ema9 > 0 && ema20 > 0) ? Math.abs((ema9 - ema20) / ltp) * 100 : null;
  var closeNearLow = !!(curCdl && (curCdl.h - curCdl.l) > 0 && ((curCdl.c - curCdl.l) / Math.max(0.01, (curCdl.h - curCdl.l))) <= 0.35);
  var closeNearHigh = !!(curCdl && (curCdl.h - curCdl.c) / Math.max(0.01, (curCdl.h - curCdl.l)) <= 0.35);
  var atLowerBand = !!(bb && Number.isFinite(bb.lower) && ltp <= bb.lower * 1.003);
  var atUpperBand = !!(bb && Number.isFinite(bb.upper) && ltp >= bb.upper * 0.997);
  var bullishRangeEdge = side === 'CALL' && ((atLowerBand && closeNearHigh) || (r9 != null && r9 <= 46 && ltp <= vwap));
  var bearishRangeEdge = side === 'PUT' && ((atUpperBand && closeNearLow) || (r9 != null && r9 >= 54 && ltp >= vwap));
  var edgeReady = side === 'CALL' ? bullishRangeEdge : bearishRangeEdge;
  var centerChop = (distVwapPct !== null && distVwapPct < 0.18) && (emaGapPct !== null && emaGapPct < 0.08);
  if(edgeReady){
    return { suppress:false, code:'SIDEWAYS_EDGE_READY', reason: side === 'CALL' ? 'SIDEWAYS route — bullish range edge confirmed' : 'SIDEWAYS route — bearish range edge confirmed' };
  }
  if(centerChop){
    return { suppress:true, code: side === 'CALL' ? 'SIDEWAYS_CONT_CENTER_CALL' : 'SIDEWAYS_CONT_CENTER_PUT', reason: side === 'CALL' ? '⏭ SIDEWAYS route — CALL continuation suppressed in center chop; wait for lower-band reclaim / range edge' : '⏭ SIDEWAYS route — PUT continuation suppressed in center chop; wait for upper-band fade / range edge' };
  }
  return { suppress:true, code: side === 'CALL' ? 'SIDEWAYS_CONT_NO_EDGE_CALL' : 'SIDEWAYS_CONT_NO_EDGE_PUT', reason: side === 'CALL' ? '⏭ SIDEWAYS route — no bullish range edge yet; continuation path disabled' : '⏭ SIDEWAYS route — no bearish range edge yet; continuation path disabled' };
}
function trendStructureIntact(side, snap){
  if(side === 'CALL') return snap.ema9 >= snap.ema20 && snap.ltp >= snap.vwap;
  if(side === 'PUT') return snap.ema9 <= snap.ema20 && snap.ltp <= snap.vwap;
  return false;
}
function computeTrendPullbackDepthPct(opp, side, snap){
  if(side === 'CALL'){
    var hi = +(opp.impulseHigh!=null?opp.impulseHigh:snap.curCdl&&snap.curCdl.h||snap.ltp||0), lo = +(opp.baseLow!=null?opp.baseLow:snap.curCdl&&snap.curCdl.l||snap.ltp||0);
    var range = Math.max(0.01, hi - lo), retrace = Math.max(0, hi - (snap.ltp||0));
    return +(retrace / range).toFixed(4);
  }
  var lo = +(opp.impulseLow!=null?opp.impulseLow:snap.curCdl&&snap.curCdl.l||snap.ltp||0), hi = +(opp.baseHigh!=null?opp.baseHigh:snap.curCdl&&snap.curCdl.h||snap.ltp||0);
  var range = Math.max(0.01, hi - lo), retrace = Math.max(0, (snap.ltp||0) - lo);
  return +(retrace / range).toFixed(4);
}
function detectTrendReclaim(side, snap){
  if(side === 'CALL') return snap.ltp > snap.ema9 && snap.ema9 >= snap.ema20;
  if(side === 'PUT') return snap.ltp < snap.ema9 && snap.ema9 <= snap.ema20;
  return false;
}
function computeTrendExhaustion(opp, snap){
  var score = 0, r9 = +(snap.r9||0);
  if(opp.pullbackDepthPct >= 0.65) score += 0.45;
  if(snap.dayConf < 55) score += 0.25;
  if((opp.side === 'CALL' && r9 >= 68) || (opp.side === 'PUT' && r9 <= 32)) score += 0.45;
  var distEma = snap.ema9 ? Math.abs((snap.ltp - snap.ema9)/snap.ema9)*100 : 0;
  if(distEma >= 0.85) score += 0.35;
  return +score.toFixed(2);
}
function updateTrendOpportunityState(snap){
  if(!S.trendOpp) resetTrendOpportunity();
  var side = detectTrendSideFromSnap(snap);
  if(!side){ resetTrendOpportunity(); return S.trendOpp; }
  var now = Date.now();
  if(S.trendOpp.side !== side){
    S.trendOpp = { side:side, state:'IGNITION', regimeTag:side==='CALL'?'TREND_UP':'TREND_DOWN', startedTs:now, lastUpdateTs:now,
      impulseHigh:+(snap.curCdl&&snap.curCdl.h||snap.ltp||0), impulseLow:+(snap.curCdl&&snap.curCdl.l||snap.ltp||0),
      baseHigh:+(snap.curCdl&&snap.curCdl.h||snap.ltp||0), baseLow:+(snap.curCdl&&snap.curCdl.l||snap.ltp||0),
      pullbackDepthPct:0, reclaimActive:false, missedIgnition:false, lastIgnitionBlockedReason:'', exhaustionScore:0, lastOpportunityType:'' };
    return S.trendOpp;
  }
  var opp = S.trendOpp;
  opp.lastUpdateTs = now;
  opp.impulseHigh = Math.max(+(opp.impulseHigh||-Infinity), +(snap.curCdl&&snap.curCdl.h||snap.ltp||0));
  opp.impulseLow = Math.min(+(opp.impulseLow||Infinity), +(snap.curCdl&&snap.curCdl.l||snap.ltp||0));
  opp.baseHigh = Math.max(+(opp.baseHigh||-Infinity), +(snap.curCdl&&snap.curCdl.h||snap.ltp||0));
  opp.baseLow = Math.min(+(opp.baseLow||Infinity), +(snap.curCdl&&snap.curCdl.l||snap.ltp||0));
  opp.pullbackDepthPct = computeTrendPullbackDepthPct(opp, side, snap);
  opp.reclaimActive = detectTrendReclaim(side, snap);
  opp.exhaustionScore = computeTrendExhaustion(opp, snap);
  if(opp.exhaustionScore >= 1.5) opp.state = 'EXHAUSTING';
  else if(opp.reclaimActive && opp.pullbackDepthPct >= 0.15 && opp.pullbackDepthPct <= 0.55) opp.state = 'RECLAIM';
  else if(opp.pullbackDepthPct >= 0.15 && opp.pullbackDepthPct <= 0.55) opp.state = 'PULLBACK';
  else opp.state = opp.missedIgnition ? 'ACTIVE' : 'IGNITION';
  return opp;
}
function buildTrendOpportunityCandidate(side, opp, setupId, source, meta){
  return { family:'TREND_CONT', setupId:setupId, side:side, detected:true, baseScore:1.58, source:source, opportunityType:meta.opportunityType,
    meta:Object.assign({ pullbackClean:false, vwapHold:false, momentumConfirm:false, persistenceWeak:false, timingWeak:false, candleWeak:false, structureWeak:false, contextWeak:false, shapeWeak:false, strictModeSoft:false, impulseCandlePct:0, lateEntry:false, reclaimActive:!!(opp&&opp.reclaimActive), barsRun:0 }, meta) };
}

function countRecentBullBars(arr){
  arr = arr || [];
  var n = 0;
  for(var i = arr.length - 1; i >= Math.max(0, arr.length - 6); i--){
    var c = arr[i];
    if(c && c.c > c.o) n++; else break;
  }
  return n;
}
function countRecentBearBars(arr){
  arr = arr || [];
  var n = 0;
  for(var i = arr.length - 1; i >= Math.max(0, arr.length - 6); i--){
    var c = arr[i];
    if(c && c.c < c.o) n++; else break;
  }
  return n;
}
function detectTrendIgnitionCandidate(snap, regime, side){
  var opp = updateTrendOpportunityState(snap);
  var ema9=+(snap.ema9||0), ema20=+(snap.ema20||0), price=+(snap.ltp||0), vwap=+(snap.vwap||0), r9=+(snap.r9||0), prev=snap.prevCdl, cur=snap.curCdl;
  if(!opp || opp.side !== side || !cur || !prev || !price || !ema9 || !ema20 || !vwap || !r9) return null;
  if(opp.missedIgnition || (opp.state !== 'IGNITION' && opp.state !== 'ACTIVE')) return null;
  if(side === 'CALL'){
    if(!(ema9 >= ema20 && price >= vwap && r9 >= 52 && cur.c >= prev.h)) return null;
    return buildTrendOpportunityCandidate('CALL', opp, 'TREND_CONT_CALL', 'TREND_CONT_CALL', { opportunityType:'IGNITION', pullbackClean:cur.c >= prev.c, vwapHold:price >= vwap, momentumConfirm:r9 > (snap.r9Prev||r9), impulseCandlePct:price?Math.abs((cur.c-cur.o)/price)*100:0, lateEntry:r9>=68, maturityPhase:r9>=68?'LATE':'EARLY', transitionState:'CONTINUATION', exhaustionScore:opp.exhaustionScore, barsRun:(side==='CALL'?countRecentBullBars((snap.allCandles||[])):countRecentBearBars((snap.allCandles||[]))) });
  }
  if(side === 'PUT'){
    if(!(ema9 <= ema20 && price <= vwap && r9 <= 48 && cur.c <= prev.l)) return null;
    return buildTrendOpportunityCandidate('PUT', opp, 'TREND_CONT_PUT', 'TREND_CONT_PUT', { opportunityType:'IGNITION', pullbackClean:cur.c <= prev.c, vwapHold:price <= vwap, momentumConfirm:r9 < (snap.r9Prev||r9), impulseCandlePct:price?Math.abs((cur.c-cur.o)/price)*100:0, lateEntry:r9<=32, maturityPhase:r9<=32?'LATE':'EARLY', transitionState:'CONTINUATION', exhaustionScore:opp.exhaustionScore, barsRun:(side==='CALL'?countRecentBullBars((snap.allCandles||[])):countRecentBearBars((snap.allCandles||[]))) });
  }
  return null;
}
function detectTrendPullbackResumeCandidate(snap, regime, side){
  var opp = updateTrendOpportunityState(snap);
  var ema9=+(snap.ema9||0), ema20=+(snap.ema20||0), price=+(snap.ltp||0), vwap=+(snap.vwap||0), r9=+(snap.r9||0), prev=snap.prevCdl, cur=snap.curCdl;
  if(!opp || opp.side !== side || !cur || !prev || !price || !ema9 || !ema20 || !vwap || !r9) return null;
  if(!(opp.state === 'PULLBACK' || opp.state === 'RECLAIM')) return null;
  if(opp.pullbackDepthPct < 0.15 || opp.pullbackDepthPct > 0.55 || opp.exhaustionScore >= 1.5 || !opp.reclaimActive || !trendStructureIntact(side, snap)) return null;
  var reclaimStrength = opp.pullbackDepthPct >= 0.20 && opp.pullbackDepthPct <= 0.40 ? 'STRONG' : (opp.pullbackDepthPct >= 0.15 && opp.pullbackDepthPct <= 0.50 ? 'ACCEPTABLE' : 'WEAK');
  var renewal = evaluateResumeRenewalState(side, snap, opp);
  if(!renewal.renewalQualified) return null;
  if(renewal.baseLate && !renewal.renewedBreak) return null;
  if(side === 'CALL'){
    if(!((cur.c >= cur.o || cur.c >= prev.c) && price >= (ema9 * 0.998) && r9 >= 48 && r9 <= 70)) return null;
    return buildTrendOpportunityCandidate('CALL', opp, 'TREND_CONT_CALL_RESUME', 'TREND_CONT_CALL_RESUME', { opportunityType:'PULLBACK_RESUME', pullbackClean:true, vwapHold:price >= vwap, momentumConfirm:r9 >= (snap.r9Prev||r9), impulseCandlePct:price?Math.abs((cur.c-cur.o)/price)*100:0, lateEntry:r9>=68, pullbackDepthPct:opp.pullbackDepthPct, reclaimStrength:reclaimStrength, expansionState:renewal.renewedBreak ? 'READY' : ((r9 >= (snap.r9Prev||r9)) ? 'READY' : 'MARGINAL'), transitionState:renewal.renewedBreak ? 'RENEWAL' : 'RECLAIM', maturityPhase:renewal.maturityPhase, exhaustionScore:opp.exhaustionScore, barsRun:renewal.barsRun, renewedBreak:renewal.renewedBreak, renewalQualified:renewal.renewalQualified, baseLate:renewal.baseLate });
  }
  if(side === 'PUT'){
    if(!((cur.c <= cur.o || cur.c <= prev.c) && price <= (ema9 * 1.002) && r9 <= 52 && r9 >= 30)) return null;
    return buildTrendOpportunityCandidate('PUT', opp, 'TREND_CONT_PUT_RESUME', 'TREND_CONT_PUT_RESUME', { opportunityType:'PULLBACK_RESUME', pullbackClean:true, vwapHold:price <= vwap, momentumConfirm:r9 <= (snap.r9Prev||r9), impulseCandlePct:price?Math.abs((cur.c-cur.o)/price)*100:0, lateEntry:r9<=32, pullbackDepthPct:opp.pullbackDepthPct, reclaimStrength:reclaimStrength, expansionState:renewal.renewedBreak ? 'READY' : ((r9 <= (snap.r9Prev||r9)) ? 'READY' : 'MARGINAL'), transitionState:renewal.renewedBreak ? 'RENEWAL' : 'RECLAIM', maturityPhase:renewal.maturityPhase, exhaustionScore:opp.exhaustionScore, barsRun:renewal.barsRun, renewedBreak:renewal.renewedBreak, renewalQualified:renewal.renewalQualified, baseLate:renewal.baseLate });
  }
  return null;
}
function detectTrendContinuationCandidate(snap, regime, side){
  return detectTrendIgnitionCandidate(snap, regime, side);
}
function detectSqueezeBreakoutCandidate(snap, regime, side){
  var bb=snap.bb, cur=snap.curCdl, prev=snap.prevCdl, price=+(snap.ltp||0); if(!bb || !cur || !prev || !price) return null;
  var widthPct = bb.mid ? ((bb.upper - bb.lower) / bb.mid) * 100 : 0;
  if(widthPct < 0.38) return null;
  if(side === 'CALL' && cur.c > bb.upper && prev.c <= bb.upper) return { family:'SQUEEZE_BREAKOUT', setupId:'SQUEEZE_CALL', side:'CALL', detected:true, baseScore:1.48, source:'BB_SQ_CALL', meta:{ rejection:false, atBand:true, impulseCandlePct:price?Math.abs((cur.c-cur.o)/price)*100:0, lateEntry:false } };
  if(side === 'PUT' && cur.c < bb.lower && prev.c >= bb.lower) return { family:'SQUEEZE_BREAKOUT', setupId:'SQUEEZE_PUT', side:'PUT', detected:true, baseScore:1.48, source:'BB_SQ_PUT', meta:{ rejection:false, atBand:true, impulseCandlePct:price?Math.abs((cur.c-cur.o)/price)*100:0, lateEntry:false } };
  return null;
}
function ensureSidewaysState(){
  var d = new Date();
  var key = d.getFullYear() + '-' + (d.getMonth()+1) + '-' + d.getDate();
  if(!S._sidewaysState || S._sidewaysState.sessionKey !== key){
    S._sidewaysState = {
      sessionKey: key,
      totalTrades: 0,
      lastTradeTs: 0,
      lastSide: '',
      sameSideCooldownUntil: 0,
      lastRangeId: ''
    };
  }
  return S._sidewaysState;
}
function getRecentRangeBox(snap, lookback){
  var arr = (snap.allCandles || []).slice(-(lookback || 18));
  if(arr.length < 10) return null;

  var hi = -Infinity, lo = Infinity, closes = [], mids = [];
  for(var i=0;i<arr.length;i++){
    var c = arr[i];
    if(!c) continue;
    if(Number.isFinite(c.h)) hi = Math.max(hi, c.h);
    if(Number.isFinite(c.l)) lo = Math.min(lo, c.l);
    if(Number.isFinite(c.c)) closes.push(c.c);
    if(Number.isFinite(c.h) && Number.isFinite(c.l)) mids.push((c.h + c.l) / 2);
  }
  if(!Number.isFinite(hi) || !Number.isFinite(lo) || hi <= lo) return null;

  var width = hi - lo;
  var mean = closes.length ? closes.reduce(function(a,b){ return a+b; }, 0) / closes.length : (snap.ltp || 1);
  var widthPct = mean > 0 ? (width / mean) * 100 : 0;

  var midMean = mids.length ? mids.reduce(function(a,b){ return a+b; }, 0) / mids.length : ((hi + lo) / 2);
  var midVar = 0;
  for(var j=0;j<mids.length;j++) midVar += Math.pow(mids[j] - midMean, 2);
  var midSd = mids.length ? Math.sqrt(midVar / mids.length) : 0;

  return {
    hi: hi,
    lo: lo,
    mid: (hi + lo) / 2,
    width: width,
    widthPct: +widthPct.toFixed(2),
    midSdPct: mean > 0 ? +((midSd / mean) * 100).toFixed(3) : 0
  };
}
function classifyRangeLocation(price, box){
  if(!box || !price || box.width <= 0) return null;
  var pos = (price - box.lo) / box.width;
  var edgeBand = 0.18;
  var centerLo = 0.35, centerHi = 0.65;
  return {
    pos: +pos.toFixed(3),
    atLowEdge: pos <= edgeBand,
    atHighEdge: pos >= (1 - edgeBand),
    inCenter: pos >= centerLo && pos <= centerHi
  };
}
function isRangeStructureStable(snap, box){
  if(!box) return false;

  var price = +(snap.ltp || 0);
  var ema9 = +(snap.ema9 || 0), ema20 = +(snap.ema20 || 0), vwap = +(snap.vwap || 0);
  if(!price || !ema9 || !ema20 || !vwap) return false;

  var emaGapPct = Math.abs(ema9 - ema20) / price * 100;
  var distVwapPct = Math.abs(price - vwap) / vwap * 100;
  var bb = snap.bb || null;
  var bbWidthPct = (bb && bb.mid) ? (((bb.upper - bb.lower) / bb.mid) * 100) : null;

  if(box.widthPct < 0.45 || box.widthPct > 1.80) return false;
  if(emaGapPct > 0.16) return false;
  if(distVwapPct > 0.95) return false;
  if(bbWidthPct != null && bbWidthPct > 1.90) return false;
  if(box.midSdPct > 0.32) return false;

  return true;
}
function isBreakoutPressureAgainstReversal(side, snap, box){
  var c = snap.curCdl, p = snap.prevCdl;
  if(!c || !p || !box) return false;

  var barRange = Math.max(0.01, c.h - c.l);
  var bodyPct = Math.abs(c.c - c.o) / barRange;
  var closesOutsideHigh = c.c > box.hi;
  var closesOutsideLow  = c.c < box.lo;

  if(side === 'CALL') return closesOutsideLow && c.c < c.o && bodyPct >= 0.55;
  if(side === 'PUT') return closesOutsideHigh && c.c > c.o && bodyPct >= 0.55;
  return false;
}
function allowSidewaysRangeAttempt(side){
  var st = ensureSidewaysState();
  var now = Date.now();

  if(st.totalTrades >= 3) return { ok:false, blocker:'SIDEWAYS_SESSION_CAP' };
  if(now - st.lastTradeTs < 8 * 60 * 1000) return { ok:false, blocker:'SIDEWAYS_GLOBAL_COOLDOWN' };
  if(st.lastSide === side && now < st.sameSideCooldownUntil) return { ok:false, blocker:'SIDEWAYS_SAME_SIDE_COOLDOWN' };
  return { ok:true, blocker:'' };
}
function markSidewaysRangeTrade(side, rangeId){
  var st = ensureSidewaysState();
  st.totalTrades += 1;
  st.lastTradeTs = Date.now();
  st.lastSide = side;
  st.sameSideCooldownUntil = Date.now() + (12 * 60 * 1000);
  st.lastRangeId = rangeId || '';
}
function detectRangeReversionCandidate(snap, regime, side){
  var stableType = (regime && regime.stableType) || snap.dayType || S.dayType || 'UNKNOWN';
  var conf = +((regime && regime.confidence) || snap.dayConf || S.dayConf || 0);
  if(stableType !== 'SIDEWAYS_DAY' && stableType !== 'FAKE_BREAKOUT_DAY' && stableType !== 'RANGE_BOUND') return null;
  if(conf < 55) return null;

  var allow = allowSidewaysRangeAttempt(side);
  if(!allow.ok) return null;

  var box = getRecentRangeBox(snap, 18);
  if(!box || !isRangeStructureStable(snap, box)) return null;

  var c = snap.curCdl, p = snap.prevCdl, bb = snap.bb || null;
  var price = +(snap.ltp || 0), vwap = +(snap.vwap || 0), r9 = +(snap.r9 || 0), r9Prev = +(snap.r9Prev || r9);
  if(!c || !p || !price || !vwap) return null;

  var loc = classifyRangeLocation(price, box);
  if(!loc || loc.inCenter) return null;

  var lowerBandTouch = !!(bb && (price <= bb.lower * 1.004 || c.l <= bb.lower));
  var upperBandTouch = !!(bb && (price >= bb.upper * 0.996 || c.h >= bb.upper));

  var bullishReject = c.c > c.o && c.c >= (c.l + ((c.h - c.l) * 0.62)) && (c.c > p.c || c.c > p.o);
  var bearishReject = c.c < c.o && c.c <= (c.l + ((c.h - c.l) * 0.38)) && (c.c < p.c || c.c < p.o);

  var rsiTurnUp = r9 > r9Prev;
  var rsiTurnDn = r9 < r9Prev;
  var distVwapPct = Math.abs((price - vwap) / vwap) * 100;
  var rangeId = stableType + ':' + box.lo.toFixed(0) + ':' + box.hi.toFixed(0);

  if(side === 'CALL'){
    if(!loc.atLowEdge) return null;
    if(!(lowerBandTouch || distVwapPct >= 0.30)) return null;
    if(!(r9 <= 38 || (r9 <= 44 && rsiTurnUp))) return null;
    if(!bullishReject) return null;
    if(isBreakoutPressureAgainstReversal('CALL', snap, box)) return null;

    return {
      family:'RANGE_REVERSION',
      setupId:'RANGE_REV_CALL',
      side:'CALL',
      detected:true,
      baseScore:1.62,
      source:'RANGE_REV_CALL',
      meta:{
        rangeId:rangeId,
        rangeHi:+box.hi.toFixed(2),
        rangeLo:+box.lo.toFixed(2),
        rangeMid:+box.mid.toFixed(2),
        rangeWidthPct:box.widthPct,
        edgePos:loc.pos,
        edgeTag:'LOW_EDGE',
        atBand:lowerBandTouch,
        rejection:true,
        rsiExtreme:r9 <= 35,
        rsiRecovering:rsiTurnUp,
        distVwapPct:+distVwapPct.toFixed(2),
        tightStop:true,
        smallerTarget:true,
        lateEntry:false,
        centerRisk:false,
        breakoutPressure:false,
        profileHint:'RANGE_SCALP'
      }
    };
  }

  if(side === 'PUT'){
    if(!loc.atHighEdge) return null;
    if(!(upperBandTouch || distVwapPct >= 0.30)) return null;
    if(!(r9 >= 62 || (r9 >= 56 && rsiTurnDn))) return null;
    if(!bearishReject) return null;
    if(isBreakoutPressureAgainstReversal('PUT', snap, box)) return null;

    return {
      family:'RANGE_REVERSION',
      setupId:'RANGE_REV_PUT',
      side:'PUT',
      detected:true,
      baseScore:1.62,
      source:'RANGE_REV_PUT',
      meta:{
        rangeId:rangeId,
        rangeHi:+box.hi.toFixed(2),
        rangeLo:+box.lo.toFixed(2),
        rangeMid:+box.mid.toFixed(2),
        rangeWidthPct:box.widthPct,
        edgePos:loc.pos,
        edgeTag:'HIGH_EDGE',
        atBand:upperBandTouch,
        rejection:true,
        rsiExtreme:r9 >= 65,
        rsiRecovering:rsiTurnDn,
        distVwapPct:+distVwapPct.toFixed(2),
        tightStop:true,
        smallerTarget:true,
        lateEntry:false,
        centerRisk:false,
        breakoutPressure:false,
        profileHint:'RANGE_SCALP'
      }
    };
  }

  return null;
}
function detectRsiReversionCandidate(snap, regime, side){
  var r9=+(snap.r9||0), r9Prev=+(snap.r9Prev||r9), price=+(snap.ltp||0), vwap=+(snap.vwap||0);
  if(!r9 || !price || !vwap) return null;
  if(side==='CALL' && r9Prev < 55 && r9 > 55 && price >= vwap) return { family:'RSI_REVERSION', setupId:'RSI_REV_CALL', side:'CALL', detected:true, baseScore:1.30, source:'RSI_P1_CALL', meta:{ rejection:false, atBand:false, rsiExtreme:false, impulseCandlePct:0, lateEntry:r9>63 } };
  if(side==='PUT' && r9Prev > 45 && r9 < 45 && price <= vwap) return { family:'RSI_REVERSION', setupId:'RSI_REV_PUT', side:'PUT', detected:true, baseScore:1.30, source:'RSI_P1_PUT', meta:{ rejection:false, atBand:false, rsiExtreme:false, impulseCandlePct:0, lateEntry:r9<37 } };
  return null;
}

function detectRsiContextCandidate(snap, regime, side){
  var bbWidth = (snap.bb && snap.bb.mid) ? (((snap.bb.upper - snap.bb.lower) / snap.bb.mid) * 100) : null;
  var ctx = {
    candles: snap.allCandles || [],
    prevCdl: snap.prevCdl,
    curCdl: snap.curCdl,
    ltp: snap.ltp,
    r9: snap.r9,
    r9prev: snap.r9Prev,
    e9: snap.ema9,
    e20: snap.ema20,
    e9prev: snap.ema9Prev,
    e20prev: snap.ema20Prev,
    vw: snap.vwap,
    bbWidth: bbWidth,
    squeezeBreakout: false
  };
  var found = detectRsiEngineV2(ctx);
  if(!found || found.side !== side) return null;
  var meta = found.ctxMeta || {}, ex = meta.exhaustion || {}, tm = meta.timing || {}, pb = meta.pullback || {}, ch = meta.chop || {}, mt = meta.maturity || {}, rc = meta.reclaim || {}, er = meta.expansion || {}, tr = meta.transition || {};
  return {
    family: found.family,
    setupId: found.family + '_' + side,
    side: side,
    detected: true,
    baseScore: found.family.indexOf('REVERSAL') >= 0 ? 1.40 : 1.55,
    source: found.family,
    meta: {
      pullbackGrade: pb.grade || 'UNKNOWN',
      pullbackRetrace: pb.retracePct,
      pullbackHealth: pb.health || 'UNKNOWN',
      exhausted: !!ex.exhausted,
      exhaustionScore: +(ex.score || 0),
      emaGapExpanding: !!(ex.emaGap && ex.emaGap.expanding),
      chopState: ch.state || 'FLOW',
      corridorDirty: !!ch.corridorDirty,
      reclaimConfirmed: !!tm.reclaimed,
      rejectionSeen: !!tm.rejectionSeen,
      confirmCandle: !!tm.confirmCandle,
      reclaimStrength: rc.label || '',
      vwapAccepted: !!rc.vwapAccepted,
      followThrough: rc.followThrough || '',
      maturityPhase: mt.phase || '',
      maturityScore: +(mt.score || 0),
      pushCount: +(mt.pushCount || 0),
      expansionState: er.state || '',
      expansionScore: +(er.score || 0),
      premiumDecayRisk: !!(er.premiumCtx && er.premiumCtx.decayRisk),
      transitionState: tr.state || '',
      transitionScore: +(tr.score || 0),
      candleWeak: !tm.confirmCandle,
      contextWeak: ch.state === 'SOFT_CHOP' || pb.grade === 'DEEP' || tr.state === 'TRANSITION_RISK_MED' || er.state === 'MARGINAL',
      lateEntry: mt.phase === 'LATE' || mt.phase === 'EXHAUSTION' || !!ex.exhausted,
      softLiquidity: false,
      hardLiquidity: false
    }
  };
}

function detectAllSetupFamilies(snap, regime){
  var out = [];
  updateTrendOpportunityState(snap);
  ['CALL','PUT'].forEach(function(side){
    var tc = detectTrendContinuationCandidate(snap, regime, side); if(tc) out.push(applyContinuationFreshnessToCandidate(tc, snap));
    var tr = detectTrendPullbackResumeCandidate(snap, regime, side); if(tr) out.push(applyContinuationFreshnessToCandidate(tr, snap));
    var sb = detectSqueezeBreakoutCandidate(snap, regime, side); if(sb) out.push(sb);
    var rr = detectRangeReversionCandidate(snap, regime, side); if(rr) out.push(rr);
    var rv = detectRsiReversionCandidate(snap, regime, side); if(rv) out.push(rv);
    var rx = detectRsiContextCandidate(snap, regime, side); if(rx) out.push(rx);
  });
  return out;
}
function checkHardValidity(candidate, snap, regime){
  var side=candidate.side, spreadPct=side==='CALL'?+(snap.ceSpreadPct||0):+(snap.peSpreadPct||0), premium=side==='CALL'?+(snap.ceLtp||0):+(snap.peLtp||0), ema9=+(snap.ema9||0), ema20=+(snap.ema20||0), price=+(snap.ltp||0), vwap=+(snap.vwap||0);
  var stableType = (regime && regime.stableType) || snap.dayType || S.dayType || 'UNKNOWN';
  var behaviorPlan = getBehaviorSetupPlan(stableType);

  if(behaviorPlan.blocked.indexOf(candidate.family) > -1) return { ok:false, blocker:'BEHAVIOR_ROUTE_BLOCK_' + candidate.family };
  if((stableType === 'SIDEWAYS_DAY' || stableType === 'FAKE_BREAKOUT_DAY' || stableType === 'RANGE_BOUND') && candidate.family !== 'RANGE_REVERSION'){
    return { ok:false, blocker:'SIDEWAYS_RANGE_ONLY' };
  }

  if(spreadPct && spreadPct > +(snap.maxSpreadPct||0.8)) return { ok:false, blocker:'SPREAD_TOO_WIDE' };
  if(!premium || premium < 20 || premium > +(snap.maxPremiumAllowed||999999)) return { ok:false, blocker:'PREMIUM_INVALID' };

  if(candidate.family === 'RANGE_REVERSION'){
    var m = candidate.meta || {};
    if(m.centerRisk) return { ok:false, blocker:'RANGE_CENTER_CHOP' };
    if(m.breakoutPressure) return { ok:false, blocker:'RANGE_BREAKOUT_PRESSURE' };
    if((m.rangeWidthPct || 0) < 0.45) return { ok:false, blocker:'RANGE_TOO_TIGHT' };
    if((m.rangeWidthPct || 0) > 1.80) return { ok:false, blocker:'RANGE_TOO_WIDE' };

    var emaGapPct = price > 0 ? (Math.abs(ema9 - ema20) / price) * 100 : 0;
    if(emaGapPct > 0.16) return { ok:false, blocker:'RANGE_EMA_EXPANDING' };

    var distVwapPct = vwap > 0 ? Math.abs((price - vwap) / vwap) * 100 : 0;
    if(distVwapPct < 0.22) return { ok:false, blocker:'RANGE_NOT_STRETCHED' };
  }

  var emaGap=Math.abs(ema9-ema20), strongCall = side==='CALL' && ema9<ema20 && price<vwap, strongPut = side==='PUT' && ema9>ema20 && price>vwap;
  if(candidate.family === 'TREND_CONT' && (strongCall || strongPut) && emaGap >= Math.max(price*0.00045, 8)) return { ok:false, blocker:'EMA_VWAP_STRONG_CONTRADICTION' };
  if(candidate.meta && candidate.meta.opportunityType === 'PULLBACK_RESUME'){
    var pd = +(candidate.meta.pullbackDepthPct||0);
    if(pd < 0.20) return { ok:false, blocker:'PULLBACK_TOO_SHALLOW' };
    if(pd > 0.45) return { ok:false, blocker:'PULLBACK_TOO_DEEP' };
    if(candidate.meta.exhaustionScore > 1.2) return { ok:false, blocker:'TREND_EXHAUSTED' };
    if(!candidate.meta.renewalQualified) return { ok:false, blocker:'RESUME_RENEWAL_NOT_CONFIRMED' };
    if(candidate.meta.baseLate && !candidate.meta.renewedBreak) return { ok:false, blocker:'LATE_RESUME_NO_RENEWAL' };
  }
  if(candidate.family === 'TREND_CONT' && candidate.meta){
    if(candidate.meta.freshnessBlocked) return { ok:false, blocker:candidate.meta.freshnessBlockReason || 'FRESHNESS_BLOCKED' };
    if(candidate.meta.freshness === 'LATE') return { ok:false, blocker:'LATE_CONTINUATION' };
  }
  if(candidate.meta && candidate.meta.impulseCandlePct && candidate.meta.impulseCandlePct > 0.55) return { ok:false, blocker:'UNSAFE_IMPULSE' };
  return { ok:true, blocker:'' };
}
function getEmaAlignmentState(side, snap){
  var ema9=+(snap.ema9||0), ema20=+(snap.ema20||0), price=+(snap.ltp||0), vwap=+(snap.vwap||0), gap=Math.abs(ema9-ema20);
  var aligned=(side==='CALL'&&ema9>=ema20)||(side==='PUT'&&ema9<=ema20); if(aligned) return { state:'ALIGNED', penalty:0, hardBlock:false };
  var vwapSupport=(side==='CALL'&&price>=vwap)||(side==='PUT'&&price<=vwap); if(gap <= Math.max(price*0.00035,6) || vwapSupport) return { state:'SOFT', penalty:-0.22, hardBlock:false };
  return { state:'OPPOSED', penalty:-0.55, hardBlock:!vwapSupport && gap > Math.max(price*0.00045,10) };
}
function classifyCandidateQuality(candidate, snap, regime){
  var score=0, notes=[]; function add(tag, pts){ score+=pts; if(tag) notes.push(tag); }
  var ema=getEmaAlignmentState(candidate.side, snap); if(ema.state==='SOFT') add('EMA_SOFT',-0.25); if(ema.state==='OPPOSED') add('EMA_OPPOSED',-0.55);
  var m=candidate.meta||{}; if(m.timingWeak) add('TIMING_WEAK',-0.18); if(m.candleWeak) add('CANDLE_WEAK',-0.20); if(m.structureWeak) add('STRUCTURE_WEAK',-0.25); if(m.contextWeak) add('CONTEXT_WEAK',-0.20); if(m.shapeWeak) add('SHAPE_WEAK',-0.20); if(m.persistenceWeak) add('PERSISTENCE_WEAK',-0.15); if(m.strictModeSoft) add('STRICT_SOFT',-0.12); if(m.lateEntry) add('LATE_ENTRY',-0.35);
  if(candidate.family==='TREND_CONT'){ if(m.pullbackClean) add('PULLBACK_CLEAN',0.35); if(m.vwapHold) add('VWAP_HOLD',0.25); if(m.momentumConfirm) add('MOMO_CONFIRM',0.25); if(m.freshness==='FRESH_BREAK') add('FRESH_BREAK',0.55); else if(m.freshness==='RECLAIM') add('RECLAIM_FRESH',0.40); else if(m.freshness==='CONTINUATION') add('CONT_KEEPALIVE',-0.10); else if(m.freshness==='RECYCLED') add('RECYCLED',-1.20); else if(m.freshness==='LATE') add('LATE_CONT',-1.00); if(m.freshnessScoreAdj) add('FRESHNESS_ADJ', +(m.freshnessScoreAdj||0)); }
  if(candidate.family==='RANGE_REVERSION'){ if(m.rejection) add('REJECTION',0.30); if(m.atBand) add('AT_BAND',0.25); if(m.rsiExtreme) add('RSI_EXTREME',0.20); }
  var label='UNSAFE'; if(score>=0.35) label='CLEAN'; else if(score>=-0.35) label='UNCLEAN'; else if(score>=-0.90) label='STRETCHED'; if(ema.hardBlock) label='UNSAFE';
  return { label:label, score:+score.toFixed(2), notes:notes, emaState:ema.state, unsafe:label==='UNSAFE' };
}

function classifyRsiCandidateQuality(candidate, snap, regime){
  var m = candidate.meta || {};
  var score = 0, notes = [];
  function add(tag, pts){ score += pts; if(tag) notes.push(tag); }

  if(m.pullbackGrade === 'SHALLOW') add('PB_SHALLOW', 0.75);
  else if(m.pullbackGrade === 'NORMAL') add('PB_NORMAL', 0.45);
  else if(m.pullbackGrade === 'DEEP') add('PB_DEEP', -0.35);
  else if(m.pullbackGrade === 'BROKEN') add('PB_BROKEN', -1.35);

  if(m.pullbackHealth === 'ORDERLY') add('PB_ORDERLY', 0.35);
  else if(m.pullbackHealth === 'MESSY') add('PB_MESSY', -0.40);
  else if(m.pullbackHealth === 'STRUCTURAL_DAMAGE') add('PB_STRUCT_DAMAGE', -0.80);

  if(m.maturityPhase === 'EARLY') add('MAT_EARLY', 0.55);
  else if(m.maturityPhase === 'MID') add('MAT_MID', 0.20);
  else if(m.maturityPhase === 'LATE') add('MAT_LATE', -0.45);
  else if(m.maturityPhase === 'EXHAUSTION') add('MAT_EXHAUST', -1.10);

  add('EXHAUSTION_SCORE', +(m.exhaustionScore || 0));
  if(m.emaGapExpanding) add('EMA_EXPAND', 0.20);

  if(m.chopState === 'SOFT_CHOP') add('SOFT_CHOP', -0.55);
  else if(m.chopState === 'HARD_CHOP') add('HARD_CHOP', -1.35);
  if(m.corridorDirty) add('CORRIDOR_DIRTY', -0.45);

  if(m.reclaimStrength === 'STRONG') add('RECLAIM_STRONG', 0.95);
  else if(m.reclaimStrength === 'ACCEPTABLE') add('RECLAIM_OK', 0.35);
  else if(m.reclaimStrength === 'WEAK') add('RECLAIM_WEAK', -0.75);
  else if(m.reclaimConfirmed) add('RECLAIM_BASE', 0.20);

  if(m.rejectionSeen) add('REJECTION_OK', 0.15);
  if(m.confirmCandle) add('CONFIRM_CANDLE', 0.15);
  if(m.vwapAccepted) add('VWAP_ACCEPT', 0.25);
  else if(m.reclaimStrength) add('VWAP_NOT_ACCEPTED', -0.25);

  if(m.expansionState === 'READY') add('EXP_READY', 0.55);
  else if(m.expansionState === 'MARGINAL') add('EXP_MARGINAL', -0.15);
  else if(m.expansionState === 'NOT_READY') add('EXP_NOT_READY', -0.80);

  if(m.transitionState === 'TRANSITION_RISK_MED') add('TRANSITION_MED', -0.55);
  else if(m.transitionState === 'TRANSITION_RISK_HIGH') add('TRANSITION_HIGH', -1.10);

  if(m.candleWeak) add('CANDLE_WEAK', -0.20);
  if(m.contextWeak) add('CONTEXT_WEAK', -0.20);
  if(m.lateEntry) add('LATE_ENTRY', -0.25);
  if(m.softLiquidity) add('LIQ_SOFT', -0.20);
  if(m.hardLiquidity) add('LIQ_HARD', -0.60);

  var label = 'UNSAFE';
  if(score >= 1.65) label = 'CLEAN';
  else if(score >= 0.35) label = 'UNCLEAN';
  else if(score >= -0.90) label = 'STRETCHED';

  return {
    label:label,
    score:+score.toFixed(2),
    notes:notes,
    unsafe:label==='UNSAFE',
    dims:{
      pullbackQuality:m.pullbackGrade || '',
      trendMaturity:m.maturityPhase || '',
      exhaustionPressure:+(m.exhaustionScore || 0),
      chopPressure:m.chopState || '',
      reclaimStrength:m.reclaimStrength || '',
      expansionReadiness:m.expansionState || '',
      transitionState:m.transitionState || ''
    }
  };
}
function mapRsiExecutionProfile(candidate, snap, regime){
  if(!candidate.validity || !candidate.validity.ok) return { action:'SKIP', size:0, label:'SKIP', reason:(candidate.validity&&candidate.validity.blocker)||'INVALID' };
  var q = candidate.quality || { label:'UNSAFE', unsafe:true };
  var m = candidate.meta || {};
  if(q.unsafe) return { action:'SKIP', size:0, label:'SKIP', reason:'QUALITY_UNSAFE' };
  if(m.pullbackGrade === 'BROKEN') return { action:'SKIP', size:0, label:'SKIP', reason:'BROKEN_PULLBACK' };
  if(m.chopState === 'HARD_CHOP') return { action:'SKIP', size:0, label:'SKIP', reason:'HARD_CHOP' };
  if(m.transitionState === 'TRANSITION_RISK_HIGH' && m.reclaimStrength !== 'STRONG') return { action:'SKIP', size:0, label:'SKIP', reason:'TRANSITION_HIGH' };
  if(m.expansionState === 'NOT_READY' && !m.exceptionalReset) return { action:'SKIP', size:0, label:'SKIP', reason:'NO_EXPANSION_POTENTIAL' };
  if(m.maturityPhase === 'EXHAUSTION') return { action:'SKIP', size:0, label:'SKIP', reason:'TERMINAL_EXHAUSTION' };

  var size = 1.0;
  if(q.label === 'CLEAN') size = 1.0;
  else if(q.label === 'UNCLEAN') size = 0.65;
  else if(q.label === 'STRETCHED') size = 0.30;

  if(m.maturityPhase === 'MID') size *= 0.90;
  else if(m.maturityPhase === 'LATE') size *= 0.65;
  else if(m.maturityPhase === 'EXHAUSTION') size *= 0.30;

  if(m.pullbackGrade === 'DEEP') size *= 0.75;
  if(m.reclaimStrength === 'STRONG') size *= 1.05;
  else if(m.reclaimStrength === 'ACCEPTABLE') size *= 0.90;
  else if(m.reclaimStrength === 'WEAK') size *= 0.50;

  if(m.expansionState === 'READY') size *= 1.00;
  else if(m.expansionState === 'MARGINAL') size *= 0.70;
  else if(m.expansionState === 'NOT_READY') size *= 0.35;

  if(m.transitionState === 'TRANSITION_RISK_MED') size *= 0.65;
  if(m.chopState === 'SOFT_CHOP') size *= 0.75;
  if((m.exhaustionScore || 0) <= -0.75) size *= 0.65;
  if(regime.transition) size *= 0.80;
  if(m.softLiquidity) size *= 0.75;
  if(m.hardLiquidity) size *= 0.40;
  if(m.premiumDecayRisk) size *= 0.70;

  size = +Math.max(0, Math.min(1.0, size)).toFixed(2);
  if(size >= 0.82) return { action:'ENTER', size:size, label:'FULL', reason:'CTX_V3_FULL' };
  if(size >= 0.42) return { action:'ENTER', size:size, label:'REDUCED', reason:'CTX_V3_REDUCED' };
  if(size >= 0.18) return { action:'ENTER', size:size, label:'MICRO', reason:'CTX_V3_MICRO' };
  return { action:'SKIP', size:0, label:'SKIP', reason:'SIZE_TOO_SMALL' };
}

function mapExecutionProfile(candidate, snap, regime){
  if(!candidate.validity || !candidate.validity.ok) return { action:'SKIP', size:0, label:'SKIP', reason:(candidate.validity&&candidate.validity.blocker)||'INVALID' };
  var q=candidate.quality || { label:'UNSAFE', unsafe:true }; if(q.unsafe) return { action:'SKIP', size:0, label:'SKIP', reason:'QUALITY_UNSAFE' };
  var m=candidate.meta||{};
  if(candidate.family==='TREND_CONT' && (m.freshnessBlocked || m.freshness==='RECYCLED')) return { action:'SKIP', size:0, label:'SKIP', reason:m.freshnessBlockReason||'RECYCLED_CONTINUATION' };
  if(candidate.family==='TREND_CONT' && m.freshness==='LATE') return { action:'SKIP', size:0, label:'SKIP', reason:'LATE_CONTINUATION' };
  var baseSize=1.0; if(candidate.family==='RANGE_REVERSION') baseSize=0.60; if(q.label==='CLEAN') baseSize=Math.max(baseSize,0.90); else if(q.label==='UNCLEAN') baseSize=Math.min(baseSize,0.65); else if(q.label==='STRETCHED') baseSize=Math.min(baseSize,0.35);
  if(candidate.family==='TREND_CONT'){
    if(m.freshness==='RECLAIM') baseSize *= Math.max(0.82, +(m.freshnessSizeMult||0.82));
    else if(m.freshness==='CONTINUATION') baseSize *= Math.max(0.45, +(m.freshnessSizeMult||0.68));
    else if(m.freshness==='FRESH_BREAK') baseSize *= 1.00;
  }
  var familyWeight=(regime.weights&&regime.weights[candidate.family])||1.0, finalSize=+(baseSize*familyWeight).toFixed(2);
  if(finalSize>=0.85) return { action:'ENTER', size:finalSize, label:'FULL', reason:'VALID_CLEAN' }; if(finalSize>=0.45) return { action:'ENTER', size:finalSize, label:'REDUCED', reason:'VALID_REDUCED' }; if(finalSize>=0.25) return { action:'ENTER', size:finalSize, label:'MICRO', reason:'VALID_MICRO' }; return { action:'SKIP', size:0, label:'SKIP', reason:'SIZE_TOO_SMALL' };
}
function rankCandidate(candidate, snap, regime){
  if(!candidate.execProfile || candidate.execProfile.action !== 'ENTER') return -999; var familyWeight=(regime.weights&&regime.weights[candidate.family])||1.0, execAdj=candidate.execProfile.label==='FULL'?0.50:(candidate.execProfile.label==='REDUCED'?0.20:-0.10); return +(((candidate.baseScore||0)*familyWeight)+(candidate.quality?candidate.quality.score:0)+execAdj).toFixed(2);
}
function chooseBestCandidate(candidates, snap, regime){
  var live=(candidates||[]).filter(function(c){ return c && c.detected && c.execProfile && c.execProfile.action==='ENTER'; }); if(!live.length) return null; live.sort(function(a,b){ return b.rank-a.rank; }); if(live.length>=2 && live[0].side!==live[1].side && Math.abs(live[0].rank-live[1].rank)<0.18) return null; return live[0];
}
function finalizeFnoSignal(chosen, snap, regime){
  if(!chosen) return holdSignal('NO_EXECUTABLE_CANDIDATE', { r9:snap.r9, bias:regime.stableType, vw:snap.vwap, bb:snap.bb });
  var sig='HOLD'; if(chosen.side==='CALL') sig = chosen.execProfile.label==='MICRO' ? 'CALL_SMALL' : 'CALL'; else if(chosen.side==='PUT') sig = chosen.execProfile.label==='MICRO' ? 'PUT_SMALL' : 'PUT';
  S.fnoEntrySrc = chosen.setupId || chosen.source || chosen.family;
  S.pendingExecProfile = chosen.execProfile;
  S._entryIntelMeta = {
    source: S.fnoEntrySrc,
    tier: (chosen.execProfile && chosen.execProfile.label) || S._entryTier || 'STANDARD',
    qualityTotal: (chosen.quality && Number.isFinite(chosen.quality.score)) ? chosen.quality.score : 0,
    dayConf: (regime && regime.confidence) || snap.dayConf || S.dayConf || 0,
    chaseRisk: !!(chosen.meta && chosen.meta.lateEntry),
    earlyEntry: false,
    rangeId: chosen.meta && chosen.meta.rangeId ? chosen.meta.rangeId : '',
    profileHint: chosen.meta && chosen.meta.profileHint ? chosen.meta.profileHint : '',
    family: chosen.family || ''
  };
  return { sig:sig, rawSig:sig, conf:Math.min(95, Math.max(52, Math.round(50 + chosen.rank * 10))), r9:snap.r9, reason:'['+chosen.family+' '+chosen.execProfile.label+'] '+chosen.execProfile.reason, neutralZone:!!snap.neutralZone, bias:regime.stableType || snap.dayType || 'UNKNOWN', state:chosen.family, vw:snap.vwap, bb:snap.bb, entryScoreCall:(chosen.side==='CALL'?chosen.rank:0), entryScorePut:(chosen.side==='PUT'?chosen.rank:0) };
}


function getRsiRegimeBias(ctx){
  var bullScore = 0, bearScore = 0;
  if(ctx.vw != null && ctx.ltp > ctx.vw) bullScore += 1;
  if(ctx.vw != null && ctx.ltp < ctx.vw) bearScore += 1;
  if(ctx.e9 != null && ctx.e20 != null && ctx.e9 > ctx.e20) bullScore += 1;
  if(ctx.e9 != null && ctx.e20 != null && ctx.e9 < ctx.e20) bearScore += 1;
  if(ctx.e20 != null && ctx.ltp > ctx.e20) bullScore += 1;
  if(ctx.e20 != null && ctx.ltp < ctx.e20) bearScore += 1;
  if(ctx.e9 != null && ctx.e9prev != null && ctx.e9 > ctx.e9prev) bullScore += 1;
  if(ctx.e9 != null && ctx.e9prev != null && ctx.e9 < ctx.e9prev) bearScore += 1;
  if(ctx.e20 != null && ctx.e20prev != null && ctx.e20 > ctx.e20prev) bullScore += 1;
  if(ctx.e20 != null && ctx.e20prev != null && ctx.e20 < ctx.e20prev) bearScore += 1;
  if(ctx.adxVal != null && ctx.adxVal >= 18){
    if(ctx.e9 != null && ctx.e20 != null && ctx.e9 > ctx.e20) bullScore += 0.5;
    if(ctx.e9 != null && ctx.e20 != null && ctx.e9 < ctx.e20) bearScore += 0.5;
  }
  if(bullScore >= 4 && bullScore > bearScore + 1) return 'BULLISH';
  if(bearScore >= 4 && bearScore > bullScore + 1) return 'BEARISH';
  if(Math.abs(bullScore - bearScore) <= 1) return 'TRANSITION';
  return 'NEUTRAL';
}
function hasBullStructureBreak(cur, prev, e20, vw){
  if(!cur || !prev) return false;
  return cur.c > prev.h && (e20 == null || cur.c > e20) && (vw == null || cur.c > vw);
}
function hasBearStructureBreak(cur, prev, e20, vw){
  if(!cur || !prev) return false;
  return cur.c < prev.l && (e20 == null || cur.c < e20) && (vw == null || cur.c < vw);
}
function getRsiSlope(r9, r9prev){
  if(r9 == null || r9prev == null) return 0;
  return +(r9 - r9prev).toFixed(2);
}

function clampNum(x, lo, hi){ return Math.max(lo, Math.min(hi, x)); }
function candleBodyPct(c){
  if(!c || c.h == null || c.l == null) return 0;
  var range = Math.max(0.01, c.h - c.l);
  return Math.abs(c.c - c.o) / range;
}
function lowerWickPct(c){
  if(!c || c.h == null || c.l == null) return 0;
  var range = Math.max(0.01, c.h - c.l);
  var wick = Math.max(0, Math.min(c.o, c.c) - c.l);
  return wick / range;
}
function upperWickPct(c){
  if(!c || c.h == null || c.l == null) return 0;
  var range = Math.max(0.01, c.h - c.l);
  var wick = Math.max(0, c.h - Math.max(c.o, c.c));
  return wick / range;
}
function median(arr){
  if(!arr || !arr.length) return 0;
  var s = arr.slice().sort(function(a,b){ return a-b; });
  var m = Math.floor(s.length/2);
  return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2;
}
function getRecentSwingStats(candles){
  var arr = (candles || []).slice(-12);
  if(arr.length < 5) return null;
  var high = -Infinity, low = Infinity, highIdx = -1, lowIdx = -1;
  for(var i=0;i<arr.length;i++){
    if(arr[i].h > high){ high = arr[i].h; highIdx = i; }
    if(arr[i].l < low){ low = arr[i].l; lowIdx = i; }
  }
  return { high:high, low:low, highIdx:highIdx, lowIdx:lowIdx, arr:arr };
}
function assessPullbackCall(ctx){
  var sw = getRecentSwingStats(ctx.candles);
  if(!sw || ctx.e20 == null) return { grade:'UNKNOWN', score:0, canContinue:true, retracePct:null };
  var recent = sw.arr;
  var swingHigh = sw.high;
  var baseSlice = recent.slice(0, Math.max(1, sw.highIdx + 1));
  var pbSlice = recent.slice(Math.max(0, sw.highIdx));
  var baseLow = Math.min.apply(null, baseSlice.map(function(c){ return c.l; }));
  var pullbackLow = Math.min.apply(null, pbSlice.map(function(c){ return c.l; }));
  var impulseRange = Math.max(0.01, swingHigh - baseLow);
  var retracePct = (swingHigh - pullbackLow) / impulseRange;
  var lostE20 = pullbackLow < ctx.e20;
  var lostVWAP = (ctx.vw != null && pullbackLow < ctx.vw);
  var regainedE20 = ctx.ltp > ctx.e20;
  var regainedVWAP = (ctx.vw == null || ctx.ltp > ctx.vw);
  if(retracePct <= 0.28 && !lostE20) return { grade:'SHALLOW', score:1.0, canContinue:true, retracePct:+retracePct.toFixed(2) };
  if(retracePct <= 0.45 && (!lostVWAP || (regainedE20 && regainedVWAP))) return { grade:'NORMAL', score:0.45, canContinue:true, retracePct:+retracePct.toFixed(2) };
  if(retracePct <= 0.62 && regainedE20 && regainedVWAP) return { grade:'DEEP', score:-0.35, canContinue:'REDUCED_ONLY', retracePct:+retracePct.toFixed(2) };
  return { grade:'BROKEN', score:-1.2, canContinue:false, retracePct:+retracePct.toFixed(2) };
}
function assessPullbackPut(ctx){
  var sw = getRecentSwingStats(ctx.candles);
  if(!sw || ctx.e20 == null) return { grade:'UNKNOWN', score:0, canContinue:true, retracePct:null };
  var recent = sw.arr;
  var swingLow = sw.low;
  var baseSlice = recent.slice(0, Math.max(1, sw.lowIdx + 1));
  var pbSlice = recent.slice(Math.max(0, sw.lowIdx));
  var baseHigh = Math.max.apply(null, baseSlice.map(function(c){ return c.h; }));
  var bounceHigh = Math.max.apply(null, pbSlice.map(function(c){ return c.h; }));
  var impulseRange = Math.max(0.01, baseHigh - swingLow);
  var retracePct = (bounceHigh - swingLow) / impulseRange;
  var lostE20 = bounceHigh > ctx.e20;
  var lostVWAP = (ctx.vw != null && bounceHigh > ctx.vw);
  var regainedE20 = ctx.ltp < ctx.e20;
  var regainedVWAP = (ctx.vw == null || ctx.ltp < ctx.vw);
  if(retracePct <= 0.28 && !lostE20) return { grade:'SHALLOW', score:1.0, canContinue:true, retracePct:+retracePct.toFixed(2) };
  if(retracePct <= 0.45 && (!lostVWAP || (regainedE20 && regainedVWAP))) return { grade:'NORMAL', score:0.45, canContinue:true, retracePct:+retracePct.toFixed(2) };
  if(retracePct <= 0.62 && regainedE20 && regainedVWAP) return { grade:'DEEP', score:-0.35, canContinue:'REDUCED_ONLY', retracePct:+retracePct.toFixed(2) };
  return { grade:'BROKEN', score:-1.2, canContinue:false, retracePct:+retracePct.toFixed(2) };
}
function getEmaGapState(e9, e20, e9prev, e20prev){
  if([e9,e20,e9prev,e20prev].some(function(v){ return v == null; })) return { gapNow:null, gapPrev:null, gapRatio:1, collapse:false, expanding:false };
  var gapNow = Math.abs(e9 - e20), gapPrev = Math.abs(e9prev - e20prev);
  var gapRatio = gapPrev > 0 ? gapNow / gapPrev : 1;
  return { gapNow:gapNow, gapPrev:gapPrev, gapRatio:+gapRatio.toFixed(2), collapse:gapRatio < 0.72, expanding:gapRatio > 1.08 };
}
function assessTrendPushEfficiency(candles, side){
  var arr = (candles || []).slice(-8);
  if(arr.length < 6) return { exhausted:false, weakPushes:0, failedPushes:0, score:0 };
  var pushes = [];
  for(var i=1;i<arr.length;i++){
    var move = arr[i].c - arr[i-1].c;
    if(side === 'PUT') move = -move;
    pushes.push(move);
  }
  var positivePushes = pushes.filter(function(v){ return v > 0; });
  var med = median(positivePushes.length ? positivePushes : [0]);
  var weakPushes = positivePushes.filter(function(v){ return v < med * 0.7; }).length;
  var failedPushes = pushes.filter(function(v){ return v <= 0; }).length;
  var exhausted = weakPushes >= 2 || failedPushes >= 3;
  return { exhausted:exhausted, weakPushes:weakPushes, failedPushes:failedPushes, score:exhausted ? -0.75 : 0.15 };
}
function detectLiteDivergence(ctx, side){
  var arr = (ctx.candles || []).slice(-10);
  if(arr.length < 6 || ctx.r9 == null || ctx.r9prev == null) return false;
  if(side === 'CALL'){
    var p1 = arr[arr.length-4], p2 = arr[arr.length-1];
    if(!p1 || !p2) return false;
    return (p2.h > p1.h * 1.0005) && (ctx.r9 < (ctx.r9prev - 1.5));
  }
  var q1 = arr[arr.length-4], q2 = arr[arr.length-1];
  if(!q1 || !q2) return false;
  return (q2.l < q1.l * 0.9995) && (ctx.r9 > (ctx.r9prev + 1.5));
}
function countFailedPushesNearExtreme(candles, side){
  var arr = (candles || []).slice(-8);
  if(arr.length < 5) return 0;
  var failed = 0;
  for(var i=2;i<arr.length;i++){
    var a = arr[i-2], b = arr[i-1], c = arr[i];
    if(side === 'CALL'){
      if(b.h >= a.h && c.c <= b.c) failed++;
    }else{
      if(b.l <= a.l && c.c >= b.c) failed++;
    }
  }
  return failed;
}
function assessTrendExhaustion(ctx, side){
  var emaGap = getEmaGapState(ctx.e9, ctx.e20, ctx.e9prev, ctx.e20prev);
  var pushEff = assessTrendPushEfficiency(ctx.candles, side);
  var liteDiv = detectLiteDivergence(ctx, side);
  var failedPushes = countFailedPushesNearExtreme(ctx.candles, side);
  var score = 0, reasons = [];
  if(emaGap.collapse){ score -= 0.45; reasons.push('EMA_GAP_COLLAPSE'); }
  if(pushEff.exhausted){ score -= 0.60; reasons.push('PUSH_DECAY'); }
  if(liteDiv){ score -= 0.45; reasons.push('RSI_DIVERGENCE_LITE'); }
  if(failedPushes >= 2){ score -= 0.40; reasons.push('FAILED_PUSHES'); }
  return { exhausted:score <= -1.0, score:+score.toFixed(2), reasons:reasons, emaGap:emaGap, pushEff:pushEff, failedPushes:failedPushes, liteDiv:liteDiv };
}
function countVwapFlipFlops(candles, vw){
  if(vw == null) return 0;
  var arr = (candles || []).slice(-6);
  if(arr.length < 3) return 0;
  var flips = 0, prevSide = null;
  for(var i=0;i<arr.length;i++){
    var side = arr[i].c >= vw ? 'ABOVE' : 'BELOW';
    if(prevSide && side !== prevSide) flips++;
    prevSide = side;
  }
  return flips;
}
function countNeutralRsiHits(candles){
  var arr = (candles || []).slice(-6);
  if(arr.length < 2) return 0;
  var hits = 0;
  for(var i=0;i<arr.length;i++){
    var sub = arr.slice(0, i+1).map(function(c){ return c.c; });
    var r = sub.length >= 10 ? rsi(sub, 9) : null;
    if(r != null && r >= 45 && r <= 55) hits++;
  }
  return hits;
}
function countAlternatingBodies(candles){
  var arr = (candles || []).slice(-6);
  var alt = 0;
  for(var i=1;i<arr.length;i++){
    var prevUp = arr[i-1].c >= arr[i-1].o;
    var curUp = arr[i].c >= arr[i].o;
    if(prevUp !== curUp) alt++;
  }
  return alt;
}
function assessMicroChop(ctx){
  var reasons = [], score = 0;
  var gapAbs = (ctx.e9 != null && ctx.e20 != null) ? Math.abs(ctx.e9 - ctx.e20) : null;
  var minGap = ctx.ltp ? Math.max(ctx.ltp * 0.00022, 3.5) : 4;
  var e9SlopeWeak = (ctx.e9 != null && ctx.e9prev != null) ? Math.abs(ctx.e9 - ctx.e9prev) < Math.max(ctx.ltp * 0.00008, 1.0) : false;
  var e20SlopeWeak = (ctx.e20 != null && ctx.e20prev != null) ? Math.abs(ctx.e20 - ctx.e20prev) < Math.max(ctx.ltp * 0.00005, 0.8) : false;
  var vwapFlips = countVwapFlipFlops(ctx.candles, ctx.vw);
  var neutralHits = countNeutralRsiHits(ctx.candles);
  var altBodies = countAlternatingBodies(ctx.candles);
  if(gapAbs != null && gapAbs <= minGap){ score += 1; reasons.push('EMA_COMPRESSED'); }
  if(e9SlopeWeak && e20SlopeWeak){ score += 1; reasons.push('EMA_SLOPE_WEAK'); }
  if(vwapFlips >= 2){ score += 1; reasons.push('VWAP_FLIPFLOP'); }
  if(neutralHits >= 3){ score += 1; reasons.push('RSI_NEUTRAL_OSC'); }
  if(altBodies >= 3){ score += 1; reasons.push('ALT_CANDLE_FLOW'); }
  if(ctx.bbWidth != null && ctx.bbWidth < 0.55 && !ctx.squeezeBreakout){ score += 1; reasons.push('LOW_VOL_NO_RELEASE'); }
  var state = 'FLOW';
  if(score >= 4) state = 'HARD_CHOP'; else if(score >= 2) state = 'SOFT_CHOP';
  return { state:state, score:score, reasons:reasons, gapAbs:gapAbs, minGap:minGap, vwapFlips:vwapFlips, neutralHits:neutralHits, altBodies:altBodies };
}
function assessContinuationTiming(ctx, side){
  var cur = ctx.curCdl, prev = ctx.prevCdl;
  if(!cur || !prev) return { stabilized:false, reclaimed:false, confirmCandle:false, lowHeld:false, highHeld:false, rejectionSeen:false, upperWickTrap:false, lowerWickTrap:false };
  var rsiSlope = getRsiSlope(ctx.r9, ctx.r9prev);
  var curBody = candleBodyPct(cur);
  var lowHeld = cur.l >= prev.l;
  var highHeld = cur.h <= prev.h;
  var bullReject = lowerWickPct(cur) >= 0.28 || (cur.c > cur.o && curBody >= 0.28);
  var bearReject = upperWickPct(cur) >= 0.28 || (cur.c < cur.o && curBody >= 0.28);
  if(side === 'CALL'){
    return { stabilized:rsiSlope >= 0 && lowHeld, reclaimed:cur.c > prev.h || (ctx.e9 != null && cur.c > ctx.e9), confirmCandle:cur.c > cur.o && curBody >= 0.30 && upperWickPct(cur) < 0.35, lowHeld:lowHeld, highHeld:false, rejectionSeen:bullReject, upperWickTrap:upperWickPct(cur) >= 0.45, lowerWickTrap:false };
  }
  return { stabilized:rsiSlope <= 0 && highHeld, reclaimed:cur.c < prev.l || (ctx.e9 != null && cur.c < ctx.e9), confirmCandle:cur.c < cur.o && curBody >= 0.30 && lowerWickPct(cur) < 0.35, lowHeld:false, highHeld:highHeld, rejectionSeen:bearReject, lowerWickTrap:lowerWickPct(cur) >= 0.45, upperWickTrap:false };
}
function candleCloseLocation(c){
  if(!c || c.h == null || c.l == null || c.h === c.l || c.c == null) return 0.5;
  return +((c.c - c.l) / Math.max(0.0001, c.h - c.l)).toFixed(2);
}
function countClosesBeyondLevel(candles, level, dir){
  if(level == null) return 0;
  var arr = candles || [];
  var n = 0;
  for(var i=0;i<arr.length;i++){
    if(dir === 'ABOVE' && arr[i].c > level) n++;
    if(dir === 'BELOW' && arr[i].c < level) n++;
  }
  return n;
}
function assessImmediateFollowThrough(candles, side){
  var arr = (candles || []).slice(-3);
  if(arr.length < 2) return 'POOR';
  var a = arr[arr.length-2], b = arr[arr.length-1];
  if(side === 'CALL'){
    if(b.c > a.h && b.c > b.o) return 'STRONG';
    if(b.c >= a.c) return 'OK';
    return 'POOR';
  }
  if(b.c < a.l && b.c < b.o) return 'STRONG';
  if(b.c <= a.c) return 'OK';
  return 'POOR';
}
function countDirectionalPushLegs(candles, side){
  var arr = (candles || []).slice(-12);
  if(arr.length < 3) return 0;
  var pushes = 0;
  for(var i=1;i<arr.length;i++){
    var prev = arr[i-1], cur = arr[i];
    if(side === 'CALL'){
      if(cur.h > prev.h && cur.l >= prev.l * 0.999) pushes++;
    }else{
      if(cur.l < prev.l && cur.h <= prev.h * 1.001) pushes++;
    }
  }
  return Math.min(5, pushes);
}
function assessDirectionalEfficiency(candles, side){
  var arr = (candles || []).slice(-8);
  if(arr.length < 3) return 0.5;
  var total = 0;
  for(var i=1;i<arr.length;i++) total += Math.abs(arr[i].c - arr[i-1].c);
  var net = side === 'CALL' ? (arr[arr.length-1].c - arr[0].c) : (arr[0].c - arr[arr.length-1].c);
  return +Math.max(0, Math.min(1.2, total > 0 ? net / total : 0)).toFixed(2);
}
function getTrendStretchPct(ctx, side){
  var arr = (ctx.candles || []).slice(-12).map(function(c){ return c.c; });
  var at = arr.length >= 6 ? atr(arr, Math.min(5, arr.length-1)) : null;
  if(!at || ctx.e20 == null || ctx.ltp == null) return 0;
  return +(Math.abs(ctx.ltp - ctx.e20) / Math.max(0.0001, at)).toFixed(2);
}
function assessPullbackHealth(ctx, side, pb){
  var arr = (ctx.candles || []).slice(-6);
  if(!pb || !pb.canContinue) return 'STRUCTURAL_DAMAGE';
  var alt = countAlternatingBodies(arr);
  var vwapFlips = countVwapFlipFlops(arr, ctx.vw);
  if(pb.grade === 'BROKEN') return 'STRUCTURAL_DAMAGE';
  if(pb.grade === 'DEEP' && (alt >= 3 || vwapFlips >= 2)) return 'STRUCTURAL_DAMAGE';
  if(pb.grade === 'DEEP' || alt >= 3 || vwapFlips >= 2) return 'MESSY';
  return 'ORDERLY';
}
function isContinuationCorridorDirty(ctx, side){
  var arr = (ctx.candles || []).slice(-5);
  if(arr.length < 3 || ctx.e9 == null || ctx.e20 == null) return false;
  var lo = Math.min(ctx.e9, ctx.e20), hi = Math.max(ctx.e9, ctx.e20), inside = 0;
  for(var i=0;i<arr.length;i++){
    if(arr[i].c >= lo && arr[i].c <= hi) inside++;
  }
  return inside >= 3 || countAlternatingBodies(arr) >= 3;
}
function assessContinuationMaturity(ctx, side){
  var arr = (ctx.candles || []).slice(-14);
  if(arr.length < 8) return { phase:'UNKNOWN', score:0, pushCount:0, efficiency:0.5, failedPushes:0, stretchPct:0, emaGap:getEmaGapState(ctx.e9, ctx.e20, ctx.e9prev, ctx.e20prev), notes:['INSUFFICIENT_BARS'] };
  var pushCount = countDirectionalPushLegs(arr, side);
  var eff = assessDirectionalEfficiency(arr, side);
  var emaGap = getEmaGapState(ctx.e9, ctx.e20, ctx.e9prev, ctx.e20prev);
  var failedPushes = countFailedPushesNearExtreme(arr, side);
  var pullbackCount = countDirectionalPushLegs(arr, side === 'CALL' ? 'PUT' : 'CALL');
  var stretchPct = getTrendStretchPct(ctx, side);
  var score = 0, notes = [];
  if(pushCount >= 1) score += 0.40;
  if(pushCount >= 2) score += 0.35;
  if(pushCount >= 3) score += 0.20;
  if(pushCount >= 4) score -= 0.20;
  if(eff >= 0.62){ score += 0.45; notes.push('STRUCT_EFFICIENT'); }
  else if(eff >= 0.48){ score += 0.15; notes.push('STRUCT_OK'); }
  else { score -= 0.40; notes.push('STRUCT_DECAY'); }
  if(emaGap.expanding){ score += 0.30; notes.push('EMA_EXPANDING'); }
  if(emaGap.collapse){ score -= 0.45; notes.push('EMA_COLLAPSING'); }
  if(failedPushes >= 2){ score -= 0.45; notes.push('FAILED_PUSH_CLUSTER'); }
  if(failedPushes >= 3) score -= 0.35;
  if(pullbackCount >= 3){ score -= 0.25; notes.push('TOO_MANY_COUNTER_SWINGS'); }
  if(stretchPct >= 1.8){ score -= 0.45; notes.push('OVERSTRETCHED'); }
  else if(stretchPct >= 1.2){ score -= 0.20; notes.push('STRETCHED'); }
  var phase = 'MID';
  if(score >= 0.95 && pushCount <= 2) phase = 'EARLY';
  else if(score >= 0.35) phase = 'MID';
  else if(score >= -0.45) phase = 'LATE';
  else phase = 'EXHAUSTION';
  return { phase:phase, score:+score.toFixed(2), pushCount:pushCount, efficiency:eff, failedPushes:failedPushes, stretchPct:stretchPct, emaGap:emaGap, notes:notes };
}
function assessReclaimStrength(ctx, side){
  var cur = ctx.curCdl, prev = ctx.prevCdl;
  var arr = (ctx.candles || []).slice(-6);
  if(!cur || !prev || arr.length < 4) return { label:'UNKNOWN', score:0, accepted:false, vwapAccepted:false, followThrough:'POOR', notes:['INSUFFICIENT_RECLAIM_CONTEXT'] };
  var score = 0, notes = [];
  var bodyPct = candleBodyPct(cur);
  var closePos = candleCloseLocation(cur);
  var brokeMicro = side === 'CALL' ? (cur.c > prev.h) : (cur.c < prev.l);
  var heldEMA9 = side === 'CALL' ? (ctx.ltp >= ctx.e9) : (ctx.ltp <= ctx.e9);
  var heldEMA20 = side === 'CALL' ? (ctx.ltp >= ctx.e20) : (ctx.ltp <= ctx.e20);
  var vwapAccepted = side === 'CALL' ? countClosesBeyondLevel(arr.slice(-3), ctx.vw, 'ABOVE') >= 2 : countClosesBeyondLevel(arr.slice(-3), ctx.vw, 'BELOW') >= 2;
  var wickTrap = side === 'CALL' ? upperWickPct(cur) >= 0.38 : lowerWickPct(cur) >= 0.38;
  var rejectionGood = side === 'CALL' ? lowerWickPct(cur) >= 0.24 : upperWickPct(cur) >= 0.24;
  var followThrough = assessImmediateFollowThrough(arr, side);
  if(bodyPct >= 0.36){ score += 0.45; notes.push('BODY_OK'); }
  else if(bodyPct >= 0.28){ score += 0.20; notes.push('BODY_MED'); }
  else { score -= 0.30; notes.push('BODY_WEAK'); }
  if(closePos >= 0.68 && side === 'CALL'){ score += 0.25; notes.push('STRONG_CLOSE'); }
  if(closePos <= 0.32 && side === 'PUT'){ score += 0.25; notes.push('STRONG_CLOSE'); }
  if(brokeMicro){ score += 0.35; notes.push('MICRO_BREAK'); } else { score -= 0.20; notes.push('NO_MICRO_BREAK'); }
  if(heldEMA9) score += 0.15;
  if(heldEMA20) score += 0.20;
  if(vwapAccepted){ score += 0.35; notes.push('VWAP_ACCEPT'); } else { score -= 0.20; notes.push('VWAP_NOT_ACCEPTED'); }
  if(rejectionGood) score += 0.15;
  if(wickTrap){ score -= 0.35; notes.push('WICK_TRAP'); }
  if(followThrough === 'STRONG'){ score += 0.40; notes.push('FOLLOW_THROUGH_STRONG'); }
  else if(followThrough === 'OK'){ score += 0.10; notes.push('FOLLOW_THROUGH_OK'); }
  else { score -= 0.35; notes.push('FOLLOW_THROUGH_POOR'); }
  var label = 'WEAK';
  if(score >= 1.15) label = 'STRONG';
  else if(score >= 0.35) label = 'ACCEPTABLE';
  return { label:label, score:+score.toFixed(2), accepted:label !== 'WEAK', vwapAccepted:!!vwapAccepted, followThrough:followThrough, notes:notes };
}
function getBbWidthSlope(candles){
  var arr = candles || [];
  if(arr.length < 6) return 'FLAT';
  var a = arr.slice(0, Math.floor(arr.length/2)).map(function(c){ return c.c; });
  var b = arr.slice(Math.floor(arr.length/2)).map(function(c){ return c.c; });
  function bbw(pr){
    if(pr.length < 4) return null;
    var sum = 0;
    for(var i=0;i<pr.length;i++) sum += pr[i];
    var mean = sum / pr.length;
    var varSum = 0;
    for(var j=0;j<pr.length;j++) varSum += Math.pow(pr[j] - mean, 2);
    var sd = Math.sqrt(varSum / pr.length);
    return +(200 * sd / Math.max(0.0001, mean)).toFixed(2);
  }
  var x = bbw(a), y = bbw(b);
  if(x == null || y == null) return 'FLAT';
  if(y > x * 1.12) return 'EXPANDING';
  if(y < x * 0.90) return 'CONTRACTING';
  return 'FLAT';
}
function assessRecentRangeExpansion(candles){
  var arr = (candles || []).slice(-6);
  if(arr.length < 6) return 'FLAT';
  function avgRange(part){
    var s = 0;
    for(var i=0;i<part.length;i++) s += Math.abs(part[i].h - part[i].l);
    return s / Math.max(1, part.length);
  }
  var a = avgRange(arr.slice(0,3)), b = avgRange(arr.slice(3));
  if(b > a * 1.15) return 'EXPANDING';
  if(b < a * 0.90) return 'SHRINKING';
  return 'FLAT';
}
function countFailedBreakouts(candles, side){
  return countFailedPushesNearExtreme(candles, side);
}
function assessPremiumFriction(ctx, side){
  var decayRisk = ctx.bbWidth != null && ctx.bbWidth < 0.58;
  return { softPenalty:false, hardPenalty:false, decayRisk:decayRisk };
}
function assessExpansionReadiness(ctx, side){
  var arr = (ctx.candles || []).slice(-10);
  if(arr.length < 6) return { state:'UNKNOWN', score:0, breakoutFails:0, premiumCtx:{ softPenalty:false, hardPenalty:false, decayRisk:false }, notes:['INSUFFICIENT_EXPANSION_CONTEXT'] };
  var score = 0, notes = [];
  var bbwNow = ctx.bbWidth != null ? ctx.bbWidth : null;
  var bbwSlope = getBbWidthSlope(arr);
  var rangeExp = assessRecentRangeExpansion(arr);
  var breakoutFails = countFailedBreakouts(arr, side);
  var travelEff = assessDirectionalEfficiency(arr.slice(-6), side);
  var premiumCtx = assessPremiumFriction(ctx, side);
  if(bbwNow != null){
    if(bbwNow >= 0.75){ score += 0.25; notes.push('BBW_OPEN'); }
    else if(bbwNow < 0.48){ score -= 0.35; notes.push('BBW_TIGHT'); }
  }
  if(bbwSlope === 'EXPANDING'){ score += 0.35; notes.push('BBW_EXPANDING'); }
  else if(bbwSlope === 'CONTRACTING'){ score -= 0.35; notes.push('BBW_CONTRACTING'); }
  if(rangeExp === 'EXPANDING'){ score += 0.35; notes.push('RANGE_EXPANDING'); }
  else if(rangeExp === 'FLAT'){ score -= 0.10; notes.push('RANGE_FLAT'); }
  else { score -= 0.35; notes.push('RANGE_SHRINKING'); }
  if(breakoutFails >= 2){ score -= 0.35; notes.push('FAILED_BREAKOUT_CLUSTER'); }
  if(breakoutFails >= 3) score -= 0.25;
  if(travelEff >= 0.58){ score += 0.20; notes.push('TRAVEL_EFFICIENT'); }
  else if(travelEff < 0.42){ score -= 0.25; notes.push('TRAVEL_INEFFICIENT'); }
  if(premiumCtx.softPenalty){ score -= 0.20; notes.push('PREMIUM_SOFT'); }
  if(premiumCtx.hardPenalty){ score -= 0.45; notes.push('PREMIUM_HARD'); }
  var state = 'READY';
  if(score < -0.55) state = 'NOT_READY';
  else if(score < 0.20) state = 'MARGINAL';
  return { state:state, score:+score.toFixed(2), breakoutFails:breakoutFails, premiumCtx:premiumCtx, notes:notes };
}
function detectContinuationTransition(ctx, side, maturity, reclaim, expansion, exhaustion, chop){
  var score = 0;
  if(maturity.phase === 'LATE') score += 1;
  if(maturity.phase === 'EXHAUSTION') score += 2;
  if(reclaim.label === 'WEAK') score += 2;
  else if(reclaim.label === 'ACCEPTABLE') score += 0.5;
  if(expansion.state === 'MARGINAL') score += 1;
  if(expansion.state === 'NOT_READY') score += 2;
  if(exhaustion.exhausted) score += 2;
  else if(exhaustion.score <= -0.45) score += 1;
  if(chop.state === 'SOFT_CHOP') score += 1;
  if(chop.state === 'HARD_CHOP') score += 2;
  var state = 'CONTINUATION';
  if(score >= 6) state = 'TRANSITION_RISK_HIGH';
  else if(score >= 3) state = 'TRANSITION_RISK_MED';
  return { state:state, score:score, notes:[] };
}
function buildRsiExecutionContext(ctx){
  var pullbackCall = assessPullbackCall(ctx);
  var pullbackPut = assessPullbackPut(ctx);
  var chop = assessMicroChop(ctx);
  var exhaustionCall = assessTrendExhaustion(ctx, 'CALL');
  var exhaustionPut = assessTrendExhaustion(ctx, 'PUT');
  var timingCall = assessContinuationTiming(ctx, 'CALL');
  var timingPut = assessContinuationTiming(ctx, 'PUT');
  var maturityCall = assessContinuationMaturity(ctx, 'CALL');
  var maturityPut = assessContinuationMaturity(ctx, 'PUT');
  var reclaimCall = assessReclaimStrength(ctx, 'CALL');
  var reclaimPut = assessReclaimStrength(ctx, 'PUT');
  var expansionCall = assessExpansionReadiness(ctx, 'CALL');
  var expansionPut = assessExpansionReadiness(ctx, 'PUT');
  var transitionCall = detectContinuationTransition(ctx, 'CALL', maturityCall, reclaimCall, expansionCall, exhaustionCall, chop);
  var transitionPut = detectContinuationTransition(ctx, 'PUT', maturityPut, reclaimPut, expansionPut, exhaustionPut, chop);
  pullbackCall.health = assessPullbackHealth(ctx, 'CALL', pullbackCall);
  pullbackPut.health = assessPullbackHealth(ctx, 'PUT', pullbackPut);
  chop.corridorDirty = isContinuationCorridorDirty(ctx, 'CALL') || isContinuationCorridorDirty(ctx, 'PUT');
  return {
    pullbackCall: pullbackCall,
    pullbackPut: pullbackPut,
    chop: chop,
    exhaustionCall: exhaustionCall,
    exhaustionPut: exhaustionPut,
    timingCall: timingCall,
    timingPut: timingPut,
    maturityCall: maturityCall,
    maturityPut: maturityPut,
    reclaimCall: reclaimCall,
    reclaimPut: reclaimPut,
    expansionCall: expansionCall,
    expansionPut: expansionPut,
    transitionCall: transitionCall,
    transitionPut: transitionPut
  };
}

function detectRsiEngineV2(ctx){
  var regimeBias = getRsiRegimeBias(ctx);
  var rsiSlope = getRsiSlope(ctx.r9, ctx.r9prev);
  var bullBreak = hasBullStructureBreak(ctx.curCdl, ctx.prevCdl, ctx.e20, ctx.vw);
  var bearBreak = hasBearStructureBreak(ctx.curCdl, ctx.prevCdl, ctx.e20, ctx.vw);
  var aboveVWAP = ctx.vw != null ? ctx.ltp > ctx.vw : false;
  var belowVWAP = ctx.vw != null ? ctx.ltp < ctx.vw : false;
  var emaBull = ctx.e9 != null && ctx.e20 != null && ctx.e9 > ctx.e20;
  var emaBear = ctx.e9 != null && ctx.e20 != null && ctx.e9 < ctx.e20;
  var priceAbove20 = ctx.e20 != null && ctx.ltp > ctx.e20;
  var priceBelow20 = ctx.e20 != null && ctx.ltp < ctx.e20;
  var x = buildRsiExecutionContext(ctx);

  if(regimeBias === 'BULLISH' && emaBull){
    var pbC = x.pullbackCall, exC = x.exhaustionCall, chC = x.chop, tmC = x.timingCall, mtC = x.maturityCall, rcC = x.reclaimCall, erC = x.expansionCall, trC = x.transitionCall;
    var supportHeld = priceAbove20 && (ctx.vw == null || aboveVWAP);
    var inRsiWindow = ctx.r9 >= 40 && ctx.r9 <= 50;
    var allowCall = inRsiWindow && pbC.canContinue && chC.state !== 'HARD_CHOP' && tmC.stabilized && tmC.rejectionSeen && tmC.reclaimed && tmC.confirmCandle && supportHeld && !bearBreak && rcC.accepted && erC.state !== 'NOT_READY' && trC.state !== 'TRANSITION_RISK_HIGH' && !(mtC.phase === 'EXHAUSTION') && !(mtC.phase === 'LATE' && rcC.label !== 'STRONG') && !(exC.exhausted && mtC.phase !== 'EARLY');
    if(allowCall){
      return { family:'RSI_PULLBACK_CALL', side:'CALL', regimeBias:regimeBias, reason:'RSI v3 ctx — bullish continuation reclaim accepted', ctxMeta:{ pullback:pbC, chop:chC, exhaustion:exC, timing:tmC, maturity:mtC, reclaim:rcC, expansion:erC, transition:trC } };
    }
  }

  if(regimeBias === 'BEARISH' && emaBear){
    var pbP = x.pullbackPut, exP = x.exhaustionPut, chP = x.chop, tmP = x.timingPut, mtP = x.maturityPut, rcP = x.reclaimPut, erP = x.expansionPut, trP = x.transitionPut;
    var resistanceHeld = priceBelow20 && (ctx.vw == null || belowVWAP);
    var inRsiBounceWindow = ctx.r9 >= 50 && ctx.r9 <= 60;
    var allowPut = inRsiBounceWindow && pbP.canContinue && chP.state !== 'HARD_CHOP' && tmP.stabilized && tmP.rejectionSeen && tmP.reclaimed && tmP.confirmCandle && resistanceHeld && !bullBreak && rcP.accepted && erP.state !== 'NOT_READY' && trP.state !== 'TRANSITION_RISK_HIGH' && !(mtP.phase === 'EXHAUSTION') && !(mtP.phase === 'LATE' && rcP.label !== 'STRONG') && !(exP.exhausted && mtP.phase !== 'EARLY');
    if(allowPut){
      return { family:'RSI_BOUNCE_PUT', side:'PUT', regimeBias:regimeBias, reason:'RSI v3 ctx — bearish continuation reclaim accepted', ctxMeta:{ pullback:pbP, chop:chP, exhaustion:exP, timing:tmP, maturity:mtP, reclaim:rcP, expansion:erP, transition:trP } };
    }
  }

  if(regimeBias !== 'BULLISH' && belowVWAP && priceBelow20 && bearBreak && ctx.r9 <= 45 && rsiSlope < 0 && x.chop.state !== 'HARD_CHOP'){
    return { family:'RSI_REVERSAL_PUT', side:'PUT', regimeBias:regimeBias, reason:'RSI v2 ctx — bearish reversal confirmed', ctxMeta:{ chop:x.chop, exhaustion:x.exhaustionPut, timing:x.timingPut } };
  }
  if(regimeBias !== 'BEARISH' && aboveVWAP && priceAbove20 && bullBreak && ctx.r9 >= 55 && rsiSlope > 0 && x.chop.state !== 'HARD_CHOP'){
    return { family:'RSI_REVERSAL_CALL', side:'CALL', regimeBias:regimeBias, reason:'RSI v2 ctx — bullish reversal confirmed', ctxMeta:{ chop:x.chop, exhaustion:x.exhaustionCall, timing:x.timingCall } };
  }
  return null;
}


function computeFnoSig(){
  // v75.6.2: bug fix — this early-return used to be `return 'HOLD'` (a bare
  // string), which broke every caller that did `x.reason` / `x.state` /
  // `x.sig` with "Cannot read properties of undefined". The condition is
  // hit briefly during warmup-phase transitions when S.candles momentarily
  // empties. Returning the same object shape as the other early returns
  // (lines ~3949, 3957, 4051) so all callers get consistent data.
  if(!S || !S.candles || !S.candles.length) {
    return {sig:'HOLD', conf:0, r9:null,
            reason:'NO CANDLES — engine warming up',
            rawSig:'HOLD', neutralZone:false, bias:'NEUTRAL', state:'HOLD', vw:null, bb:null};
  }
  // Include forming candle (candleCur) — matches TradingView live RSI display
  // TV updates RSI continuously using the current forming candle's price
  // Using closed candles only causes 0-5 min signal lag and worse entry prices
  var allCandles  = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var liveCandles = allCandles.filter(function(c){ return !c.historical; });

  // Minimum candles required for RSI(9) calculation and live signal execution.
  // This must stay aligned with engTick() and the dashboard warmup display.
  if(allCandles.length < FNO_MIN_TRADE_CANDLES){
    var need = FNO_MIN_TRADE_CANDLES - allCandles.length;
    return{sig:'HOLD', conf:0, r9:null,
           reason:'WARMING UP — need '+need+' more candles. Have '+allCandles.length+'/'+FNO_MIN_TRADE_CANDLES,
           rawSig:'HOLD', neutralZone:false, bias:'NEUTRAL', state:'HOLD', vw:null, bb:null};
  }

  // If we have enough total candles but zero live candles today,
  // we are pre-market — indicators are warm but no signal yet
  if(liveCandles.length === 0){
    return{sig:'HOLD', conf:0, r9:null,
           reason:'HISTORY LOADED — Waiting for market open (9:15 AM)',
           rawSig:'HOLD', neutralZone:false, bias:'NEUTRAL', state:'HOLD', vw:null, bb:null};
  }

  // Use all candles (historical + live) for indicator computation
  // This gives accurate RSI/EMA/BB seeded by real yesterday's price action
  var useCandles = allCandles;
  var cPrices = useCandles.map(function(c){return c.c;});
  var cVols   = useCandles.map(function(c){return c.v;});
  var prevCdl = useCandles.length>=2 ? useCandles[useCandles.length-2] : null;
  var curCdl  = useCandles[useCandles.length-1];
  var HIGH_WR_MODE = isHighWinRateMode();
  var dayConf = S.dayConf || 0;
  var isTrendDay = S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY';
  S._lastPermissionAudit = null;

  // ── RSI(9) Wilder — raw RSI matches TradingView's main RSI line ─
  var r9     = rsi(cPrices, 9);
  // Cross detection: r9prev is chosen to maximise valid cross detection:
  //
  // For PUT cross (r9prev > 45 && r9 < 45):
  //   Use the highest RSI seen since last candle close (_rsiFormingHigh or _rsiAtCandleClose).
  //   This catches: forming candle touched 46+ then dropped to 44 = valid cross.
  //   Also catches: last candle closed at 47, current tick at 44 = valid cross.
  //
  // For CALL cross (r9prev < 55 && r9 > 55):
  //   Use the lowest RSI seen since last candle close.
  //   Check _rsiPrevCandleClose < 55 when _rsiAtCandleClose already > 55
  //   = cross happened on the last closed candle, still valid this candle.
  //
  // The unified approach: pick the r9prev value that best represents
  // "what RSI was before the potential cross" for each direction.

  var rsiRef = S._rsiAtCandleClose !== null ? S._rsiAtCandleClose : null;
  if(S._rsiFormingHigh !== null && S._rsiFormingHigh !== undefined){
    rsiRef = rsiRef !== null ? Math.max(rsiRef, S._rsiFormingHigh) : S._rsiFormingHigh;
  }
  var r9prev = rsiRef !== null
    ? rsiRef
    : (cPrices.length > 9 ? rsi(cPrices.slice(0,-1), 9) : null);

  // For CALL cross: if last closed candle already above 55 but the one before was below 55,
  // allow the cross — it happened on the last candle and is still valid this candle.
  // Achieved by using _rsiPrevCandleClose as r9prev when it enables a valid call cross.
  var r9prevForCall = r9prev;
  if(S._rsiPrevCandleClose !== null && S._rsiAtCandleClose !== null){
    if(S._rsiPrevCandleClose < 55 && S._rsiAtCandleClose > 55 && r9 > 55 && r9 <= 63){
      r9prevForCall = S._rsiPrevCandleClose; // use 2-candles-back value to enable cross
    }
  }
  // For PUT cross: same logic in reverse
  var r9prevForPut = r9prev;
  if(S._rsiPrevCandleClose !== null && S._rsiAtCandleClose !== null){
    if(S._rsiPrevCandleClose > 45 && S._rsiAtCandleClose < 45 && r9 < 45 && r9 >= 37){
      r9prevForPut = S._rsiPrevCandleClose; // use 2-candles-back value to enable cross
    }
  }

  // r9prev2 represents the RSI value from 2 candles back for momentum analysis
  var r9prev2 = S._rsiPrevCandleClose !== null ? S._rsiPrevCandleClose : r9prev;

  // ══════════════════════════════════════════════════════════════════
  // STEP 1: RSI SNAPSHOT - Single Source of Truth
  // ══════════════════════════════════════════════════════════════════
  // Store all RSI values needed across the system in one snapshot
  // This prevents drift between top panel, readiness, and signal logic
  S._rsiSnapshot = {
    r9Live: r9,                    // Current RSI (with forming candle)
    r9PrevBase: r9prev,            // Base previous RSI
    r9PrevForCall: r9prevForCall,  // For CALL cross detection
    r9PrevForPut: r9prevForPut,    // For PUT cross detection
    rsiAtCandleClose: S._rsiAtCandleClose !== null ? S._rsiAtCandleClose : null,
    rsiPrevCandleClose: S._rsiPrevCandleClose !== null ? S._rsiPrevCandleClose : null,
    rsiFormingHigh: S._rsiFormingHigh !== null ? S._rsiFormingHigh : null,
    candleCount: (S.candles && S.candles.length) ? S.candles.length : 0,
    ts: Date.now()
  };
  
  // ML-6 fix: RSI SNAP debug log gated behind DEBUG_CONT flag.
  // Previously fired every 30s unconditionally, flooding the activity log.
  if(DEBUG_CONT && S._rsiSnapshot && S.candles && S.candles.length > 10){
    if(!S._lastRsiDebugLog || Date.now() - S._lastRsiDebugLog > 30000){
      addLog('debug',
        '📊 RSI SNAP | live:'+S._rsiSnapshot.r9Live.toFixed(1)+
        ' | prevCall:'+S._rsiSnapshot.r9PrevForCall.toFixed(1)+
        ' | prevPut:'+S._rsiSnapshot.r9PrevForPut.toFixed(1)+
        ' | close:'+(S._rsiSnapshot.rsiAtCandleClose !== null ? S._rsiSnapshot.rsiAtCandleClose.toFixed(1) : '--')
      );
      S._lastRsiDebugLog = Date.now();
    }
  }

  if(r9===null||r9prev===null){
    return{sig:'HOLD', conf:0, r9:null, reason:'RSI NOT READY — need 10+ candles',
           rawSig:'HOLD', neutralZone:false, bias:'NEUTRAL', state:'HOLD', vw:null, bb:null};
  }

  // Track RSI peak (CALL) and trough (PUT) for dynamic retrace exit
  if(S.fnoPos && S.fnoPos.type==='CALL'){
    if(r9 > S.rsiPeak) S.rsiPeak = r9;
  } else if(S.fnoPos && S.fnoPos.type==='PUT'){
    // For PUT: track the LOWEST RSI reached (most bearish point = maximum drop)
    // Initialise to entryRsi on first tick after entry (rsiPeak starts at 0)
    if(S.rsiPeak === 0){
      S.rsiPeak = (S.fnoPos.entryRsi !== null && S.fnoPos.entryRsi !== undefined)
                  ? S.fnoPos.entryRsi : r9;
    }
    if(r9 < S.rsiPeak) S.rsiPeak = r9;
  } else if(!S.fnoPos){
    S.rsiPeak = 0;
  }

  // ── EMA9 and EMA20 on candle closes ──────────────────────────
  // Bug 3+4 fix: EMA for all signal logic must use CLOSED candles only (S.candles).
  // cPrices includes the forming candle (candleCur) whose .c changes every 3s tick —
  // this caused emaBull/emaBear to flip mid-candle and emaBullCross/emaBearCross to
  // fire on intrabar noise that reverses before the candle closes.
  //
  // closedPrices = S.candles closes only (no candleCur).
  // e9/e20/emaBull/emaBear/emaBullCross/emaBearCross → all closed-candle now.
  // e9Live/e20Live → live-tick EMA kept for display/UI only (not used in signal logic).
  //
  // Cross detection is now symmetric: both e9prev (closed-2) and e9 (closed-1)
  // are from the same closed-candle series — no more asymmetric live-vs-closed comparison.
  var closedPrices = S.candles.map(function(c){ return c.c; });
  var e9      = closedPrices.length >= 9  ? ema(closedPrices, 9)  : null;
  var e20     = closedPrices.length >= 20 ? ema(closedPrices, 20) : null;
  var e9prev  = closedPrices.length >= 10 ? ema(closedPrices.slice(0,-1), 9)  : null;
  var e20prev = closedPrices.length >= 21 ? ema(closedPrices.slice(0,-1), 20) : null;
  // Live-tick EMA — for display panels only, not used in any signal/exit decision
  var e9Live  = ema(cPrices, 9);
  var e20Live = ema(cPrices, 20);
  var emaBullCross = (e9prev!==null && e20prev!==null && e9!==null && e20!==null && e9prev<=e20prev && e9>e20);
  var emaBearCross = (e9prev!==null && e20prev!==null && e9!==null && e20!==null && e9prev>=e20prev && e9<e20);
  var emaBull = (e9!==null && e20!==null && e9 > e20);
  var emaBear = (e9!==null && e20!==null && e9 < e20);

  // VWAP includes the forming candle — it's a running cumulative calculation
  // RSI/EMA/BB use closed candles only (allCandles = S.candles.slice())
  var vwapCandles = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var vw = vwapIntraday(vwapCandles);

  // ── Bollinger Bands(20,2) on candle closes ───────────────────
  var bb = bollingerBands(closedPrices, 20, 2);

  // v69.1: keep the engine in warmup until the full structural stack exists.
  // Prevents score starvation where RSI is ready but EMA20 / BB20 are still unavailable.
  if(e20 === null || e20prev === null || bb === null){
    return{sig:'HOLD', conf:0, r9:r9, reason:'INDICATOR STACK WARMING — waiting for EMA20 / BB20',
           rawSig:'HOLD', neutralZone:false, bias:'NEUTRAL', state:'HOLD', vw:vw, bb:bb};
  }

  // ── BB Bandwidth — squeeze detection and breakout tracking ──────
  // Width = (upper - lower) / mid × 100 = % band width
  // < 0.4% = squeeze (low volatility coiling)
  // squeezeBreakout = bands were squeezed last tick but just expanded — the release
  var bbWidth        = (bb && bb.mid > 0) ? +((bb.upper - bb.lower) / bb.mid * 100).toFixed(3) : null;
  var bbSqueeze      = bbWidth !== null && bbWidth < 0.4;
  var wasInSqueeze   = S.squeezeActive;                    // squeeze state from previous tick
  var squeezeBreakout= wasInSqueeze && !bbSqueeze;         // TRUE only on the candle bands expand
  S.squeezeActive    = bbSqueeze;                          // update state for next tick

  // ── BBW expanding check ───────────────────────────────────
  // bbwExpanding = bands are widening vs the previous candle close snapshot.
  // Contracting bands at RSI entry = market compressing, not breaking out.
  // Used to block RSI P1/P2 entries when bands are actively tightening.
  // S._prevBBWidth is captured at every candle close (null until first close).
  var bbwExpanding = (bbWidth !== null && S._prevBBWidth !== null)
                     ? bbWidth > S._prevBBWidth
                     : true;  // default true when no history yet (don't block on warmup)

  // ── Volume average (20-period) and current candle volume ─────
  var vAvg    = volAvg(cVols, 20);
  var curVol  = curCdl ? curCdl.v : 0;
  var volRatio= vAvg>0 ? curVol/vAvg : 0;
  var volSpike= volRatio >= 1.5;  // 1.5x average = confirmed volume spike
  var recentVol3 = cVols.length >= 3 ? cVols.slice(-3) : cVols.slice();
  // volTrendUp: genuine rising volume sequence — each candle must be meaningfully
  // above the previous (>=10% increase per step), not just any 1-unit gain.
  // Prevents flat or noise-level volume from triggering the early-entry tier.
  // Used for BOTH CALL and PUT — rising volume confirms directional conviction
  // regardless of direction (buyers for CALL, sellers for PUT both drive volume up).
  var volTrendUp = recentVol3.length >= 3 &&
                   recentVol3[1] > recentVol3[0] * 1.10 &&
                   recentVol3[2] > recentVol3[1] * 1.10 &&
                   volRatio >= 1.1;  // current candle must also be above average
  // volBuild: medium tier requires 1.3x (up from 1.2x) to avoid near-average noise.
  // volTrendUp is the early tier but now requires a genuine step-up sequence.
  var volBuild   = volSpike || volRatio >= 1.3 || volTrendUp;
  var volBuildDn = volSpike || volRatio >= 1.3 || volTrendUp;

  // ── BB Breakout Detection ─────────────────────────────────────
  var bbLongBreak=false, bbShortBreak=false, bbSLprice=0, bbTargetPrice=0;
  // Structural-only variants (no vol requirement) — used by squeeze breakout path
  // which has its own OR-gate momentum check
  var bbLongBreakStruct=false, bbShortBreakStruct=false;
  var bbPrev = prevCdl ? bollingerBands(closedPrices.slice(0,-1), 20, 2) : null;

  if(bb && bbPrev && prevCdl && curCdl){
    // LONG breakout:
    //   - Previous candle closed INSIDE upper band
    //   - Current candle closes ABOVE upper band
    //   - Bullish body (close > open)
    //   - Volume spike 1.5x
    var prevInsideUpper = prevCdl.c <= bbPrev.upper;
    var curAboveUpper   = curCdl.c  >  bb.upper;
    var bullBody        = curCdl.c  >  curCdl.o;
    // Structural breakout (no vol gate) — for squeeze path momentum OR check
    if(prevInsideUpper && curAboveUpper && bullBody){
      bbLongBreakStruct = true;
      bbSLprice         = +Math.min(curCdl.l, bb.mid).toFixed(2);
      var bbRisk1       = curCdl.c - bbSLprice;
      bbTargetPrice     = +(curCdl.c + 2*bbRisk1).toFixed(2);
    }
    // Vol-confirmed breakout (normal BB path)
    if(bbLongBreakStruct && volSpike){
      bbLongBreak = true;
    }

    // SHORT breakout:
    //   - Previous candle closed INSIDE lower band
    //   - Current candle closes BELOW lower band
    //   - Bearish body (close < open)
    //   - Volume spike 1.5x
    var prevInsideLower = prevCdl.c >= bbPrev.lower;
    var curBelowLower   = curCdl.c  <  bb.lower;
    var bearBody        = curCdl.c  <  curCdl.o;
    if(prevInsideLower && curBelowLower && bearBody){
      bbShortBreakStruct = true;
      bbSLprice          = +Math.max(curCdl.h, bb.mid).toFixed(2);
      var bbRisk2        = bbSLprice - curCdl.c;
      bbTargetPrice      = +(curCdl.c - 2*bbRisk2).toFixed(2);
    }
    if(bbShortBreakStruct && volSpike){
      bbShortBreak = true;
    }
  }

  // ── BB_NRM confirmed-close breakout (separate from BB_SQ structural) ─────
  // BB_SQ uses bbLongBreakStruct (tick-level, 1-tick window — acceptable).
  // BB_NRM stays open for the full 5-min candle, so a wick above the band
  // (with no confirmed close) causes entries on price reversal = losing trades.
  // Fix: compute breakout on the LAST CLOSED candle only (S.candles, no candleCur).
  // bbLongBreak / bbShortBreak remain for the neutral-zone informational check.
  var bbNrmLongBreak  = false;
  var bbNrmShortBreak = false;
  var closedCdls      = S.candles; // confirmed closed candles only — no candleCur
  if(closedCdls.length >= 21){     // need 20 for BB + 1 previous
    var lastClosed    = closedCdls[closedCdls.length - 1]; // last confirmed close
    var prevClosed    = closedCdls[closedCdls.length - 2]; // one before that
    var closedPrices  = closedCdls.map(function(c){ return c.c; });
    var bbClosed      = bollingerBands(closedPrices, 20, 2);
    var bbClosedPrev  = bollingerBands(closedPrices.slice(0, -1), 20, 2);
    if(bbClosed && bbClosedPrev && lastClosed && prevClosed){
      // LONG: prev closed inside upper, last closed ABOVE upper, bull body, volume
      var nrmPrevInsideUpper = prevClosed.c <= bbClosedPrev.upper;
      var nrmCurAboveUpper   = lastClosed.c  >  bbClosed.upper;
      var nrmBullBody        = lastClosed.c  >  lastClosed.o;
      if(nrmPrevInsideUpper && nrmCurAboveUpper && nrmBullBody && volSpike){
        bbNrmLongBreak = true;
        // Recompute SL/target from confirmed close levels (overrides tick-level calc)
        bbSLprice     = +Math.min(lastClosed.l, bbClosed.mid).toFixed(2);
        var nrmRisk1  = lastClosed.c - bbSLprice;
        bbTargetPrice = +(lastClosed.c + 2 * nrmRisk1).toFixed(2);
      }
      // SHORT: prev closed inside lower, last closed BELOW lower, bear body, volume
      var nrmPrevInsideLower = prevClosed.c >= bbClosedPrev.lower;
      var nrmCurBelowLower   = lastClosed.c  <  bbClosed.lower;
      var nrmBearBody        = lastClosed.c  <  lastClosed.o;
      if(nrmPrevInsideLower && nrmCurBelowLower && nrmBearBody && volSpike){
        bbNrmShortBreak = true;
        bbSLprice       = +Math.max(lastClosed.h, bbClosed.mid).toFixed(2);
        var nrmRisk2    = bbSLprice - lastClosed.c;
        bbTargetPrice   = +(lastClosed.c - 2 * nrmRisk2).toFixed(2);
      }
    }
  }

  // ── ADX(14) — trend strength filter (SC3: Whipsaw guard) ────
  // ADX < 20 = market is ranging/choppy → RSI crossovers are noise
  // ADX uses candle H/L/C (true range) — already have allCandles array
  var adxVal      = adx(allCandles, 14); // v69.1: use full seeded + live history for stable ADX
  var adxWeak     = adxVal !== null && adxVal < 20; // below 20 = no trend

  // ── VWAP distance — late entry guard (SC4: overstretched filter) ─
  // Block entry if price is >0.8% away from VWAP in entry direction
  // Prevents entering when move is already extended and prone to mean reversion
  var vwapDist    = (vw && S.ltp) ? Math.abs(S.ltp - vw) / vw * 100 : 0;

  // ── Neutral zone — adaptive instead of hard-blocking every setup ──────
  var inNeutralZone = (r9 >= 45 && r9 <= 55);
  // neutralBullBias: tightened conditions — all must hold simultaneously.
  // Requires BOTH VWAP AND EMA alignment (AND gate, not OR) to prevent
  // one weak condition masking the other in a ranging market.
  // Requires confirmed volume spike (1.5x) not just any volume build,
  // because the neutral zone is where chop lives — weak volume cannot confirm direction.
  // ADX floor raised to 20 (standard non-trending threshold).
  // RSI must be rising by at least 1pt (not just 0.1pt noise).
  var neutralBullBias = inNeutralZone && !S.fnoPos &&
                        (vw && S.ltp > vw) &&      // VWAP: must be above (not OR)
                        emaBull &&                  // EMA: must be crossed (not slope only)
                        volSpike &&                 // volume must be confirmed 1.5x spike
                        (adxVal === null || adxVal >= 20) &&
                        (r9prev !== null && r9 > r9prev + 1.0); // RSI rising by ≥1pt
  var neutralBearBias = inNeutralZone && !S.fnoPos &&
                        (vw && S.ltp < vw) &&
                        emaBear &&
                        volSpike &&
                        (adxVal === null || adxVal >= 20) &&
                        (r9prev !== null && r9 < r9prev - 1.0);
  if(inNeutralZone && !neutralBullBias && !neutralBearBias && !S.fnoPos && !bbLongBreak && !bbShortBreak && !bbLongBreakStruct && !bbShortBreakStruct){
    S.fnoSigCount.CALL = 0; S.fnoSigCount.PUT = 0;
    return{sig:'HOLD', conf:0, r9:r9,
           reason:'NEUTRAL ZONE ('+r9.toFixed(2)+') — no directional edge yet. Watching for volume build / VWAP bias...',
           rawSig:'HOLD', neutralZone:true, bias:'NEUTRAL', state:'NEUTRAL', vw:vw, bb:bb,
           e9:e9, e20:e20, emaBull:emaBull, emaBear:emaBear,
           volRatio:volRatio,
           r9prev:r9prev, adxVal:adxVal};
  }

  var sig='HOLD', conf=0, reason='';
  var rawSig = 'HOLD';

  // ═══════════════════════════════════════════════════════════════
  // SHARED VARIABLES — used by both entry paths and CONT blocks
  // These must be defined at outer scope because the CONT blocks
  // sit outside the if(!S.fnoPos) wrapper.
  // ═══════════════════════════════════════════════════════════════
  var aboveVwap = vw ? S.ltp > vw : true;
  var belowVwap = vw ? S.ltp < vw : true;
  var curClose  = curCdl ? curCdl.c : 0;

  var lastClose     = prevCdl ? prevCdl.c : null;
  var candleRising  = lastClose ? curClose > lastClose : null;
  var candleFalling = lastClose ? curClose < lastClose : null;

  var trendRegimeCall = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
  var trendRegimePut  = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');

  // Side lock state — needed by CONT blocks outside if(!S.fnoPos)
  var _escalNowOuter = Date.now();
  var callSideLocked = S._sideLockCall > 0 && _escalNowOuter < S._sideLockCall;
  var putSideLocked  = S._sideLockPut  > 0 && _escalNowOuter < S._sideLockPut;

  // Spread and premium jump penalties — needed by CONT blocks
  var _eqCfgOuter    = getFnoCfg();
  var _bidAskCe      = (S.fnoCeBid > 0 && S.fnoCeAsk > 0);
  var _bidAskPe      = (S.fnoPeBid > 0 && S.fnoPeAsk > 0);
  var _ceSpreadOuter = _bidAskCe ? ((S.fnoCeAsk - S.fnoCeBid) / ((S.fnoCeBid + S.fnoCeAsk) / 2) * 100) : 0;
  var _peSpreadOuter = _bidAskPe ? ((S.fnoPeAsk - S.fnoPeBid) / ((S.fnoPeBid + S.fnoPeAsk) / 2) * 100) : 0;
  var scoreSpreadCall = (_bidAskCe && _ceSpreadOuter > _eqCfgOuter.maxSpreadPct) ? -2 : 0;
  var scoreSpreadPut  = (_bidAskPe && _peSpreadOuter > _eqCfgOuter.maxSpreadPct) ? -2 : 0;
  var _cePremJumpOuter = (S._ceLastSeenPremium > 0 && S.fnoCeLtp > 0)
    ? Math.abs(S.fnoCeLtp - S._ceLastSeenPremium) / S._ceLastSeenPremium * 100 : 0;
  var _pePremJumpOuter = (S._peLastSeenPremium > 0 && S.fnoPeLtp > 0)
    ? Math.abs(S.fnoPeLtp - S._peLastSeenPremium) / S._peLastSeenPremium * 100 : 0;
  var scorePremJumpCall = (_cePremJumpOuter > _eqCfgOuter.maxEntryPremiumJumpPct) ? -2 : 0;
  var scorePremJumpPut  = (_pePremJumpOuter > _eqCfgOuter.maxEntryPremiumJumpPct) ? -2 : 0;

  // Consecutive bull/bear candle count — used by CONT blocks for persistence checks
  var bullBarsRun = 0, bearBarsRun = 0;
  (function(){
    var _rc = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var _live = _rc.filter(function(c){ return !c.historical; });
    for(var _i = _live.length - 1; _i >= Math.max(0, _live.length - 5); _i--){
      var _c = _live[_i];
      if(_c && _c.c > _c.o) bullBarsRun++; else break;
    }
    for(var _j = _live.length - 1; _j >= Math.max(0, _live.length - 5); _j--){
      var _d = _live[_j];
      if(_d && _d.c < _d.o) bearBarsRun++; else break;
    }
  })();

  // ═══════════════════════════════════════════════════════════════
  var rsiV2 = detectRsiEngineV2({
    ltp: S.ltp,
    vw: vw,
    e9: e9,
    e20: e20,
    e9prev: e9prev,
    e20prev: e20prev,
    r9: r9,
    r9prev: r9prev,
    adxVal: adxVal,
    prevCdl: prevCdl,
    curCdl: curCdl,
    candles: useCandles,
    bb: bb,
    bbWidth: bbWidth,
    squeezeBreakout: squeezeBreakout
  });
  var regimeBiasNow = getRsiRegimeBias({
    ltp: S.ltp,
    vw: vw,
    e9: e9,
    e20: e20,
    e9prev: e9prev,
    e20prev: e20prev,
    adxVal: adxVal
  });

  // WATCH MODE — RSI_P1 reversal detection after TREND_CONT fast-fail
  // Activated at exit time (see exitFnoPosition). Each tick:
  //   Step 1: Track RSI trough — confirm market continued against the trade
  //   Step 2: Detect RSI_P1 cross back (45 for CALL recovery, 55 for PUT recovery)
  //           with price now on CORRECT VWAP side (no soft permission)
  //   Step 3: Fire RSI_P1 entry with 30s cooldown (not standard 60-240s)
  // Cancels after 10 min, if RSI never forms trough, or if consecutive losses >= 2.
  // ═══════════════════════════════════════════════════════════════
  if(S._watchMode && S._watchMode.active && !S.fnoPos && r9 !== null){
    var _wm = S._watchMode;
    var _wmExpired = Date.now() > _wm.expiresAt;
    var _wmTooManyLosses = (S.consecLosses || 0) >= 2;

    if(_wmExpired || _wmTooManyLosses){
      addLog('fno','👁 WATCH MODE cancelled — '+(_wmExpired ? 'expired (10min)' : '2+ consecutive losses'));
      S._watchMode = { active: false };
    } else {
      // Step 1: track RSI in opposing direction (trough for CALL, peak for PUT)
      if(_wm.direction === 'CALL'){
        // CALL failed — market dropped. Track RSI going lower.
        if(_wm.troughRsi === null || r9 < _wm.troughRsi){
          _wm.troughRsi = r9;
        }
        if(!_wm.troughHit && _wm.troughRsi !== null && _wm.troughRsi <= _wm.rsiThresh){
          _wm.troughHit = true;
          addLog('fno','👁 WATCH MODE trough confirmed — RSI reached '+_wm.troughRsi.toFixed(1)+
                 ' (≤'+_wm.rsiThresh+') | watching for RSI cross back above '+_wm.crossThresh+
                 ' with price above VWAP');
        }
      } else {
        // PUT failed — market rallied. Track RSI going higher.
        if(_wm.troughRsi === null || r9 > _wm.troughRsi){
          _wm.troughRsi = r9;
        }
        if(!_wm.troughHit && _wm.troughRsi !== null && _wm.troughRsi >= _wm.rsiThresh){
          _wm.troughHit = true;
          addLog('fno','👁 WATCH MODE peak confirmed — RSI reached '+_wm.troughRsi.toFixed(1)+
                 ' (≥'+_wm.rsiThresh+') | watching for RSI cross back below '+_wm.crossThresh+
                 ' with price below VWAP');
        }
      }

      // Step 2 & 3: once trough is confirmed, watch for RSI_P1 cross with hard VWAP
      if(_wm.troughHit){
        var _wmCrossOk = false;
        var _wmVwapOk  = false;
        var _wmEmaOk   = false;
        var _wmR9prev  = typeof r9prev === 'number' ? r9prev : null;

        if(_wm.direction === 'CALL'){
          // Recovery: RSI crossed from below 45 to above 45
          _wmCrossOk = (_wmR9prev !== null && _wmR9prev < _wm.crossThresh && r9 >= _wm.crossThresh);
          _wmVwapOk  = !!(aboveVwap);           // HARD VWAP — no soft
          _wmEmaOk   = !!(emaBull || !emaBear); // EMA turning bull or neutral
        } else {
          // Recovery: RSI crossed from above 55 to below 55
          _wmCrossOk = (_wmR9prev !== null && _wmR9prev > _wm.crossThresh && r9 <= _wm.crossThresh);
          _wmVwapOk  = !!(belowVwap);           // HARD VWAP — no soft
          _wmEmaOk   = !!(emaBear || !emaBull); // EMA turning bear or neutral
        }

        if(_wmCrossOk && _wmVwapOk && _wmEmaOk){
          // Step 3: fire RSI_P1 entry through a 30s cooldown gate
          // Override cooldown temporarily to allow this specific re-entry
          var _wmPrevCooldown = S.cooldownUntil;
          S.cooldownUntil = Date.now() - 1; // briefly clear so entry can fire
          rawSig = _wm.direction === 'CALL' ? 'CALL' : 'PUT';
          conf   = _wm.direction === 'CALL' ? Math.round(r9) : Math.round(100 - r9);
          S.fnoEntrySrc = 'RSI_P1';
          reason = '[WATCH_MODE] RSI_P1 recovery after TREND_CONT fast-fail | '+
                   'RSI trough:'+(_wm.troughRsi !== null ? _wm.troughRsi.toFixed(1) : '--')+
                   ' → now:'+r9.toFixed(1)+' | VWAP confirmed (hard) | '+
                   (_wm.direction === 'CALL' ? 'EMA:'+( emaBull?'BULL':'NEUTRAL') : 'EMA:'+(emaBear?'BEAR':'NEUTRAL'))+
                   ' | 30s cooldown on next exit';
          addLog('fno','👁 WATCH MODE → RSI_P1 '+ _wm.direction+' entry | RSI '+r9.toFixed(1)+
                 ' | trough was '+(_wm.troughRsi!==null?_wm.troughRsi.toFixed(1):'--')+
                 ' | VWAP confirmed | next fast-fail cooldown: 30s');
          S._watchMode = { active: false, _triggeredAt: Date.now() };
          // Set a 30s cooldown hook — if this entry also fast-fails, use 30s not 60s
          S._watchModeEntryActive = true;
        } else if(_wmCrossOk && !_wmVwapOk){
          logSignalOncePerCandle('info','WM_NO_VWAP',
            '👁 WATCH MODE cross detected but VWAP not confirmed (price on wrong side) — waiting');
        }
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // ENTRY SIGNALS (no open position)
  // Strategy A: RSI + EMA + VWAP + Candle direction
  // Strategy B: BB Breakout + Volume spike
  // ═══════════════════════════════════════════════════════════════
  if(!S.fnoPos){
    lastClose     = prevCdl ? prevCdl.c : null;
    candleRising  = lastClose ? curClose > lastClose : null;
    candleFalling = lastClose ? curClose < lastClose : null;

    // Previous candle high/low break — price must close ABOVE prev candle HIGH (CALL)
    // or BELOW prev candle LOW (PUT) — confirms buyers/sellers overcame full prior range
    var prevCdlHigh   = prevCdl ? prevCdl.h : null;
    var prevCdlLow    = prevCdl ? prevCdl.l : null;
    var breaksPrevHigh = prevCdlHigh !== null && curClose > prevCdlHigh;
    var breaksPrevLow  = prevCdlLow  !== null && curClose < prevCdlLow;

    var emaSlope9    = (e9!==null && e9prev!==null) ? e9 - e9prev : null;
    var emaSlope20   = (e20!==null && e20prev!==null) ? e20 - e20prev : null;
    // emaSlopeBull: EMA9 rising faster than EMA20 this tick.
    // Tightened: slope is only treated as a valid crossover substitute when the
    // EMA gap is narrow (< 0.15% of EMA20). A positive slope when EMA9 is
    // structurally far below EMA20 is just noise from a 3-second bounce.
    // At 0.15% of NIFTY 24000 = 36pts gap — within crossing distance.
    var emaGapNowEarly = (e9!==null && e20!==null) ? Math.abs(e9-e20) : null;
    var emaGapPctEarly = (emaGapNowEarly!==null && e20!==null && e20>0) ? emaGapNowEarly/e20*100 : null;
    var emaNearCross   = (emaGapPctEarly !== null && emaGapPctEarly < 0.15);
    var emaSlopeBull = emaNearCross && (emaSlope9!==null && emaSlope20!==null) ? (emaSlope9 > 0 && emaSlope9 >= emaSlope20) : false;
    var emaSlopeBear = emaNearCross && (emaSlope9!==null && emaSlope20!==null) ? (emaSlope9 < 0 && emaSlope9 <= emaSlope20) : false;

    // EMA flatness guard: when EMA9 and EMA20 are within 0.05% of each other,
    // they are effectively oscillating — not trending in any direction.
    // A 26pt gap on BANKNIFTY 50000 (0.05%) reverses in 4 seconds.
    // In this zone neither emaCallOk nor emaPutOk should give a green light.
    // emaFlat threshold: on a confirmed trend day, a brief RSI dip + bounce
    // produces EMAs close together because EMA reacts to the pullback.
    // 0.03% allows re-entry after genuine pullbacks (e.g. 15pt gap on BankNifty 50000)
    // without letting in the 4-second oscillations we saw on volatile/sideways days.
    // On all other day types keep the tighter 0.05% floor.
    var emaFlatThresh = (S.dayType==='TREND_DAY' || S.dayType==='GAP_TREND_DAY') ? 0.03 : 0.05;
    var emaFlat = (emaGapPctEarly !== null && emaGapPctEarly < emaFlatThresh);

    var emaCallOk   = !emaFlat && (e9!==null && e20!==null) ? (e9 > e20 || emaSlopeBull) : (!emaFlat);
    var emaSkipCall = emaFlat || (e9!==null && e20!==null && e9 < e20 && !emaSlopeBull);
    var emaPutOk    = !emaFlat && (e9!==null && e20!==null) ? (e9 < e20 || emaSlopeBear) : (!emaFlat);
    var emaSkipPut  = emaFlat || (e9!==null && e20!==null && e9 > e20 && !emaSlopeBear);

    // ── EMA gap narrowing — used for early breakout detection ─────
    // gapNow = |EMA9 - EMA20| on current candle
    // gapPrev = |EMA9 - EMA20| on previous candle
    // If gap is shrinking → EMAs converging → imminent cross possible
    var emaGapNow      = (e9!==null && e20!==null) ? Math.abs(e9-e20) : null;
    var emaGapPrev     = (e9prev!==null && e20prev!==null) ? Math.abs(e9prev-e20prev) : null;
    var emaGapNarrow   = (emaGapNow!==null && emaGapPrev!==null && emaGapNow < emaGapPrev);
    // emaGapPct: gap as % of price — tells us how far EMA9 still is from EMA20
    var emaGapPct      = (emaGapNow!==null && e20!==null && e20>0) ? +(emaGapNow/e20*100).toFixed(3) : null;

    // ── Same-direction re-entry guard — exit-quality-aware ────────
    //
    //   Different exit types mean different things for re-entry safety:
    //
    //   SL_FAIL (failed breakout — BB SL, index SL, hard stop, fast-fail structural):
    //     The thesis was wrong or the move was fake. Market proved us wrong.
    //     Require: new HH/LL beyond exit price (larger buffer: ATR×1.0 not ×0.5)
    //              AND renewed volume (current vol ≥ 1.3× recent avg) before re-entry.
    //              AND premium above exit level (option must participate in new move).
    //
    //   SL_FAST_FAIL (emergency Rule 1 — early collapse within 2 minutes):
    //     Trade was rejected fast. Often a genuine directional failure, not noise.
    //     Treat same as SL_FAIL: ATR×1.0 buffer + volRenewed + premMakingHH + score+1.
    //
    //   SL_REVERSAL (emergency Rule 2 — peak drawdown after excursion):
    //     Trade worked, then reversed hard. Momentum exhaustion.
    //     Require: ATR×1.2 (wider — prior high/low already exceeded once, need new ground)
    //              AND volRenewed AND premMakingHH AND score+1.
    //
    //   SL_CHURN (dead trade — churn exit, stuck exit, 0.6R fast-loss, Rule 3 spread spike):
    //     The trade went nowhere or was microstructure/liquidity driven.
    //     Require: new HH/LL (standard ATR×0.5 buffer) AND score+1.
    //     No vol/premium gate — the issue was absence of momentum or bad fill conditions.
    //
    //   PROFIT (trail, RSI/BB target, partial booking):
    //     Trade worked. Same direction = continuation of a trend that already proved itself.
    //     Require: new HH/LL with minimal buffer (ATR×0.25). Normal score.
    //
    //   SPREAD_REJECT: handled in fnoTick cooldown loop — tick-counter based.
    //
    //   '' / unknown: treat as SL_CHURN (conservative default).
    //
    var eq        = S.lastExitQuality || '';
    // Use trueAtr for the re-entry buffer — OHLC range correctly represents how far
    // price can move in a 5-min candle, not just the close-to-close delta.
    var _sigATR   = cPrices.length >= 15 ? (trueAtr(useCandles, 14) || atr(useCandles.map(function(c){return c.c;}), 14)) : null;
    var atrBufRaw = _sigATR || S.ltp * 0.003;

    // ── Step 7: Dynamic escalation — same-side repeated damage ───
    //
    // Resolves the EFFECTIVE exit quality for the current re-entry attempt.
    // Only applies when the last exit was on the SAME side as the current signal.
    // A profit exit on either side resets the churn/fastfail counters for that side.
    //
    // 7a. 2× SL_CHURN on same side within 25 min → use SL_FAIL profile
    //     Two consecutive dead trades = the setup is not working in this regime.
    //     Upgrade to SL_FAIL so vol + premium gates are required.
    //
    // 7b. 2× SL_FAST_FAIL on same side within 30 min → use SL_REVERSAL profile
    //     Two fast rejections = the direction is being repeatedly rejected.
    //     Upgrade to SL_REVERSAL (ATR×1.2 + all gates) for the next attempt.
    //     If a 3rd SL_FAST_FAIL follows within the window, apply side lock.
    //
    // 7c. Side lock — set at exit time when SL_REVERSAL + subsequent same-side loss
    //     within 30 min. Lock lasts 25 min. No re-entry of the locked side allowed.
    //
    // All time windows are checked against current time — stale records are ignored.
    //
    var escalNowCk = Date.now();
    var WIN_CHURN    = 25 * 60 * 1000;  // 7a window: 25 min
    var WIN_FASTFAIL = 30 * 60 * 1000;  // 7b window: 30 min

    // Determine which side arrays apply to the current signal direction
    // (only applied when last exit was same side — checked below in freshHH/LL logic)

    // Helper: count timestamps within a window
    function countRecent(arr, windowMs){
      return arr.filter(function(ts){ return escalNowCk - ts < windowMs; }).length;
    }

    // Compute escalated quality for CALL side
    var escalQualCall = S.lastExitQuality || '';
    if(S.lastExitType === 'CALL'){
      var recentChurnCall    = countRecent(S._escalCallChurn,    WIN_CHURN);
      var recentFastFailCall = countRecent(S._escalCallFastFail, WIN_FASTFAIL);
      if(escalQualCall === 'SL_CHURN' && recentChurnCall >= 2){
        escalQualCall = 'SL_FAIL';
        if(!S._escalLoggedCall){
          S._escalLoggedCall = true;
          addLog('warn','⬆ ESCALATION [CALL] — '+recentChurnCall+'× SL_CHURN in 25min → SL_FAIL profile');
        }
      } else if(escalQualCall === 'SL_FAST_FAIL' && recentFastFailCall >= 2){
        escalQualCall = 'SL_REVERSAL';
        if(!S._escalLoggedCall){
          S._escalLoggedCall = true;
          addLog('warn','⬆ ESCALATION [CALL] — '+recentFastFailCall+'× SL_FAST_FAIL in 30min → SL_REVERSAL profile');
        }
      } else {
        S._escalLoggedCall = false; // reset when escalation conditions clear
      }
    }

    // Compute escalated quality for PUT side
    var escalQualPut = S.lastExitQuality || '';
    if(S.lastExitType === 'PUT'){
      var recentChurnPut    = countRecent(S._escalPutChurn,    WIN_CHURN);
      var recentFastFailPut = countRecent(S._escalPutFastFail, WIN_FASTFAIL);
      if(escalQualPut === 'SL_CHURN' && recentChurnPut >= 2){
        escalQualPut = 'SL_FAIL';
        if(!S._escalLoggedPut){
          S._escalLoggedPut = true;
          addLog('warn','⬆ ESCALATION [PUT] — '+recentChurnPut+'× SL_CHURN in 25min → SL_FAIL profile');
        }
      } else if(escalQualPut === 'SL_FAST_FAIL' && recentFastFailPut >= 2){
        escalQualPut = 'SL_REVERSAL';
        if(!S._escalLoggedPut){
          S._escalLoggedPut = true;
          addLog('warn','⬆ ESCALATION [PUT] — '+recentFastFailPut+'× SL_FAST_FAIL in 30min → SL_REVERSAL profile');
        }
      } else {
        S._escalLoggedPut = false; // reset when escalation conditions clear
      }
    }

    // eq is direction-neutral for buffer/gate computation
    // (already set above from S.lastExitQuality)

    // ── Side lock gate ────────────────────────────────────────────
    // If a side lock is active, freshHigherHigh/freshLowerLow for that side
    // are set to false unconditionally. The block reason shows lock expiry time.
    callSideLocked = S._sideLockCall > 0 && escalNowCk < S._sideLockCall;
    putSideLocked  = S._sideLockPut  > 0 && escalNowCk < S._sideLockPut;
    var callLockSecsLeft = callSideLocked ? Math.ceil((S._sideLockCall - escalNowCk)/1000) : 0;
    var putLockSecsLeft  = putSideLocked  ? Math.ceil((S._sideLockPut  - escalNowCk)/1000) : 0;

    // Use escalated quality per side for profile loading
    // eqForCall / eqForPut: effective quality to use when the signal is CALL or PUT
    var eqForCall = (S.lastExitType === 'CALL') ? escalQualCall : (S.lastExitQuality || '');
    var eqForPut  = (S.lastExitType === 'PUT')  ? escalQualPut  : (S.lastExitQuality || '');

    // ── Per-exit-quality score modifier ──────────────────────────
    // Uses eqForCall for CALL score gates, eqForPut for PUT score gates.
    // reentryScoreMod is set to the maximum of both sides (conservative when direction unknown).
    var _smCall = (eqForCall === 'SL_CHURN' || eqForCall === 'SL_FAST_FAIL' || eqForCall === 'SL_REVERSAL') ? 1 : 0;
    var _smPut  = (eqForPut  === 'SL_CHURN' || eqForPut  === 'SL_FAST_FAIL' || eqForPut  === 'SL_REVERSAL') ? 1 : 0;
    var reentryScoreMod = Math.max(_smCall, _smPut);  // used before direction is known

    // Buffer and gate per side
    function profileFor(q){
      return {
        bufMult:      q === 'SL_REVERSAL'                          ? 1.2 :
                      (q === 'SL_FAIL' || q === 'SL_FAST_FAIL')   ? 1.0 :
                      q === 'PROFIT'                               ? 0.25 : 0.5,
        needsVol:     (q === 'SL_FAIL' || q === 'SL_FAST_FAIL' || q === 'SL_REVERSAL'),
        needsPrem:    (q === 'SL_FAIL' || q === 'SL_FAST_FAIL' || q === 'SL_REVERSAL'),
      };
    }
    var profCall = profileFor(eqForCall);
    var profPut  = profileFor(eqForPut);

    // Use call profile as the default eq/bufMult/etc for backward-compatible log strings
    eq = eqForCall;  // overwritten below when PUT direction is confirmed
    var bufMult = profCall.bufMult;

    // Volume renewal and premium gate — enforced per-side profile
    var recentVolsReentry = [];
    if(allCandles.length >= 4){
      recentVolsReentry = allCandles.slice(-4, -1).map(function(c){ return c.v; });
    }
    var avgRecentVol  = recentVolsReentry.length > 0
      ? recentVolsReentry.reduce(function(a,b){ return a+b; }, 0) / recentVolsReentry.length : 0;
    var curCandleVol  = allCandles.length > 0 ? allCandles[allCandles.length-1].v : 0;
    var volRenewed    = avgRecentVol <= 0 || curCandleVol >= avgRecentVol * 1.3;

    // Bug 1+2 fix: premMakingHH and the price distance gates must be evaluated
    // from the SIGNAL DIRECTION's perspective, not from lastExitType.
    //
    // BUG 1 (price gate): After a CALL exit, priceBelowExitLL was always true for
    // a PUT signal because: S.lastExitType !== 'PUT' → TRUE → short-circuit.
    // A PUT entry was therefore allowed at the same index level where a CALL just
    // failed. Same bug symmetric: after PUT exit, priceAboveExitHH always true for CALL.
    // Fix: gates now use the SIGNAL direction — CALL needs to be above exit HH,
    // PUT needs to be below exit LL, regardless of what the last exit type was.
    //
    // BUG 2 (premium gate): premMakingHH used S.lastExitType to pick the premium,
    // so after a CALL exit it checked CE premium against CE exit premium — even when
    // the new signal is PUT. That is meaningless. Fix: use the SIGNAL direction
    // premium (CE for CALL signal, PE for PUT signal) against the exit premium of
    // that same instrument. If last exit was the opposite side, the premium gate
    // is waived (no stale exit premium to compare against for the new instrument).

    // Premium check: per signal direction
    var curPremCall = S.fnoCeLtp;   // CE premium — relevant when signal is CALL
    var curPremPut  = S.fnoPeLtp;   // PE premium — relevant when signal is PUT
    // premMakingHH for CALL: CE premium must be above CE exit premium (if last exit was CALL)
    // premMakingHH for PUT: PE premium must be above PE exit premium (if last exit was PUT)
    // If last exit was the opposite side, no stale exit premium to enforce — gate passes.
    var premMakingHH_Call = S.lastExitPremium <= 0 || curPremCall <= 0
                         || S.lastExitType !== 'CALL'          // opposite side — no CE anchor
                         || curPremCall > S.lastExitPremium;   // CE premium made new HH
    var premMakingHH_Put  = S.lastExitPremium <= 0 || curPremPut <= 0
                         || S.lastExitType !== 'PUT'           // opposite side — no PE anchor
                         || curPremPut > S.lastExitPremium;    // PE premium made new HH

    // Price gate: per signal direction, always enforced regardless of last exit type
    var atrBufCall = +(atrBufRaw * profCall.bufMult).toFixed(2);
    var atrBufPut  = +(atrBufRaw * profPut.bufMult).toFixed(2);
    // CALL re-entry needs index above exit level by bufMult×ATR (regardless of which side exited)
    var priceAboveExitHH = !S.lastExitIndex || S.ltp > S.lastExitIndex + atrBufCall;
    // PUT re-entry needs index below exit level by bufMult×ATR (regardless of which side exited)
    var priceBelowExitLL = !S.lastExitIndex || S.ltp < S.lastExitIndex - atrBufPut;

    var freshHigherHigh = !callSideLocked
                       && priceAboveExitHH
                       && (!profCall.needsVol  || volRenewed)
                       && (!profCall.needsPrem || premMakingHH_Call);
    var freshLowerLow   = !putSideLocked
                       && priceBelowExitLL
                       && (!profPut.needsVol   || volRenewed)
                       && (!profPut.needsPrem  || premMakingHH_Put);

    // ══════════════════════════════════════════════════════════════════
    // CONTEXTUAL VOLUME SCORING
    // ══════════════════════════════════════════════════════════════════
    // Volume's importance varies by entry type:
    //   - BB Squeeze: CRITICAL (requires strong volume confirmation)
    //   - Trend Continuation: SOFT (structure matters more than volume)
    //   - Breakouts: IMPORTANT (confirms strength)
    //
    // This function returns a score based on context, not a binary pass/fail.
    // Philosophy: Volume CONFIRMS strength, it doesn't CONTROL permission.
    //
    function getContextualVolumeScore(volRatio, regime, entryType){
      // --- BB SQUEEZE (strict) ---
      // Squeeze breakouts need strong volume to confirm genuine breakout vs fake
      if (entryType === 'BB_SQ') {
        if (volRatio >= 1.8) return 1.50;  // Excellent confirmation
        if (volRatio >= 1.5) return 1.25;  // Good confirmation
        if (volRatio >= 1.2) return 0.50;  // Acceptable
        if (volRatio >= 0.9) return -0.50; // Weak - warning
        return -1.00;                       // Too weak - major penalty
      }

      // --- TREND CONTINUATION (soft) ---
      // Pullback rejections in strong trends can work with lower volume
      // Structure (EMA, rejection, higher-low) is more important
      if (entryType === 'TREND_CONT_CALL' || entryType === 'TREND_CONT_PUT') {
        if (volRatio >= 1.8) return 0.75;  // Strong bonus
        if (volRatio >= 1.5) return 0.50;  // Bonus
        if (volRatio >= 1.2) return 0.25;  // Small bonus
        if (volRatio >= 0.7) return 0.00;  // Neutral - NO PENALTY for low volume!
        return -0.25;                       // Very small penalty only
      }

      // --- TREND BREAKOUT ---
      // Fresh breakouts in trending regimes benefit from volume confirmation
      if (regime === 'TREND_DAY' || regime === 'GAP_TREND_DAY') {
        if (volRatio >= 1.8) return 1.25;
        if (volRatio >= 1.5) return 1.00;
        if (volRatio >= 1.2) return 0.50;
        if (volRatio >= 0.8) return 0.00;
        return -0.25;
      }

      // --- SIDEWAYS / FAKE BREAKOUT ---
      // In choppy conditions, volume is more important (filters fake breaks)
      if (volRatio >= 1.8) return 1.25;
      if (volRatio >= 1.5) return 1.00;
      if (volRatio >= 1.2) return 0.50;
      if (volRatio >= 0.9) return -0.25;
      return -0.75;  // Stronger penalty in sideways
    }

    // ── ENTRY QUALITY SCORE ───────────────────────────────────────
    // Computed once and used by both CALL and PUT path gate decisions.
    // Hard structural gates (VWAP side, EMA direction, RSI window, prev HH/LL)
    // remain boolean and are checked separately — the score cannot override them.
    // The score replaces the secondary filter chain (ADX, BBW, spread, premium jump,
    // vol spike) with a single unified quality number.
    //
    // Scoring:
    //   +2  EMA aligned in entry direction (e9 > e20 for CALL, < e20 for PUT)
    //   +2  Price on correct VWAP side
    //   +2  BB squeeze-release breakout (squeezeBreakout)
    //   +1  Volume spike (volRatio ≥ 1.5×)
    //   +1  ADX strong (≥ 25 — clear trend, not just above 20)
    //   -2  Near day high/low without vol+EMA confirmation (overextension risk)
    //   -2  Spread too wide for CALL (CE bid/ask spread > maxSpreadPct)
    //   -2  Spread too wide for PUT  (PE bid/ask spread > maxSpreadPct)
    //   -2  Premium jump abnormal (last-seen vs current > maxEntryPremiumJumpPct)
    //
    // The score is direction-neutral at this point — CALL/PUT-specific adjustments
    // happen inside each path where the direction is known.
    //
    var eqCfg = getFnoCfg();  // read config once for score computation
    // EMA aligned for CALL direction
    var scoreEmaCall   = (e9!==null && e20!==null && e9 > e20) ? 2 : 0;
    // EMA aligned for PUT direction
    var scoreEmaPut    = (e9!==null && e20!==null && e9 < e20) ? 2 : 0;
    // VWAP side correct for CALL
    var scoreVwapCall  = (vw && S.ltp > vw) ? 2 : 0;
    // VWAP side correct for PUT
    var scoreVwapPut   = (vw && S.ltp < vw) ? 2 : 0;
    // BB squeeze-release (same for both directions)
    var scoreSqueeze   = squeezeBreakout ? 2 : 0;
    // Volume spike (same for both)
    var scoreVol       = volSpike ? 1 : (volBuild ? 1 : 0);
    // ADX strong — threshold 25, not just 20 (25 = clearly trending)
    var scoreAdx       = (adxVal !== null && adxVal >= 25) ? 1 : 0;
    
    // Higher Timeframe Confluence — prevents counter-trend trades
    // 0 = Conflicting (major penalty)
    // 1 = Neutral (no bonus/penalty)
    // 2 = Aligned (good)
    // 3 = Strongly aligned (excellent)
    var htfStrength = getHigherTimeframeStrength(allCandles);
    var scoreHTF = htfStrength === 0 ? -2 :  // Conflicting - block entry
                   htfStrength === 1 ? 0  :  // Neutral
                   htfStrength === 2 ? 1  :  // Aligned
                   htfStrength === 3 ? 2  : 0; // Strong
    
    // Order Flow Analysis — institutional buying/selling pressure
    var orderFlowCall = analyzeOrderFlow('CALL');
    var orderFlowPut  = analyzeOrderFlow('PUT');
    var scoreFlowCall = orderFlowCall ? orderFlowCall.quality : 0;
    var scoreFlowPut  = orderFlowPut  ? orderFlowPut.quality  : 0;

    // Penalties — computed for CE (CALL) and PE (PUT) independently
    // Spread penalty: only if bid/ask data is available this session
    var bidAskAvailCe = (S.fnoCeBid > 0 && S.fnoCeAsk > 0);
    var bidAskAvailPe = (S.fnoPeBid > 0 && S.fnoPeAsk > 0);
    var ceSpreadPct = bidAskAvailCe
      ? ((S.fnoCeAsk - S.fnoCeBid) / ((S.fnoCeBid + S.fnoCeAsk) / 2) * 100)
      : 0;
    var peSpreadPct = bidAskAvailPe
      ? ((S.fnoPeAsk - S.fnoPeBid) / ((S.fnoPeBid + S.fnoPeAsk) / 2) * 100)
      : 0;
    scoreSpreadCall = (bidAskAvailCe && ceSpreadPct > eqCfg.maxSpreadPct) ? -2 : 0;
    scoreSpreadPut  = (bidAskAvailPe && peSpreadPct > eqCfg.maxSpreadPct) ? -2 : 0;

    // Premium jump penalty
    var cePremJump = (S._ceLastSeenPremium > 0 && S.fnoCeLtp > 0)
      ? Math.abs(S.fnoCeLtp - S._ceLastSeenPremium) / S._ceLastSeenPremium * 100 : 0;
    var pePremJump = (S._peLastSeenPremium > 0 && S.fnoPeLtp > 0)
      ? Math.abs(S.fnoPeLtp - S._peLastSeenPremium) / S._peLastSeenPremium * 100 : 0;
    scorePremJumpCall = (cePremJump > eqCfg.maxEntryPremiumJumpPct) ? -2 : 0;
    scorePremJumpPut  = (pePremJump > eqCfg.maxEntryPremiumJumpPct) ? -2 : 0;

    // Near day extremes without confirmation (overextension penalty)
    // Computed here (before the CALL/PUT path blocks) so entry score includes the penalty.
    // curCdl is already declared above from useCandles.
    var nearDayHigh       = S.high > 0 && curCdl && curCdl.c >= S.high * 0.995;
    var nearDayLow        = S.low  > 0 && curCdl && curCdl.c <= S.low  * 1.005;
    var nearDayHighPenalty = (nearDayHigh && !(volBuild && (emaBull || emaSlopeBull))) ? -1 : 0;

    // PATCH 02: Don't penalize near-day-low on trend days (it's where PUTs should enter)
    var isTrendRegime = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
    var nearDayLowPenalty  = (!isTrendRegime && nearDayLow && !(volBuildDn && (emaBear || emaSlopeBear))) ? -1 : 0;
    nearDayHighPenalty = Math.max(nearDayHighPenalty, -1.0);
    nearDayLowPenalty = Math.max(nearDayLowPenalty, -1.0);
    if(nearDayHigh && volSpike && adxVal >= 20 && breaksPrevHigh) nearDayHighPenalty = 0;
    if(nearDayLow && volSpike && adxVal >= 20 && breaksPrevLow) nearDayLowPenalty = 0;

    // ═══════════════════════════════════════════════════════════════
    // DUAL-MODE ADJUSTMENTS — Time-Based Scoring Weights
    // ═══════════════════════════════════════════════════════════════
    var mode = getTradingMode();
    
    // Mode-based weight adjustments
    var volWeight = 1.0;
    var adxWeight = 1.0;
    var htfWeight = 1.0;
    var flowWeight = 1.0;
    
    if(mode === 'OPENING'){
      volWeight = 1.5;      // Boost volume importance
      adxWeight = 0.5;      // Reduce ADX (choppy open)
      htfWeight = 0;        // Disable HTF
      flowWeight = 0.5;     // Soften FLOW
    } else if(mode === 'TRANSITION'){
      volWeight = 1.25;     // Slightly boost volume
      adxWeight = 0.75;     // Blend ADX
      htfWeight = 0.5;      // 50% HTF weight
      flowWeight = 0.75;    // 75% FLOW weight
    } else if(mode === 'LATE_SESSION'){
      volWeight = 1.5;      // Volume confirmation critical near close
      adxWeight = 1.25;     // ADX fully on — only real trends valid
      htfWeight = 1.25;     // HTF alignment mandatory near close
      flowWeight = 1.0;     // Full FLOW weight
    }
    // else STRUCTURED: all weights = 1.0 (full)
    
    // Apply weights
    scoreVol = scoreVol * volWeight;
    scoreAdx = scoreAdx * adxWeight;
    scoreHTF = scoreHTF * htfWeight;
    scoreFlowCall = scoreFlowCall * flowWeight;
    scoreFlowPut = scoreFlowPut * flowWeight;
    
    // ═══════════════════════════════════════════════════════════════
    // MODE-BASED ENTRY SOURCE ADJUSTMENTS & THRESHOLDS
    // ═══════════════════════════════════════════════════════════════
    
    function getModeAdjustments(entrySource, mode, direction){
      // Returns {bonus, threshold}
      // direction: 'CALL' or 'PUT' (optional, defaults to 'CALL' for backward compatibility)
      var bonus = 0;
      var threshold = getEffectiveRiskSettings().minEntryScore;
      
      // Mode-based thresholds - different for CALL vs PUT
      // CALL: lower thresholds (more aggressive)
      // PUT: higher thresholds (more conservative per user spec)
      var isPut = (direction === 'PUT');
      
      if(mode === 'OPENING'){
        threshold = isPut ? 6.0 : 5.5;
      } else if(mode === 'TRANSITION'){
        threshold = isPut ? 6.5 : 6.0;
      } else if(mode === 'LATE_SESSION'){
        threshold = isPut ? 8.0 : 7.5;  // Tightest — close/expiry risk
      } else {  // STRUCTURED
        threshold = isPut ? 7.0 : 6.5;
      }
      
      // Entry source bonuses/penalties
      if(entrySource === 'RSI_ROCKET'){
        if(mode === 'OPENING') bonus = 1.5;
        else if(mode === 'TRANSITION') bonus = 0.5;
        else if(mode === 'LATE_SESSION') bonus = -2.0; // Rocket near close = chasing — penalise hard
      } else if(entrySource === 'RSI_P1_EARLY'){
        if(mode === 'STRUCTURED') bonus = -1;
        if(mode === 'LATE_SESSION') bonus = -2.0; // Block early entries near close
      } else if(entrySource === 'RSI_P2'){
        if(mode === 'LATE_SESSION') bonus = -1.5;
        bonus = bonus || 0;
      }
      
      return {bonus: bonus, threshold: threshold + reentryScoreMod};
    }

    function getBehaviorScoreBoost(dayType, setupFamily){
      var dt = String(dayType || 'UNKNOWN');
      var fam = String(setupFamily || '');
      // v68.5 A6: SIDEWAYS_DAY / FAKE_BREAKOUT_DAY / UNKNOWN boosts removed.
      // These day types already get an eased threshold via getBehaviorRequiredScore
      // (Math.min(req, 4.5)). Stacking +1.5 boost was double-easing — combined
      // effect on RSI_P1/FAKE_BREAKOUT was raw 6.0 → effective 3.0 (50% reduction).
      // Threshold cap kept (intentional). Boost removed so entries clear 4.5 raw.
      if(dt === 'TREND_DAY' && (fam === 'TREND_CONT' || fam === 'RSI_P1' || fam === 'RSI_P1_EARLY')) return 1.2;
      if(dt === 'GAP_TREND_DAY' && (fam === 'TREND_CONT' || fam === 'RSI_P1_EARLY' || fam === 'RSI_ROCKET')) return 1.0;
      if(dt === 'VOLATILE_EXPIRY_DAY' && (fam === 'RSI_ROCKET' || fam === 'BB_BREAKOUT' || fam === 'TREND_CONT')) return 0.8;
      return 0;
    }

    function getBehaviorRequiredScore(dayType, setupFamily, baseThreshold){
      var dt = String(dayType || 'UNKNOWN');
      var fam = String(setupFamily || '');
      var req = +baseThreshold || 0;
      if(dt === 'SIDEWAYS_DAY' || dt === 'FAKE_BREAKOUT_DAY' || dt === 'UNKNOWN') req = Math.min(req, 4.5);
      else if(dt === 'VOLATILE_EXPIRY_DAY') req = Math.min(req, 5.0);
      else if(dt === 'GAP_TREND_DAY') req = Math.min(req, 5.0);
      else if(dt === 'TREND_DAY') req = Math.min(req, fam === 'TREND_CONT' ? 5.5 : 5.0);

      // v69.1 demo activation easing:
      // Once the structural indicator starvation is fixed, demo still tends to under-fire
      // because seeded sessions spend several candles rebuilding conviction. Ease by 0.5
      // in demo only, with a hard floor of 4.0 to avoid reckless firing.
      if(S && S.isDemo && (!S.token || S.token === 'DEMO')){
        req = Math.max(4.0, req - 0.5);
      }

      return +req.toFixed(1);
    }

    function shouldAllowBorderlineEntry(score, requiredScore, opts){
      opts = opts || {};
      var margin = (+score || 0) - (+requiredScore || 0);
      if(margin >= 0) return {allow:true, small:false, margin:margin};
      if(margin < -1) return {allow:false, small:false, margin:margin};
      if(opts.strongVolume || opts.emaAligned || opts.persistence) return {allow:true, small:true, margin:margin};
      return {allow:false, small:false, margin:margin};
    }

    // Assemble final scores per direction
    var entryScoreCall = scoreEmaCall + scoreVwapCall + scoreSqueeze + scoreVol + scoreAdx
                       + scoreHTF + scoreFlowCall
                       + scoreSpreadCall + scorePremJumpCall + nearDayHighPenalty;
    var entryScorePut  = scoreEmaPut  + scoreVwapPut  + scoreSqueeze + scoreVol + scoreAdx
                       + scoreHTF + scoreFlowPut
                       + scoreSpreadPut  + scorePremJumpPut  + nearDayLowPenalty;

    // ── Strategy A: CALL (RSI + EMA + VWAP + Candle + Prev High Break) ──
    // THREE PATHS based on EMA alignment:
    //   Path 1 — EMA9 > EMA20 (confirmed uptrend):   normal entry, day-type gates apply
    //   Path 2 — EMA9 < EMA20 but crossing up now:   early entry, relaxed on trend days
    //   Path 3 — EMA9 < EMA20, no cross:             skip — trend not established
    //
    // ── DAY-TYPE GATING PHILOSOPHY ────────────────────────────────
    //
    //   TREND_DAY / GAP_TREND_DAY:
    //     EMAs are aligned, price above VWAP, volume confirms the move.
    //     These are the conditions where over-gating costs real money.
    //     Required: EMA alignment + VWAP side + (vol spike OR fresh HH).
    //     Relaxed:  ADX, VWAP distance, BBW expanding — advisory only (warn, don't block).
    //     Reason:   ADX lags on strong gap/trend opens; VWAP distance is expected
    //               on trend days; BBW expanding is usually true but unnecessary to require.
    //
    //   SIDEWAYS_DAY / FAKE_BREAKOUT_DAY / UNKNOWN:
    //     Default strict gating — every filter must pass.
    //     Chop produces false RSI crosses constantly. The gates exist for this.
    //
    //   VOLATILE_EXPIRY_DAY:
    //     ADX filter relaxed (ADX is unreliable on expiry day vol spikes).
    //     VWAP distance threshold widened to 1.2% (price moves fast).
    //     All other filters retained.
    //
    //   BB_SQ squeeze-release entries are handled in Strategy B entirely.
    //   The RSI gate here only applies to Strategy A RSI paths.
    //
    // ── Strategy A: CALL (RSI + EMA + VWAP + Candle + Prev High Break) ──
    // THREE PATHS based on EMA alignment:
    //   Path 1 — EMA9 > EMA20 (confirmed uptrend):   day-type gates + score apply
    //     1a CONFIRMED — all conditions including breaksPrevHigh: full lots
    //     1b EARLY     — trend day only, no prevHigh break required: half lots
    //                    add-lot check fires 1 candle later if structure holds
    //   Path 2 — EMA9 < EMA20 but crossing up now:   early entry, pre-gate applies
    //   Path 3 — EMA9 < EMA20, no cross:             skip
    //
    // ── EARLY vs CONFIRMED ─────────────────────────────────────────
    // Problem: on strong trend days the RSI cross + EMA alignment fires correctly
    // but by the time the current candle ALSO closes above the prior candle's high,
    // the entry is 5–10 points late. The edge is real but the timing is off.
    // Solution: on TREND_DAY / GAP_TREND_DAY, allow entry as soon as EMA+VWAP+score
    // pass, WITHOUT requiring breaksPrevHigh. Size is halved. One candle later, if
    // structure is still intact, the second half is added at market.
    // This preserves the protection against random RSI crosses (score gate + EMA +
    // VWAP still required) while removing the timing lag on genuine trend moves.
    //
    var isTrendDayCall = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');

    // ── Demo warmup gate for RSI_P1 CALL ────────────────────────────────
    // Mirrors the gate already applied to TREND_CONT entries and now RSI_P1 PUT.
    // Prevents RSI_P1 CALL entries before enough new candles have formed after
    // index rotation or session restore — indicators have not settled yet.
    var _p1CallWarmupBlocked = S.isDemo &&
      (!S.token || S.token === 'DEMO') &&
      typeof S._newCandlesSinceRestore === 'number' &&
      S._newCandlesSinceRestore < (S._warmupCandlesRequired || 3);
    if(_p1CallWarmupBlocked){
      var _wReqP1C = S._warmupCandlesRequired || 3;
      logSignalOncePerCandle('warn','RSI_P1_WARMUP_CALL',
        '⏳ RSI_P1 CALL blocked — demo warmup '+S._newCandlesSinceRestore+'/'+_wReqP1C+' candles');
    }

    // ═══════════════════════════════════════════════════════════
    // ADAPTIVE RSI: Get dynamic thresholds based on market context
    // WITH MITIGATIONS: Delayed switching + Multi-candle momentum + Position sizing
    // ═══════════════════════════════════════════════════════════
    var adaptiveCheck = null;
    if (!_p1CallWarmupBlocked && typeof AdaptiveRsi !== 'undefined') {
      var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
      var usableCount = S.candles.length + (S.candleCur ? 1 : 0);
      adaptiveCheck = AdaptiveRsi.shouldFireSignal(r9prevForCall, r9, {
        dayType: S.dayType,
        dayConfidence: S.dayConf || 0,  // MITIGATION 1: Pass confidence for delayed switching
        liveCandles: liveCount,          // live session candles only
        usableCandles: usableCount,      // seeded + live candles on active timeframe
        candles: S.candles,
        rsi: r9,
        rsiPrev: r9prevForCall,
        rsiPrev2: r9prev2 || r9prevForCall,  // MITIGATION 2: For multi-candle momentum
        ema9: e9,
        ema9Prev: e9prev || e9,              // MITIGATION 2: For sustained EMA check
        ema20: e20
      });
    }
    
    // Use adaptive thresholds if available, otherwise fall back to hardcoded
    var rsiCrossed = !_p1CallWarmupBlocked && (adaptiveCheck ? adaptiveCheck.shouldFire : (r9prevForCall < 55 && r9 >= 55));
    var adaptiveMode = adaptiveCheck ? adaptiveCheck.mode : 'STANDARD';

    // Path 1a — Confirmed: RSI cross + all conditions including prevHigh break
    if(rsiCrossed && r9 <= 63 && aboveVwap && candleRising !== false && breaksPrevHigh){

      if(emaCallOk){
        var p1Block = null;
        var dt = S.dayType;
        
        // Mode-based threshold
        var modeAdj = getModeAdjustments('RSI_P1', mode);
        var minScoreCall = getBehaviorRequiredScore(dt, 'RSI_P1', modeAdj.threshold);
        var entryScoreCallAdj = entryScoreCall + getBehaviorScoreBoost(dt, 'RSI_P1');
        var modeLabel = mode === 'OPENING' ? '[🚀OPEN]' : 
                        mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';
        
        var scoreBreakdownCall =
          'EMA:'+(scoreEmaCall>0?'+'+scoreEmaCall:'0')+
          ' VWAP:'+(scoreVwapCall>0?'+'+scoreVwapCall:'0')+
          ' SQZ:'+(scoreSqueeze>0?'+'+scoreSqueeze:'0')+
          ' VOL:'+(scoreVol.toFixed(1)!=='0.0'?'+'+scoreVol.toFixed(1):'0')+
          ' ADX:'+(scoreAdx.toFixed(1)!=='0.0'?'+'+scoreAdx.toFixed(1):'0')+
          (scoreHTF!==0?' HTF:'+(scoreHTF>0?'+'+scoreHTF.toFixed(1):scoreHTF.toFixed(1)):'')+
          (scoreFlowCall!==0?' FLOW:'+(scoreFlowCall>0?'+'+scoreFlowCall.toFixed(1):scoreFlowCall.toFixed(1)):'')+
          (scoreSpreadCall<0?' SPR:'+scoreSpreadCall:'')+
          (scorePremJumpCall<0?' JMP:'+scorePremJumpCall:'')+
          (nearDayHighPenalty<0?' NDH:'+nearDayHighPenalty:'')+
          ' = '+entryScoreCallAdj.toFixed(1)+'/'+minScoreCall+' req';

        var p1Allow = shouldAllowBorderlineEntry(entryScoreCallAdj, minScoreCall, {strongVolume:(volSpike || volBuild), emaAligned:emaCallOk, persistence:(freshHigherHigh || breaksPrevHigh || volBuildUp || neutralBullBias)});
        if(!p1Allow.allow){
          p1Block = 'CALL skipped — entry score '+entryScoreCallAdj.toFixed(1)+' < '+minScoreCall+' required '+modeLabel+' ['+dt+']'+
                    ' | '+scoreBreakdownCall;
        }
        // ── Fix: SIDEWAYS_DAY EMA clarity gate (symmetric with PUT) ────────
        if(!p1Block && (dt === 'SIDEWAYS_DAY' || dt === 'FAKE_BREAKOUT_DAY') &&
           emaGapPctEarly !== null && emaGapPctEarly < emaFlatThresh * 2){
          p1Block = 'CALL skipped — SIDEWAYS EMA gap too narrow ('+
                    (emaGapNowEarly !== null ? emaGapNowEarly.toFixed(1) : '--')+
                    'pts, '+
                    (emaGapPctEarly !== null ? emaGapPctEarly.toFixed(3) : '--')+
                    '% < '+(emaFlatThresh*2).toFixed(3)+'% min) — EMAs not clearly separated in '+dt;
        }
        var p1HalfLots = p1Allow.allow && p1Allow.small;

        if(p1Block){
          reason = p1Block;
        } else {
          // ═══════════════════════════════════════════════════════════════
          // FIX #5: STRONG CONTINUATION CHECK FOR RSI_P1 IN PHASE 1
          // ═══════════════════════════════════════════════════════════════
          var currentPhase = S.warmupPhase;
          var p1ContinuationFailed = false;
          var p1FailReason = '';
          
          if (currentPhase === 1) {
            var phase1Cfg = (typeof FourPhaseWarmup !== 'undefined' && FourPhaseWarmup.getPhaseConfig)
              ? FourPhaseWarmup.getPhaseConfig(1)
              : null;
            var p1MinScorePhase1 = phase1Cfg && phase1Cfg.P1_CONTINUATION_MIN != null
              ? phase1Cfg.P1_CONTINUATION_MIN
              : 6.5;
            var p1MinRsiMove = 2.0;
            var p1MinVolRatio = 1.05;

            if (entryScoreCall < p1MinScorePhase1) {
              p1ContinuationFailed = true;
              p1FailReason = '❌ RSI_P1 Blocked in Phase 1: Score ' + 
                entryScoreCall.toFixed(1) + ' < ' + p1MinScorePhase1.toFixed(1) + ' (weak continuation)';
            } else {
              var rsiMove = r9 - (rsiPrev9 || r9);
              var volRatio = 1.0;

              if (allCandles.length >= 20) {
                var recentVols = allCandles.slice(-20).map(function(c){return c.v || 0;});
                var avgVol = recentVols.reduce(function(a,b){return a+b;},0) / 20;
                var curVol = allCandles[allCandles.length-1] ? allCandles[allCandles.length-1].v : 0;
                volRatio = avgVol > 0 ? curVol / avgVol : 1.0;
              }

              if (rsiMove < p1MinRsiMove) {
                p1ContinuationFailed = true;
                p1FailReason = '❌ RSI_P1 Blocked: Weak RSI continuation (+' + 
                  rsiMove.toFixed(1) + ' < +' + p1MinRsiMove.toFixed(1) + ' required)';
              }
              else if (volRatio < p1MinVolRatio) {
                p1ContinuationFailed = true;
                p1FailReason = '❌ RSI_P1 Blocked: Weak volume (×' + 
                  volRatio.toFixed(2) + ' < ' + p1MinVolRatio.toFixed(2) + '× required)';
              }
              else if (e9Prev == null || e9Prev === 0) {
                p1ContinuationFailed = true;
                p1FailReason = '❌ RSI_P1 Blocked: EMA9 prev unavailable (warmup/reset state) [v68.5 A3]';
              }
              else if (e9 < e9Prev) {
                p1ContinuationFailed = true;
                p1FailReason = '❌ RSI_P1 Blocked: EMA slope negative (trend not holding)';
              } else {
                addLog('signal', '✅ RSI_P1 Phase 1 continuation OK | Score: ' + 
                       entryScoreCall.toFixed(1) + ' | RSI: +' + rsiMove.toFixed(1) + 
                       ' | Vol: ×' + volRatio.toFixed(2));
              }
            }
          }
          
          if (p1ContinuationFailed) {
            reason = p1FailReason;
          } else {
          // ═══════════════════════════════════════════════════════════════
          // End of FIX #5
          // ═══════════════════════════════════════════════════════════════
          
          // 4-PHASE WARMUP: Check if RSI_P1 entry is allowed in current phase
          if(typeof FourPhaseWarmup !== 'undefined'){
            var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
            if(!FourPhaseWarmup.isEntryTypeAllowed('RSI_P1', entryScoreCall)){
              reason = '⛔ Phase filter: RSI_P1 blocked in Phase '+FourPhaseWarmup.getCurrentPhase(liveCount)+' | Score:'+entryScoreCall.toFixed(1) + ' | Mode:' + adaptiveMode;
            } else {
              if(regimeBiasNow === 'BEARISH'){
                rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                reason='RSI v2 safety block — bullish RSI cross inside bearish regime';
              } else if(rsiV2 && rsiV2.side === 'CALL'){
                rawSig='CALL'; conf=Math.round(r9); S.fnoEntrySrc=rsiV2.family;
                reason='['+rsiV2.family+'] '+rsiV2.reason;
              } else {
                rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                reason='RSI v2 hold — bullish RSI cross lacks continuation/reversal confirmation';
              }
              S._adaptiveRsiMode = adaptiveMode;  // Track adaptive mode
              reason='[RSI] Crossed 55 ('+r9+') '+modeLabel+' | EMA9('+e9+')>EMA20('+e20+')'+
                (emaBullCross?' 🟢BULL CROSS':'')+
                ' | Price>VWAP'+(candleRising?' | Candle▲':'')+
                ' | Broke prev H:₹'+prevCdlHigh.toFixed(0)+
                ' | Score:'+entryScoreCallAdj.toFixed(1)+'/'+minScoreCall+' ['+scoreBreakdownCall+']'+
                (p1HalfLots ? ' | BORDERLINE SMALL SIZE' : '')+
                ' | DayType:'+dt+
                ' | Adaptive:'+adaptiveMode+
                ' | '+allCandles.length+' candles';
            }
          } else {
            if(regimeBiasNow === 'BEARISH'){
                rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                reason='RSI v2 safety block — bullish RSI cross inside bearish regime';
              } else if(rsiV2 && rsiV2.side === 'CALL'){
                rawSig='CALL'; conf=Math.round(r9); S.fnoEntrySrc=rsiV2.family;
                reason='['+rsiV2.family+'] '+rsiV2.reason;
              } else {
                rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                reason='RSI v2 hold — bullish RSI cross lacks continuation/reversal confirmation';
              }
            S._adaptiveRsiMode = adaptiveMode;
            reason='[RSI] Crossed 55 ('+r9+') '+modeLabel+' | EMA9('+e9+')>EMA20('+e20+')'+
              (emaBullCross?' 🟢BULL CROSS':'')+
              ' | Price>VWAP'+(candleRising?' | Candle▲':'')+
              ' | Broke prev H:₹'+prevCdlHigh.toFixed(0)+
              ' | Score:'+entryScoreCallAdj.toFixed(1)+'/'+minScoreCall+' ['+scoreBreakdownCall+']'+
              (p1HalfLots ? ' | BORDERLINE SMALL SIZE' : '')+
              ' | DayType:'+dt+
              ' | Adaptive:'+adaptiveMode+
              ' | '+allCandles.length+' candles';
          }
          } // End of FIX #5 p1ContinuationFailed check
        }

      } else if(emaBullCross && !bbSqueeze && freshHigherHigh){
        // ── PATH 2: EMA9 < EMA20 but crossing UP this candle ─────
        // Hard gates: EMA cross + no squeeze + fresh HH (always required).
        var dt2         = S.dayType;
        var p2Block     = null;

        // Day-type override: SIDEWAYS_DAY disables P2 entirely
        if(S._dynDisableP2){
          p2Block = 'EARLY CALL blocked — RSI_P2 DISABLED on '+dt2+
                    ' (false EMA crosses are common in chop — P1 confirmed only)';
        } else {

        // ── RSI_P2 regime + quality pre-gate ─────────────────────
        // P2 is the highest-risk entry path: EMA hasn't confirmed, RSI only just crossed.
        // Before reaching the score check, require:
        //   1. Day type must be TREND_DAY or GAP_TREND_DAY — P2 is only valid when the
        //      broader day structure supports early trend entries. On chop/unknown/sideways
        //      days, an early EMA cross is statistically a false signal.
        //   2. ADX must not be weak (≥20) — a weak ADX in combination with an unconfirmed
        //      EMA cross is the exact signature of a whipsaw. Score penalises weak ADX by
        //      -1 but that's not enough for this path; here it's a hard stop.
        //   3. Vol spike required — no score-based relaxation here. An EMA cross without
        //      volume is a mechanical cross, not a conviction move.
        //   EXCEPTION: VOLATILE_EXPIRY_DAY + vol spike is allowed (fast moves, ADX unreliable).
        //
        // This pre-gate fires BEFORE the score threshold so it produces a clear,
        // specific reason string rather than a generic score-failed message.
        var p2DtOk   = dt2 === 'TREND_DAY' || dt2 === 'GAP_TREND_DAY' ||
                       (dt2 === 'VOLATILE_EXPIRY_DAY' && volSpike);
        var p2AdxOk  = !adxWeak;   // ADX must be ≥20
        var p2VolOk  = volSpike;   // volume spike always required for P2
        // Additional hard gates — conditions that score already penalises softly,
        // but for P2 must be hard blocks: EMA hasn't confirmed so there is no
        // structural buffer to absorb a bad spread, premium jump, or wide EMA gap.
        var p2SpreadOk      = scoreSpreadCall >= 0;     // spread score not negative
        var p2PremJumpOk    = scorePremJumpCall >= 0;  // premium not jumping into entry
        var p2EmaGapOk      = emaGapPct === null       // no data — pass gracefully
                           || emaGapPct < ((dt2 === 'TREND_DAY' || dt2 === 'GAP_TREND_DAY') ? 0.25 : 0.15);
        // Bug fix: p2SpreadSevere and p2PremJumpSevere were used below but never declared.
        // JavaScript evaluates undeclared vars as undefined (falsy) — hard blocks never fired.
        // PUT correctly declares these; now matching for CALL symmetry.
        var p2SpreadSevere   = scoreSpreadCall   <= -2; // mirrors PUT p2PSpreadSevere
        var p2PremJumpSevere = scorePremJumpCall <= -2; // mirrors PUT p2PPremJumpSevere

        if(!p2DtOk){
          p2Block = 'EARLY CALL blocked — RSI_P2 requires TREND/GAP_TREND day'+
                    ' (or EXPIRY+vol). Current: '+dt2+
                    ' | P2 is high-risk without day-type confirmation';
        } else if(!p2AdxOk){
          p2Block = 'EARLY CALL blocked — RSI_P2 requires ADX ≥20 (current: '+
                    (adxVal?adxVal.toFixed(1):'--')+')'+
                    ' | Weak ADX + unconfirmed EMA = whipsaw risk ['+dt2+']';
        } else if(p2SpreadSevere){
          p2Block = 'EARLY CALL blocked — RSI_P2 severe spread risk (score: '+scoreSpreadCall+') ['+dt2+']';
        } else if(p2PremJumpSevere){
          p2Block = 'EARLY CALL blocked — RSI_P2 severe premium jump (score: '+scorePremJumpCall+') ['+dt2+']';
        }
        var minScoreP2  = getBehaviorRequiredScore(dt2, 'RSI_P2', getModeAdjustments('RSI_P2', mode).threshold + 0.5);
        var p2SoftPenalty = 0;
        var gapLimit = (dt2 === 'TREND_DAY' || dt2 === 'GAP_TREND_DAY') ? 0.25 : 0.15;
        if(!p2VolOk) p2SoftPenalty -= 1.0;
        if(emaGapPct !== null && emaGapPct >= gapLimit) p2SoftPenalty -= 1.0;
        var entryScoreP2 = scoreVwapCall + scoreSqueeze + scoreVol + scoreAdx
                         + scoreHTF + scoreFlowCall
                         + scoreSpreadCall + scorePremJumpCall + nearDayHighPenalty + p2SoftPenalty;
        
        var modeLabel = mode === 'OPENING' ? '[🚀OPEN]' : 
                        mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';
        var entryScoreP2Adj = entryScoreP2 + getBehaviorScoreBoost(dt2, 'RSI_P2');
        var scoreBreakdownP2 =
          'VWAP:'+(scoreVwapCall>0?'+'+scoreVwapCall:'0')+
          ' SQZ:'+(scoreSqueeze>0?'+'+scoreSqueeze:'0')+
          ' VOL:'+(scoreVol.toFixed(1)!=='0.0'?'+'+scoreVol.toFixed(1):'0')+
          ' ADX:'+(scoreAdx.toFixed(1)!=='0.0'?'+'+scoreAdx.toFixed(1):'0')+
          (scoreHTF!==0?' HTF:'+(scoreHTF>0?'+'+scoreHTF.toFixed(1):scoreHTF.toFixed(1)):'')+
          (scoreFlowCall!==0?' FLOW:'+(scoreFlowCall>0?'+'+scoreFlowCall.toFixed(1):scoreFlowCall.toFixed(1)):'')+
          (!p2VolOk?' VOL_SOFT:-1':'')+
          (emaGapPct!==null?' GAP:'+(emaGapPct<gapLimit?'+0':'-1'):'')+
          (scoreSpreadCall<0?' SPR:'+scoreSpreadCall:'')+
          (scorePremJumpCall<0?' JMP:'+scorePremJumpCall:'')+
          (nearDayHighPenalty<0?' NDH:'+nearDayHighPenalty:'')+
          ' BOOST:'+(getBehaviorScoreBoost(dt2, 'RSI_P2') ? '+'+getBehaviorScoreBoost(dt2, 'RSI_P2').toFixed(1) : '0')+
          ' = '+entryScoreP2Adj.toFixed(1)+'/'+minScoreP2+' req';
        var p2Allow = shouldAllowBorderlineEntry(entryScoreP2Adj, minScoreP2, {strongVolume:volSpike, emaAligned:emaBullCross, persistence:freshHigherHigh});
        if(!p2Allow.allow){
          p2Block = 'EARLY CALL skipped — entry score '+entryScoreP2Adj.toFixed(1)+' < '+minScoreP2+' '+modeLabel+' ['+dt2+']'+
                    ' | '+scoreBreakdownP2;
        }
        var p2HalfLots = p2Allow.allow && p2Allow.small;
        if(mode === 'STRUCTURED' && !p2Block){
          addLog('fno','⚠️ RSI_P2 STRUCTURED - TRACK PERFORMANCE | Score:'+entryScoreP2Adj.toFixed(1)+'/'+minScoreP2+(p2HalfLots?' | SMALL SIZE':''));
        }
        if(p2Block){
          reason = p2Block;
        } else {
          // 4-PHASE WARMUP: Check if RSI_P2 entry is allowed
          if(typeof FourPhaseWarmup !== 'undefined'){
            var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
            if(!FourPhaseWarmup.isEntryTypeAllowed('RSI_P2', entryScoreP2)){
              reason = '⛔ Phase filter: RSI_P2 blocked in Phase '+FourPhaseWarmup.getCurrentPhase(liveCount)+' | Score:'+entryScoreP2.toFixed(1);
            } else {
              rawSig='CALL'; conf=Math.min(Math.round(r9)-5, 57); S.fnoEntrySrc='RSI_P2';
              reason='[RSI EARLY] 🟢 EMA BULL CROSS (EMA9 '+e9+' crossed EMA20 '+e20+')'+
                ' | Gap:'+(emaGapPct!==null?emaGapPct.toFixed(3):'--')+'%'+
                ' | Vol:'+volRatio.toFixed(1)+'×'+
                ' | RSI:'+r9+' | Price>VWAP | Broke H:₹'+prevCdlHigh.toFixed(0)+
                ' | Score:'+entryScoreP2Adj.toFixed(1)+'/'+minScoreP2+' ['+scoreBreakdownP2+']'+
              (p2HalfLots ? ' | BORDERLINE SMALL SIZE' : '')+
                ' | DayType:'+dt2+' | EARLY ENTRY';
              addLog('fno','⚡ EARLY CALL — EMA bull cross | Score:'+entryScoreP2Adj.toFixed(1)+'/'+minScoreP2+' | '+scoreBreakdownP2+' | '+dt2+(p2HalfLots?' | SMALL SIZE':''));
            }
          } else {
            rawSig='CALL'; conf=Math.min(Math.round(r9)-5, 57); S.fnoEntrySrc='RSI_P2';
            reason='[RSI EARLY] 🟢 EMA BULL CROSS (EMA9 '+e9+' crossed EMA20 '+e20+')'+
              ' | Gap:'+(emaGapPct!==null?emaGapPct.toFixed(3):'--')+'%'+
              ' | Vol:'+volRatio.toFixed(1)+'×'+
              ' | RSI:'+r9+' | Price>VWAP | Broke H:₹'+prevCdlHigh.toFixed(0)+
              ' | Score:'+entryScoreP2Adj.toFixed(1)+'/'+minScoreP2+' ['+scoreBreakdownP2+']'+
              (p2HalfLots ? ' | BORDERLINE SMALL SIZE' : '')+
              ' | DayType:'+dt2+' | EARLY ENTRY';
            addLog('fno','⚡ EARLY CALL — EMA bull cross | Score:'+entryScoreP2Adj.toFixed(1)+'/'+minScoreP2+' | '+scoreBreakdownP2+' | '+dt2+(p2HalfLots?' | SMALL SIZE':''));
          }
        }
        } // end else(!_dynDisableP2)

      } else {
        // ── PATH 3: EMA9 < EMA20, no qualifying cross — skip ─────
        reason = emaSkipCall && !emaBullCross
          ? 'RSI CALL skipped — EMA9('+e9+')<EMA20('+e20+') downtrend, no bull cross yet'+(emaGapNarrow?' (gap narrowing '+emaGapNow.toFixed(1)+'pts)':'')
          : emaSkipCall && emaBullCross && !freshHigherHigh
            ? 'RSI CALL skipped — EMA bull cross but no fresh higher high'
            : 'RSI CALL skipped — EMA conditions not met';
      }

    } else if(r9prevForCall<55&&r9>=55&&!aboveVwap){
      reason='RSI CALL skipped — price below VWAP';
    } else if(r9prevForCall<55&&r9>=55&&candleRising===false){
      reason=((S.dayType==='SIDEWAYS_DAY'||S.dayType==='FAKE_BREAKOUT_DAY'||S.dayType==='RANGE_BOUND') ? 'RSI CALL range-watch — candle fading; wait for lower-edge reclaim / stronger mean-reversion follow-through' : 'RSI CALL soft-block — candle falling (score penalty, waiting for better follow-through)');
    } else if(r9prevForCall<55&&r9>=55&&!breaksPrevHigh){
      // Path 1b — EARLY: no prevHigh break, but trend day + EMA + VWAP + score → half lots
      // On non-trend days this remains a block — prevHigh is required for protection.
      // Issue 1 fix: require the live candle to be bullish with body >= 60% of its range.
      // Without prevH break we need the candle itself to confirm direction — a doji or
      // bearish candle body at the RSI cross point means we are buying into uncertainty.
      // candleRange computed inline here — the candleRange var is declared later in the BB block.
      var _earlyRange = curCdl ? (curCdl.h - curCdl.l) : 0;
      var _earlyBody  = curCdl ? (curCdl.c - curCdl.o) : 0;  // positive = bullish
      var _earlyBullBodyOk = _earlyRange > 0 && (_earlyBody / _earlyRange) >= 0.60 && _earlyBody > 0;
      if(rawSig === 'HOLD' && isTrendDayCall && emaCallOk && (volBuild || neutralBullBias) && _earlyBullBodyOk){
        var dtE = S.dayType;
        
        // Mode-based adjustments
        var modeAdj = getModeAdjustments('RSI_P1_EARLY', mode);
        var earlyScoreAdj = entryScoreCall + modeAdj.bonus;  // Apply -1 penalty in STRUCTURED
        var minScoreEarly = modeAdj.threshold;
        var modeLabel = mode === 'OPENING' ? '[🚀OPEN]' : 
                        mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';
        
        var scoreBreakdownEarly =
          'EMA:'+(scoreEmaCall>0?'+'+scoreEmaCall:'0')+
          ' VWAP:'+(scoreVwapCall>0?'+'+scoreVwapCall:'0')+
          ' VOL:'+(scoreVol.toFixed(1)!=='0.0'?'+'+scoreVol.toFixed(1):'0')+
          ' ADX:'+(scoreAdx.toFixed(1)!=='0.0'?'+'+scoreAdx.toFixed(1):'0')+
          ' SQZ:'+(scoreSqueeze>0?'+'+scoreSqueeze:'0')+
          (scoreHTF!==0?' HTF:'+(scoreHTF>0?'+'+scoreHTF.toFixed(1):scoreHTF.toFixed(1)):'')+
          (scoreFlowCall!==0?' FLOW:'+(scoreFlowCall>0?'+'+scoreFlowCall.toFixed(1):scoreFlowCall.toFixed(1)):'')+
          (modeAdj.bonus!==0?' EARLY:'+(modeAdj.bonus>0?'+'+modeAdj.bonus.toFixed(1):modeAdj.bonus.toFixed(1)):'')+
          (scoreSpreadCall<0?' SPR:'+scoreSpreadCall:'')+
          (scorePremJumpCall<0?' JMP:'+scorePremJumpCall:'')+
          (nearDayHighPenalty<0?' NDH:'+nearDayHighPenalty:'')+
          ' = '+earlyScoreAdj.toFixed(1)+'/'+minScoreEarly+' req';
        if(earlyScoreAdj >= minScoreEarly){
          // Q3: block after decay — aggressive pre-confirmation entry disabled
          if(S._smartDisableP1Early){
            reason='P1 EARLY CALL blocked — aggressive entries disabled after day-type decay';
          } else {
            // 4-PHASE WARMUP: Check if RSI_P1_EARLY entry is allowed
            if(typeof FourPhaseWarmup !== 'undefined'){
              var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
              if(!FourPhaseWarmup.isEntryTypeAllowed('RSI_P1_EARLY', earlyScoreAdj)){
                reason = '⛔ Phase filter: RSI_P1_EARLY blocked in Phase '+FourPhaseWarmup.getCurrentPhase(liveCount)+' | Score:'+earlyScoreAdj.toFixed(1);
              } else {
                if(regimeBiasNow === 'BEARISH'){
                  rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                  reason='RSI v2 block — early CALL not allowed in bearish regime';
                } else if(rsiV2 && rsiV2.family === 'RSI_PULLBACK_CALL'){
                  rawSig='CALL'; conf=Math.round(r9)-5; S.fnoEntrySrc='RSI_PULLBACK_CALL_EARLY';
                  reason='[RSI_PULLBACK_CALL_EARLY] '+rsiV2.reason;
                } else {
                  rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                  reason='RSI v2 hold — early CALL lacks bullish pullback confirmation';
                }
                S._p1EarlyScalePending = true;
                S._p1EarlyEntryCandle  = S.candles.length;
                reason='[RSI EARLY TREND] '+modeLabel+' | Crossed 55 ('+r9+') | EMA9('+e9+')>EMA20('+e20+')'+
                  ' | Price>VWAP | No prevH break yet — HALF LOTS'+
                  ' | Score:'+earlyScoreAdj.toFixed(1)+'/'+minScoreEarly+' ['+scoreBreakdownEarly+']'+
                  ' | DayType:'+dtE+' | Add-lot check in 1 candle';
                logSignalOncePerCandle('fno','P1_EARLY_CALL','⚡ P1 EARLY TREND CALL '+modeLabel+' — half lots, no prevH break | Score:'+earlyScoreAdj.toFixed(1)+'/'+minScoreEarly+' | '+dtE);
              }
            } else {
              if(regimeBiasNow === 'BEARISH'){
                  rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                  reason='RSI v2 block — early CALL not allowed in bearish regime';
                } else if(rsiV2 && rsiV2.family === 'RSI_PULLBACK_CALL'){
                  rawSig='CALL'; conf=Math.round(r9)-5; S.fnoEntrySrc='RSI_PULLBACK_CALL_EARLY';
                  reason='[RSI_PULLBACK_CALL_EARLY] '+rsiV2.reason;
                } else {
                  rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
                  reason='RSI v2 hold — early CALL lacks bullish pullback confirmation';
                }
              S._p1EarlyScalePending = true;
              S._p1EarlyEntryCandle  = S.candles.length;
              reason='[RSI EARLY TREND] '+modeLabel+' | Crossed 55 ('+r9+') | EMA9('+e9+')>EMA20('+e20+')'+
                ' | Price>VWAP | No prevH break yet — HALF LOTS'+
                ' | Score:'+earlyScoreAdj.toFixed(1)+'/'+minScoreEarly+' ['+scoreBreakdownEarly+']'+
                ' | DayType:'+dtE+' | Add-lot check in 1 candle';
              logSignalOncePerCandle('fno','P1_EARLY_CALL','⚡ P1 EARLY TREND CALL '+modeLabel+' — half lots, no prevH break | Score:'+earlyScoreAdj.toFixed(1)+'/'+minScoreEarly+' | '+dtE);
            }
          }
        } else {
          reason='RSI CALL skipped — no prevH break + score '+earlyScoreAdj.toFixed(1)+' < '+minScoreEarly+
                 ' '+modeLabel+' ['+dtE+'] | '+scoreBreakdownEarly;
        }
      } else {
        reason='RSI CALL soft-block — did not break prev candle high ₹'+(prevCdlHigh?prevCdlHigh.toFixed(0):'--')+
               ' (close ₹'+curClose.toFixed(0)+')'+(isTrendDayCall?' [trend day, waiting for structure]':' [non-trend day — breakout not mandatory, but score still weak]');
      }
    } else if(r9prevForCall<55&&r9>63){
      // RSI-cross entries only — if RSI jumped from <55 to >63 in one tick,
      // the crossover is already extended. Too late for a clean RSI_P1/P2 entry.
      // This does NOT apply to BB entries (handled separately in Strategy B).
      reason='RSI '+r9+'>63 — CALL cross entry too late (extended jump)';
    }


// ══════════════════════════════════════════════════════════════════════
// TREND CONTINUATION CALL PATH (CLEAN)
// Guard: skip entirely when a position is already open.
// Without this, contCallBlocked leaks into reason and corrupts the
// status display every tick while holding a CALL or PUT position.
// ══════════════════════════════════════════════════════════════════════
if(rawSig === 'HOLD' && !S.fnoPos){
  // Directional coherence gate: if EMA is bearish AND price below VWAP, skip CALL CONT.
  // Directional alignment gate at SOURCE:
  // Continuation candidates should only be generated on the EMA-aligned side.
  // Earlier builds still created CALL candidates in bearish/flat EMA context and
  // relied on permission to kill them later, which flooded exportCandidates() with
  // EMA_SIDE_MISMATCH blocks and prevented the tiered plan from engaging.
  // Keep RSI regime handling inside permission/quality; direction itself must be
  // valid before we even create the continuation candidate.
  var _skipCallCont = !emaBull;
  if(_skipCallCont){
    logSignalOncePerCandle('warn','CONT_CALL_SIDE_ALIGN','⏭ CONT CALL skipped — EMA side not bullish (source alignment guard)');
  }
  var _sidewaysCallRoute = getSidewaysContinuationDecision('CALL', { dayType:S.dayType, ltp:curClose, vwap:vw, ema9:e9, ema20:e20, r9:r9, bb:bb, curCdl:curCdl });
  if(!_skipCallCont && _sidewaysCallRoute && _sidewaysCallRoute.suppress){
    _skipCallCont = true;
    logSignalOncePerCandle('warn', _sidewaysCallRoute.code || 'SIDEWAYS_CONT_CALL', _sidewaysCallRoute.reason || '⏭ SIDEWAYS route — CALL continuation suppressed');
  }
  // RSI extreme ceiling: block CALL CONT when RSI is deeply overbought (> 72).
  // At RSI > 72 the dominant risk is mean-reversion, not continuation.
  if(!_skipCallCont && r9 !== null && r9 > 72){
    _skipCallCont = true;
    logSignalOncePerCandle('warn','CONT_CALL_RSI_CEIL','⚠ CONT CALL skipped — RSI '+r9.toFixed(1)+' > 72 (extreme overbought, pullback risk > continuation)');
  }
  if(!_skipCallCont){
  var contCallBlocked = null;
  // Compute a fresh RSI mode for the continuation path — do NOT rely on stale
  // S._adaptiveRsiMode which is only updated when RSI_P1 fires. If day-type
  // transitioned SIDEWAYS→TREND_DAY after the last RSI_P1, _adaptiveRsiMode stays
  // STRICT and blocks all valid TREND_CONT entries even on genuine trend moves.
  var _contAdaptiveCtxCall = {
    dayType: S.dayType, dayConfidence: S.dayConf || 0,
    liveCandles: liveCount, usableCandles: usableCount,
    candles: S.candles, rsi: r9, ema9: e9, ema9Prev: e9prev||e9, ema20: e20
  };
  if(typeof AdaptiveRsi !== 'undefined') AdaptiveRsi.getThresholds(_contAdaptiveCtxCall);
  var contModeCall = (typeof AdaptiveRsi !== 'undefined' && AdaptiveRsi.session && AdaptiveRsi.session.currentMode)
    ? AdaptiveRsi.session.currentMode : getContModeName();
  var distFromE9PctCallLocal = (e9 && curClose) ? Math.abs((curClose - e9) / e9) * 100 : null;
  var _vwapPlausibleCall = vw && curClose && Math.abs((curClose - vw) / vw) < 0.15;
  var distFromVwapPctCallLocal = _vwapPlausibleCall ? Math.abs((curClose - vw) / vw) * 100 : null;
  var pullbackRejectedCallLocal = !!(curCdl && e9 && curCdl.l <= e9 * 1.0015 && curCdl.c > e9 && curCdl.c > curCdl.l);
  var higherLowFormedLocal = !!(prevCdl && curCdl && curCdl.l >= prevCdl.l);
  // Fix: strongBullPersistenceLocal — raised RSI floor from 60→63 (60-62 is still near neutral,
  // not genuine momentum), and added r9 <= r9prev+1 (RSI must have stopped accelerating —
  // if RSI is still climbing tick-over-tick we are at peak, not confirming continuation).
  // This prevents persistence from granting a TREND_CONT entry when RSI is actively running up.
  var _rsiStabilised = (r9prev !== null && r9 <= r9prev + 1.0); // RSI not still accelerating
  var strongBullPersistenceLocal = !!(trendRegimeCall && emaBull && r9 >= 63 && r9 <= 66 && bullBarsRun >= 2 && candleRising !== false && _rsiStabilised);
  // isLongExhaustedLocal removed: r9>72 already kills _skipCallCont before this
  // code is reached. r9>84 condition was therefore unreachable. Replaced with false.
  var isLongExhaustedLocal = false;
  var vwapRejectedCallLocal = !!(curCdl && vw && curCdl.l <= vw * 1.0015 && curCdl.c > vw && curCdl.c > curCdl.o);
  var locationScoreCallLocal = 0;
  if(distFromE9PctCallLocal !== null){
    if(distFromE9PctCallLocal <= 0.35) locationScoreCallLocal += 0.50;
    else if(distFromE9PctCallLocal > 0.70) locationScoreCallLocal -= 0.75;
  }
  if(distFromVwapPctCallLocal !== null){
    if(distFromVwapPctCallLocal <= 0.30) locationScoreCallLocal += 0.35;
    else if(distFromVwapPctCallLocal > 0.80) locationScoreCallLocal -= 0.50;
  }
  var ctxCall = {
    direction:'CALL', dayType:S.dayType, dayConfidence:S.dayConf || 0, trendRegime:trendRegimeCall, emaBull:emaBull, emaBear:emaBear,
    emaFlat:emaFlat,  // flatness guard — blocks TREND_CONT when EMAs are oscillating not trending
    rsiRegime:getRsiDirectionalRegime(r9),
    aboveVwap:aboveVwap, belowVwap:belowVwap, persistence:strongBullPersistenceLocal,
    rsiMode:contModeCall, r9:r9, extended:isLongExhaustedLocal,
    distFromE9Pct:distFromE9PctCallLocal, distFromVwapPct:distFromVwapPctCallLocal, locationScore:locationScoreCallLocal,
    pullbackRejected:pullbackRejectedCallLocal, vwapRejected:vwapRejectedCallLocal,
    candleAligned:candleRising !== false, structureGood:higherLowFormedLocal,
    barsRun:bullBarsRun, nearDayExtreme:nearDayHigh,
    squeezeBlocked:bbSqueeze, positionOpen:!!S.fnoPos, sideLocked:callSideLocked,
    badSpread:scoreSpreadCall < 0, badPremiumJump:scorePremJumpCall < 0, badPremium:false
  };
  var permCall = getContPermission(ctxCall);
  var safetyCall = getContSafetyBlock(ctxCall);
  var qualityCall = scoreContQuality(ctxCall);
  var totalCall = +(qualityCall.total + scoreContTimingPenalty(ctxCall) + (permCall.penalty||0)).toFixed(2);
  var reqCall = getContThresholds(S.dayType, contModeCall);
  S._lastPermissionAudit = {
    side: 'CALL',
    source: 'TREND_CONT_CALL',
    permissionScore: permCall.permissionScore,
    permissionThreshold: permCall.permissionThreshold,
    thresholdPassed: !!permCall.thresholdPassed,
    blockedByHardRule: !!permCall.blockedByHardRule,
    hardRuleFlags: [permCall.trendOk ? '' : 'TREND', permCall.sideOk ? '' : 'EMA_SIDE_MISMATCH', permCall.modeOk ? '' : 'STRICT_MODE', permCall.extended ? 'EXTENDED' : '', permCall.extremeDistBlock ? 'VWAP_DIST_EXTREME' : ''].filter(Boolean).join('|') || '--',
    supportFlags: (permCall.supportFlags || []).join('|') || '--',
    supportCount: permCall.supportCount,
    shapeCount: permCall.shapeCount,
    regimeState: permCall.regimeState || '--',
    regimeSupport: permCall.regimeSupport ? 1 : 0,
    vwapSupport: permCall.vwapSupport ? 1 : 0,
    timingSupport: permCall.timingSupport ? 1 : 0,
    candleSupport: permCall.candleSupport ? 1 : 0,
    structureSupport: permCall.structureSupport ? 1 : 0,
    hardVwapOk: permCall.hardVwapOk ? 1 : 0,
    persistenceOk: permCall.persistenceOk ? 1 : 0,
    continuationOverrideOk: permCall.continuationOverrideOk ? 1 : 0,
    penalty: +(permCall.penalty || 0).toFixed(2),
    qualityScore: +(qualityCall.total || 0).toFixed(2),
    finalScore: totalCall,
    adaptiveThreshold: reqCall && Number.isFinite(reqCall.base) ? +reqCall.base.toFixed(2) : '--',
    failReasons: permCall.reasonText || 'OK'
  };
  var adaptiveCall = getAdaptiveContThreshold(ctxCall, reqCall, totalCall);
  var qualityGateCall = getContinuationQualityGate(ctxCall, qualityCall, totalCall, adaptiveCall);
  var contFreshnessCall = computeContinuationFreshness('CALL', { ltp:S.ltp, vwap:vw, r9:r9, prevCdl:prevCdl, curCdl:curCdl, allCandles:allCandles }, {
    opportunityType: (strongBullPersistenceLocal || pullbackRejectedCallLocal || vwapRejectedCallLocal) ? 'PULLBACK_RESUME' : 'IGNITION',
    reclaimActive: !!(pullbackRejectedCallLocal || vwapRejectedCallLocal),
    reclaimStrength: pullbackRejectedCallLocal ? 'ACCEPTABLE' : '',
    maturityPhase: (r9 >= 67 ? 'LATE' : 'MID'),
    exhaustionScore: isLongExhaustedLocal ? 1.4 : 0,
    lateEntry: !!(r9 >= 67 || ctxCall.nearDayExtreme),
    barsRun: bullBarsRun
  });
  // Issue 4 fix: RSI ceiling unified at 66 for baseReentryCall.
  // Previously 68 here vs 68 in the override path, while adaptiveCall.allow had no
  // independent ceiling and could fire through permCall.allow at RSI 67-71 (only
  // blocked at 72 by _skipCallCont). At RSI 67-71 the option premium is already
  // elevated and the risk-reward for a new CALL entry is poor.
  // Ceiling 66: still captures trend momentum (55-66 is the sweet spot) while
  // blocking the last 5-6 RSI points before exhaustion territory (>66 → mean-reversion risk).
  var baseReentryCall = !!(trendRegimeCall && getRsiDirectionalRegime(r9) === 'BULL' && emaBull && !isLongExhaustedLocal && contModeCall !== 'STRICT' && (!bbSqueeze || permCall.relaxSqueeze) && !callSideLocked && !S.fnoPos && (curCdl && prevCdl && curCdl.c > curCdl.o) && aboveVwap && r9 >= 55 && r9 <= 66);
  // ── BANKNIFTY hard VWAP gate ──────────────────────────────────────────────
  // On BANKNIFTY, VWAP_SOFT permission (price below VWAP for a CALL, or above
  // VWAP for a PUT) has produced 100% of documented losses. BANKNIFTY's average
  // 162pt candle range means a 0.3% VWAP deviation is already 156pts extended
  // against the trade — far larger than the same percentage on NIFTY.
  // Require price to be genuinely above VWAP for CALL entries on BANKNIFTY.
  // This does not affect NIFTY or any other soft permission pathway.
  if(permCall.allow && !permCall.hardVwapOk && S.index === 'BANKNIFTY'){
    permCall.allow = false;
    permCall.reasons.push('BANKNIFTY_VWAP_HARD_REQUIRED');
    permCall.reasonText = (permCall.reasonText || '') + ',BANKNIFTY_VWAP_HARD_REQUIRED';
  }
  if(!S._dynAllowContinuation){
    contCallBlocked = null;
  } else if(S._smartDisableTrendCont){
    // Day type decayed — regime classification unreliable. Block until re-established.
    contCallBlocked = 'TREND CONT CALL blocked — day type decayed (regime unreliable)';
    logSignalOncePerCandle('warn','DECAY_BLOCK_CALL','⏸ TREND_CONT CALL blocked — day type decay active');
  } else if(S._gapDayContBlockCall){
    contCallBlocked = 'TREND CONT CALL blocked — gap-up day, chasing direction (opening RSI '+S._gapDayOpenRsi+'). CONT PUT open.';
    logSignalOncePerCandle('warn','GAP_DAY_CONT_BLOCK_CALL','⛔ Gap-up day: CONT CALL suppressed. Reversal PUT entries remain active.');
  } else if(S.isDemo && (!S.token || S.token === 'DEMO') && typeof S._newCandlesSinceRestore === 'number' && S._newCandlesSinceRestore < (S._warmupCandlesRequired || 3)){
    var _wReqC = S._warmupCandlesRequired || 3;
    contCallBlocked = 'Demo warmup — '+S._newCandlesSinceRestore+'/'+_wReqC+' new candles (CONT locked until indicators reflect current session)';
    logSignalOncePerCandle('warn','DEMO_WARMUP_CALL','⏳ CONT CALL blocked — demo warmup '+S._newCandlesSinceRestore+'/'+_wReqC+' candles');
  } else if(getBehaviorSetupPlan(S.dayType).blocked.indexOf('TREND_CONT') > -1){
    contCallBlocked = 'TREND CONT CALL blocked — behavior policy ['+(S.dayType||'UNKNOWN')+'] prefers '+getBehaviorSetupPlan(S.dayType).preferred.join(',');
    logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'CALL', source:'TREND_CONT_CALL', family:'TREND_CONT', stage:'SETUP', decision:'BLOCKED_BEHAVIOR_POLICY', score:totalCall, threshold:reqCall.base, reason:contCallBlocked, planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityCall.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxCall)||0).toFixed(2), perm:+(permCall.penalty||0).toFixed(2)} });
  } else if(contFreshnessCall.block){
    contCallBlocked = 'TREND CONT CALL blocked — '+contFreshnessCall.blockReason+' ('+contFreshnessCall.reason+')';
    logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'CALL', source:'TREND_CONT_CALL', family:'TREND_CONT', stage:'SETUP', decision:'BLOCKED_FRESHNESS', score:totalCall + contFreshnessCall.scoreAdj, threshold:reqCall.base, reason:contCallBlocked, planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityCall.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxCall)||0).toFixed(2), perm:+(permCall.penalty||0).toFixed(2)} });
  } else if(!permCall.allow && !baseReentryCall){
    // Dynamic override threshold — scales with VWAP distance.
    // dist ≤ 0.80%: permissive (base-1.0) — near equilibrium, fine to override
    // dist 0.80-1.20%: moderate (base-0.5) — slightly extended, need decent signal
    // dist 1.20-1.65%: strict (base+0.5) — extended, need strong signal
    // dist > 1.65%: blocked — too far from VWAP, permission system is correct
    var _distCall = distFromVwapPctCallLocal !== null ? distFromVwapPctCallLocal : 0;
    var _overrideThreshCall;
    if(_distCall > 1.65){
      _overrideThreshCall = null;
    } else if(_distCall > 1.20){
      _overrideThreshCall = reqCall.base + 0.25;
    } else if(_distCall > 0.80){
      _overrideThreshCall = reqCall.base - 0.75;
    } else {
      _overrideThreshCall = reqCall.base - 1.15;
    }
    // Selling candle guard for CALL override (symmetric to PUT recovery guard):
    // Block if the last CLOSED candle is a selling (bear) candle with body > 0.25%
    // of its open, or if the forming candle's live low is already > 0.25% below open.
    var _callSellBodyPct = (prevCdl && prevCdl.o > 0)
      ? (prevCdl.o - prevCdl.c) / prevCdl.o * 100 : 0;
    var _callLiveBodyPct = (curCdl && curCdl.o > 0)
      ? (curCdl.o - curCdl.l) / curCdl.o * 100 : 0;
    var _callSellingBlocked = (_callSellBodyPct > 0.25) || (_callLiveBodyPct > 0.25);
    var finalCallOverride = _overrideThreshCall !== null && !_callSellingBlocked && S.dayType !== 'FAKE_BREAKOUT_DAY' && !!( // v68.5 A2
      trendRegimeCall &&
      emaBull &&
      !isLongExhaustedLocal &&
      (!bbSqueeze || permCall.relaxSqueeze) &&
      !putSideLocked &&
      !S.fnoPos &&
      qualityGateCall.allow &&
      r9 >= 32 && r9 <= 66 &&
      totalCall >= _overrideThreshCall
    );
    if(_callSellingBlocked && _overrideThreshCall !== null && totalCall >= _overrideThreshCall){
      logSignalOncePerCandle('warn','CALL_SELL_BLOCK',
        '⛔ CALL override blocked — selling candle (prevBody:'+_callSellBodyPct.toFixed(2)+'% liveBody:'+_callLiveBodyPct.toFixed(2)+'%) > 0.25% threshold');
    }
    if(HIGH_WR_MODE){
      finalCallOverride = false;
    }
    if(finalCallOverride){
      permCall.allow = true;
      permCall.soft = true;
      permCall.finalOverrideOk = true;
      permCall.reasonText = (permCall.reasonText || 'UNKNOWN') + ',FINAL_CONT_OVERRIDE';
      logSignalOncePerCandle('fno','SOFT_CONT_CALL','⚡ SOFT CONTINUATION ENTRY CALL (override) | ' + (permCall.reasonText||'UNKNOWN'));
    } else {
      contCallBlocked = 'TREND CONT CALL blocked — market permission failed ['+(permCall.reasonText||'UNKNOWN')+']';
    }
  } else if(safetyCall){
    contCallBlocked = 'TREND CONT CALL blocked — '+safetyCall;
  } else if(!qualityGateCall.allow){
    contCallBlocked = 'TREND CONT CALL blocked — quality filter ['+(qualityGateCall.reasonText||'UNKNOWN')+'] | '+qualityCall.parts;
  } else {
    var entryPlanCall = getContinuationEntryPlan(ctxCall, permCall, qualityGateCall, adaptiveCall, totalCall, { req:reqCall });
    if(entryPlanCall.allow){
      rawSig = 'CALL';
      var adaptiveCallEntry = !!entryPlanCall.adaptiveEntry;
      S._entryTier = entryPlanCall.tier;
      S._p1EarlyScalePending = (S._entryTier !== 'PREMIUM');
      S._p1EarlyEntryCandle = S.candles.length;
      // v68.8: sliding-window seed-dominant gate — block TREND_CONT during seed-heavy phase
      var _liveBars68 = (S.candles||[]).filter(function(c){return !c.historical;}).length;
      var _gap68 = Math.abs((window.WarmupState && WarmupState.gapPercentage)||0);
      if (_liveBars68 <= 6) {
        addLog('warn','🪟 TREND_CONT_CALL blocked: seed-dominant phase (live='+_liveBars68+'/7)');
        return;
      }
      if (_gap68 > 0.8) {
        addLog('warn','🪟 TREND_CONT_CALL blocked: gap '+_gap68.toFixed(2)+'% >0.8% — seed discarded, cold-start');
        return;
      }
      S.fnoEntrySrc = 'TREND_CONT_CALL';
      S._entryIntelMeta = {
        source:'TREND_CONT_CALL', tier:S._entryTier, qualityTotal:qualityCall.total,
        chaseRisk:qualityCall.chaseRisk, dayConf:S.dayConf||0, earlyEntry:(S._entryTier === 'AGGRESSIVE'),
        mode:contModeCall, direction:'CALL', qualityGate:qualityGateCall.reasonText||'OK', entryPlan:entryPlanCall.reason||'STANDARD'
      };
      conf = Math.min(92, Math.max(58, Math.round(r9)));
      reason = '[TREND CONT CALL '+S._entryTier+((adaptiveCallEntry) ? ' ADAPTIVE' : '')+'] | Plan:'+(entryPlanCall.reason||'STANDARD')+' | RSI:'+r9.toFixed(1)+' | Mode:'+contModeCall+' | Score:'+totalCall.toFixed(2)+' | Req:'+JSON.stringify(reqCall)+' | EffBase:'+adaptiveCall.base.toFixed(2)+' | ScoreDeficitRaw:'+adaptiveCall.rawDeficit.toFixed(2)+' | ScoreDeficitEff:'+adaptiveCall.deficitBase.toFixed(2)+((adaptiveCallEntry) ? ' | AdaptiveAdj:'+adaptiveCall.adjustment.toFixed(2)+' ['+adaptiveCall.parts+']' : '')+((permCall.softVwapTrendOk || permCall.vwapNearOk || permCall.vwapStretchOk) ? ' | VWAP_SOFT' : '')+((permCall.continuationOverrideOk || permCall.finalOverrideOk) ? ' | CONT_MODE_OVERRIDE' : '')+((permCall.softCandleOk) ? ' | CANDLE_SOFT' : '')+((permCall.softStructureOk) ? ' | STRUCT_SOFT' : '')+((qualityGateCall.reasonText && qualityGateCall.reasonText !== 'OK') ? ' | QF:'+qualityGateCall.reasonText : '')+' | PermScore:'+(permCall.permissionScore!==undefined?permCall.permissionScore.toFixed(2):'--')+'/'+(permCall.permissionThreshold!==undefined?permCall.permissionThreshold.toFixed(2):'--')+' | '+qualityCall.parts;
      logCont('CALL','PERMISSION | ALLOW:'+permCall.allow+' soft:'+permCall.softRetraceOk+' trendSoft:'+permCall.softTrendOk+' | MODE:'+contModeCall+' | dVW:'+(distFromVwapPctCallLocal!==null?distFromVwapPctCallLocal.toFixed(2):'--')+' | pScore:'+(permCall.permissionScore!==undefined?permCall.permissionScore.toFixed(2):'--')+'/'+(permCall.permissionThreshold!==undefined?permCall.permissionThreshold.toFixed(2):'--')+' | fail:'+(permCall.reasonText||'OK'));
      logCont('CALL','QUALITY | total:'+totalCall.toFixed(2)+' | effBase:'+adaptiveCall.base.toFixed(2)+' | rawDef:'+adaptiveCall.rawDeficit.toFixed(2)+' | effDef:'+adaptiveCall.deficitBase.toFixed(2)+' | adj:'+adaptiveCall.adjustment.toFixed(2)+' | gate:'+(qualityGateCall.reasonText||'OK')+' | '+qualityCall.parts + ((permCall.softVwapTrendOk || permCall.vwapNearOk || permCall.vwapStretchOk) ? ' | VWAP_SOFT_PERMISSION' : '') + ((permCall.continuationOverrideOk || permCall.finalOverrideOk) ? ' | CONT_MODE_OVERRIDE' : '') + (permCall.softCandleOk ? ' | CANDLE_SOFT_PERMISSION' : '') + (permCall.softStructureOk ? ' | STRUCT_SOFT_PERMISSION' : '') + ((adaptiveCallEntry) ? ' | ADAPTIVE_THRESHOLD ['+adaptiveCall.parts+']' : ''));
      logCont('CALL','✅ '+S._entryTier+((adaptiveCallEntry) ? ' ADAPTIVE_THRESHOLD' : '')+' ENTRY');
      logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'CALL', source:S.fnoEntrySrc||'TREND_CONT_CALL', family:'TREND_CONT', stage:'SETUP', decision:'SELECTED', score:+(totalCall + (contFreshnessCall.scoreAdj||0)).toFixed(2), threshold:adaptiveCall.base, reason:reason||'', planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityCall.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxCall)||0).toFixed(2), perm:+(permCall.penalty||0).toFixed(2)} });
    } else {
      contCallBlocked = 'TREND CONT CALL blocked — tier plan '+(entryPlanCall.reason||'SKIP')+' | score '+totalCall.toFixed(2)+' < effBase '+adaptiveCall.base.toFixed(2)+' (raw '+reqCall.base.toFixed(2)+') | ScoreDeficitRaw:'+adaptiveCall.rawDeficit.toFixed(2)+' | ScoreDeficitEff:'+adaptiveCall.deficitBase.toFixed(2)+' | '+qualityCall.parts + (adaptiveCall.nearMiss ? ' | NEAR_MISS' : '');
    }
  }
  if(rawSig === 'HOLD' && !S.fnoPos && contCallBlocked){
    if(S.trendOpp && S.trendOpp.side === 'CALL'){
      S.trendOpp.missedIgnition = true;
      S.trendOpp.lastIgnitionBlockedReason = contCallBlocked;
      if(S.trendOpp.state === 'IGNITION') S.trendOpp.state = 'ACTIVE';
    }
    var _resumeCall = tryTrendResumeLiveEntry('CALL', { ema9:e9, ema20:e20, ltp:S.ltp, vwap:vw, r9:r9, curCdl:curCdl, prevCdl:prevCdl, dayType:S.dayType, dayConf:+(S.dayConf||0) }, { qualityTotal:+(qualityCall.total||0), totalScore:+(totalCall||0), thresholdBase:+((adaptiveCall&&adaptiveCall.base)||0), r9:+(r9||0), emaAligned:!!emaBull, aboveVwap:!!aboveVwap, candleAligned:(candleRising !== false) });
    if(_resumeCall){
      rawSig = 'CALL';
      S._entryTier = _resumeCall.tier;
      S.fnoEntrySrc = _resumeCall.source;
      S._entryIntelMeta = { source:_resumeCall.source, tier:S._entryTier, qualityTotal:qualityCall.total, opportunityType:'PULLBACK_RESUME', direction:'CALL', oppState:_resumeCall.opp.state, pullbackDepthPct:_resumeCall.opp.pullbackDepthPct, exhaustionScore:_resumeCall.opp.exhaustionScore, reclaimStrength:_resumeCall.opp.reclaimStrength||'', entryType:_resumeCall.opp.entryType||'CONFIRMED', renewedBreak:!!_resumeCall.opp.renewedBreak, renewalQualified:!!_resumeCall.opp.renewalQualified, baseLate:!!_resumeCall.opp.baseLate, maturityPhase:_resumeCall.opp.maturityPhase||'MID' };
      conf = _resumeCall.conf;
      reason = '[TREND PULLBACK RESUME CALL '+S._entryTier+' '+(_resumeCall.opp.entryType||'PROBE')+'] | RSI:'+r9.toFixed(1)+' | Score:'+totalCall.toFixed(2)+' | Pullback:'+(100*_resumeCall.opp.pullbackDepthPct).toFixed(1)+'% | Exh:'+(_resumeCall.opp.exhaustionScore||0).toFixed(2);
      logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'CALL', source:S.fnoEntrySrc, family:'TREND_CONT', stage:'SETUP', decision:'SELECTED', score:+(totalCall + (contFreshnessCall.scoreAdj||0)).toFixed(2), threshold:adaptiveCall.base, reason:reason||'', planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityCall.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxCall)||0).toFixed(2), perm:+(permCall.penalty||0).toFixed(2), opportunity:'PULLBACK_RESUME', entryType:_resumeCall.opp.entryType||'PROBE', reclaimStrength:_resumeCall.opp.reclaimStrength||'', pullbackDepthPct:+(_resumeCall.opp.pullbackDepthPct||0).toFixed(4)} });
    } else {
      reason = contCallBlocked;
    }
  }
  } // end !_skipCallCont
}
// ══════════════════════════════════════════════════════════════════════
// END TREND CONTINUATION CALL PATH (CLEAN)
// ══════════════════════════════════════════════════════════════════════

    // ── Sticky confirmation rescue ────────────────────────────────
    // Problem: the 2-tick confirmation gate requires rawSig='CALL' on two consecutive
    // 3-second ticks. But RSI moves continuously — if it was 62.9 on tick 1 (valid: ≤63)
    // and ticks to 63.2 on tick 2, the r9<=63 gate fails and rawSig resets to HOLD,
    // resetting fnoSigCount.CALL to 0. The order never fires despite a clean cross.
    //
    // Fix: if fnoSigCount.CALL is already 1 (first tick confirmed) and rawSig is
    // currently HOLD only because RSI ticked slightly above 63 (up to 64),
    // but all core structure conditions still hold — complete the confirmation.
    // Upper bound 64 (not 63) = one tick of leniency; stays below the RSI≥65 entry
    // block in fnoTick which would cancel an entry at 65+ anyway.
    // This rescue only applies to RSI-path entries (fnoSigCount.CALL set by RSI path).
    if(rawSig === 'HOLD' && !S.fnoPos && (S.fnoSigCount.CALL||0) === 1 && !/^TREND_CONT_/.test(S.fnoEntrySrc||'')){
      if(r9 > 55 && r9 <= 64 && emaBull && aboveVwap && candleRising !== false){
        rawSig = 'CALL';
        reason = '[RSI] Sticky confirm — RSI '+r9.toFixed(1)+
                 ' (ticked above 63 on confirm tick, completing cross)'+
                 ' | EMA9('+e9+')>EMA20('+e20+')'+(aboveVwap?' | VWAP ✓':'');
        if(!S.fnoEntrySrc || S.fnoEntrySrc === '') S.fnoEntrySrc = ((rsiV2 && rsiV2.side === 'CALL') ? rsiV2.family : 'RSI_P1');
      }
    }
    // BB breakout: prev candle closes INSIDE upper band, current closes ABOVE it
    // This is a candle-close event — gate: only one BB signal per candle
    //
    // ── BB Squeeze → Breakout logic ───────────────────────────────
    // During squeeze (bbWidth < 0.4%): bands are coiling — wait for release.
    // On squeezeBreakout (bands just expanded from <0.4% to ≥0.4%):
    //   CALL entry requires: price closes ABOVE upper band + volSpike + emaBull
    //   This is the highest-conviction signal — energy release after compression
    // Normal BB CALL (no prior squeeze): standard rules apply
    //
    // ── Day High Proximity — selective logic ──────────────────────
    // Near day high raises the bar: BOTH volSpike AND emaBull required
    var nearDayHigh       = S.high > 0 && curCdl && curCdl.c >= S.high * 0.995;
    // ── Near day high — three-tier gating ────────────────────────
    // Tier 1 (base): vol spike + EMA bull (existing gate — minimum to even consider)
    // Tier 2 (added): fresh range expansion — candle high must EXCEED prior session high,
    //   meaning the market is MAKING a new high, not just retesting one.
    //   Near-the-high without new-high = move is mature and likely to fade.
    // Tier 3 (added): stronger score threshold (+2 above standard)
    //   Near-day-high entries have higher adverse excursion risk (reversal from highs).
    //   Score needs to be convincing, not just passing.
    // Size: near-day-high BB entries always start at half lots (reduced first-lot),
    //   with add-lot opportunity after 1 candle if structure holds and new high extends.
    var nearHighBaseOk    = nearDayHigh ? (volSpike && emaBull) : true;
    var nearHighRangeExp  = nearDayHigh
      ? (curCdl && S.high > 0 && curCdl.h > S.high)  // candle high > prior session high
      : true;
    var nearHighScoreOk   = nearDayHigh
      ? (entryScoreCall >= getEffectiveRiskSettings().minEntryScore + 2)
      : true;
    // _dynBlockNDH (FAKE_BREAKOUT/SIDEWAYS): block near-high entries completely regardless of tier checks
    var nearHighCallOk    = S._dynBlockNDH
      ? !nearDayHigh   // true only when NOT near day high (i.e. block the near-high path)
      : nearHighBaseOk && nearHighRangeExp && nearHighScoreOk;
    // _dynBBSQOnly (SIDEWAYS): block BB_NRM entries — only BB_SQ squeeze releases allowed
    // bbCallBlocked: RSI intentionally excluded (structure-driven signal)
    var bbNrmBlocked      = S._dynBBSQOnly;  // blocks Path 3 (normal BB) on sideways days
    var bbCallBlocked     = !nearHighCallOk || !freshHigherHigh;
    // BB_SQ is exempt from _dynBlockNDH — a squeeze expanding at the session high
    // IS the trade on SIDEWAYS days. _dynBlockNDH blocks mean-reversion traps near
    // the high, but BB_SQ requires confirmed band expansion + volume + structure,
    // which are stronger conditions than the NDH gate. freshHigherHigh is retained
    // to prevent re-entry after a failed CALL exit. BB_NRM still uses full bbCallBlocked.
    var bbSqCallBlocked   = !freshHigherHigh;  // NDH-exempt: only structural guard applies
    var bbAlreadyFired    = S.bbFiredThisCandle;

    // Path 1: Squeeze just released — highest priority BB CALL
    // ── Momentum confirmation OR-gate ──────────────────────
    // At least ONE of three independent momentum signals must fire.
    // This relaxes the hard volSpike requirement while keeping structural integrity.
    //   1. volSpike      — volume ≥ 1.5× average (institutional participation)
    //   2. largeBullBody — candle body ≥ 50% of its range (strong directional close)
    //   3. breaksPrevHigh — current close > previous candle's high (structural break)
    var candleRange    = curCdl ? (curCdl.h - curCdl.l) : 0;
    var candleBodyCall = curCdl ? Math.abs(curCdl.c - curCdl.o) : 0;
    var largeBullBody  = candleRange > 0 && (candleBodyCall / candleRange) >= 0.5 && bullBody;

    // Count how many momentum signals fired (used for confidence scoring)
    var sqMomoCall = (volSpike ? 1 : 0) + (largeBullBody ? 1 : 0) + (breaksPrevHigh ? 1 : 0);
    var sqMomoOk   = sqMomoCall >= 1;  // at least one required

    var squeezeCallEntry = squeezeBreakout && bbLongBreakStruct && emaBull && aboveVwap && sqMomoOk && !bbSqCallBlocked;
    if(rawSig==='HOLD' && squeezeCallEntry){
      rawSig='CALL'; S.fnoEntrySrc='BB_SQ';
      // Confidence tiers: all 3 momentum signals = highest, fewer = lower
      var sqConfBase = sqMomoCall === 3 ? 90 :
                       sqMomoCall === 2 ? 82 : 72;
      conf = Math.min(98, Math.round(sqConfBase + (volRatio > 1.5 ? (volRatio-1.5)*6 : 0)));
      // Build momentum label for log
      var sqMomoLabel = [
        volSpike     ? 'vol:'+volRatio.toFixed(1)+'×' : null,
        largeBullBody? 'body:'+(candleBodyCall/candleRange*100).toFixed(0)+'%' : null,
        breaksPrevHigh?'prevH:₹'+prevCdlHigh.toFixed(0) : null,
      ].filter(Boolean).join(' + ');
      reason='[BB SQUEEZE BREAKOUT] ▲ Bands expanded after coiling'+
             ' | Width '+(bbWidth?bbWidth.toFixed(2):'--')+'%'+
             ' | Close ₹'+curCdl.c.toFixed(0)+' > UB ₹'+bb.upper+
             ' | Momo: '+sqMomoLabel+
             ' | EMA BULL'+
             ' | SL ₹'+bbSLprice+' | T ₹'+bbTargetPrice;
      S.bbSL=bbSLprice; S.bbTarget=bbTargetPrice;
      S.bbFiredThisCandle = true;
      addLog('fno','🔥 BB SQUEEZE BREAKOUT CALL | Width:'+(bbWidth?bbWidth.toFixed(2):'--')+'%'+
             ' | Momo('+sqMomoCall+'/3): '+sqMomoLabel+
             ' | Conf:'+conf+'% | SL:₹'+bbSLprice+' T:₹'+bbTargetPrice);

    // Path 2: Still inside squeeze — anticipatory starter when pressure builds.
    // Tightened: only on TREND_DAY or GAP_TREND_DAY (squeezes on sideways days
    // almost always resolve as fake breakouts). Requires confirmed EMA crossover
    // (not just slope), confirmed volume spike (1.5x), and RSI > 52.
    // Issue 2 fix: add minimum candle body check — the current candle's close must
    // be above the prior candle's high (pressing against the top of the squeeze body).
    // This confirms the current bar is actively pushing out of compression, not
    // just sitting inside the coil. Without this, BB_PRE fires mid-squeeze on any
    // volume spike, burning theta while the squeeze takes more candles to resolve.
    } else if(rawSig==='HOLD' && wasInSqueeze && bbSqueeze && aboveVwap &&
              (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY') &&
              emaBull && volSpike && r9 > 52 &&
              curCdl && prevCdl && curCdl.c > prevCdl.h){
      if(S._smartDisableBBPre){
        reason='BB_PRE CALL blocked — aggressive entries disabled after day-type decay';
      } else {
        rawSig='CALL'; S.fnoEntrySrc='BB_PRE';
        conf = Math.max(58, Math.min(72, Math.round(58 + Math.max(0, volRatio - 1) * 10)));
        reason='[BB PRE-SQUEEZE] Compression active ('+( bbWidth?bbWidth.toFixed(2):'--')+'% < 0.4%)'+
               ' | Above VWAP | EMA bull | Vol spike '+volRatio.toFixed(2)+'×'+
               ' | Trend day | Starter size only — looking for expansion follow-through';
      }

    } else if(rawSig==='HOLD' && wasInSqueeze && bbSqueeze){
      reason='⏳ BB squeeze active (width '+( bbWidth?bbWidth.toFixed(2):'--')+'% < 0.4%) — waiting for breakout / volume build / EMA pressure';

    // Path ROCKET CALL: Trend pullback + momentum re-entry
    // Fires on TREND_DAY when RSI genuinely dips to neutral (<50) then rockets
    // past the normal cross zone (>63) in one candle. One per trend leg.
    } else if(rawSig==='HOLD' &&
              (S.dayType==='TREND_DAY' || S.dayType==='GAP_TREND_DAY') &&
              !S._rocketFiredThisLeg &&
              !S._smartDisableP1Early &&
              r9prev < 50 &&
              r9 > 63 &&
              (r9 - r9prev) >= 15 &&
              curCdl && curCdl.c > (curCdl.h + curCdl.l) / 2 &&
              (function(){
                // Issue 5 fix: replace thin 2-candle sessH check with session range
                // maturity guard. Require S.high - S.low > 80% of 5-bar true ATR.
                // This ensures the day has established enough range that sessH/sessL
                // are meaningful reference points before the Rocket fires.
                // A gap-trend day with 80pt range at candle 3 passes immediately.
                // A flat open with 12pt range at candle 3 fails — thin reference.
                // Does NOT use minimum candle count — avoids blocking fast-moving
                // trend days where the range matures quickly in 2-3 candles.
                var dayRange = (S.high > 0 && S.low > 0) ? (S.high - S.low) : 0;
                var atr5 = trueAtr(liveCandles, Math.min(5, liveCandles.length - 1));
                if(!atr5 || atr5 <= 0) return dayRange > 0; // no ATR yet — allow if any range
                var rangeMature = dayRange >= atr5 * 0.80;
                // Keep the original sessH guard too — price must not be at session high
                var sessH = liveCandles.length > 1
                  ? Math.max.apply(null, liveCandles.slice(0,-1).map(function(c){return c.h;}))
                  : 0;
                var notAtSessHigh = sessH === 0 || curCdl.c < sessH;
                return rangeMature && notAtSessHigh;
              })() &&
              emaBull &&
              emaSlope9 !== null && emaSlope9 > 0 &&
              volSpike &&
              vwapDist < 1.5){
      var rktScore = scoreEmaCall + scoreVwapCall + scoreVol + scoreAdx
                   + scoreHTF + scoreFlowCall
                   + scoreSpreadCall + scorePremJumpCall;

      // Fibonacci retracement score — soft quality component.
      // CALL: measures how far price pulled back into the 38.2-50% Fib zone
      // of the most recent bullish impulse leg before the RSI rocket fired.
      // +0.5 in sweet zone, +0.2 acceptable, -0.5 too shallow or too deep.
      var fibCall = computeFibScore('CALL', liveCandles, curCdl, S.high, S.low);
      rktScore = +(rktScore + fibCall.score).toFixed(2);

      // Mode-based ROCKET bonus
      var modeAdj = getModeAdjustments('RSI_ROCKET', mode);
      var rktScoreAdj = rktScore + modeAdj.bonus;
      var rktMinScore = modeAdj.threshold;
      var modeLabel = mode === 'OPENING' ? '[🚀OPEN]' : 
                      mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';
      
      if(rktScoreAdj >= rktMinScore){
        // 4-PHASE WARMUP: Check if RSI_ROCKET entry is allowed
        if(typeof FourPhaseWarmup !== 'undefined'){
          var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
          if(!FourPhaseWarmup.isEntryTypeAllowed('RSI_ROCKET', rktScoreAdj)){
            reason = '⛔ Phase filter: RSI_ROCKET blocked in Phase '+FourPhaseWarmup.getCurrentPhase(liveCount)+' | Score:'+rktScoreAdj.toFixed(1);
          } else {
            rawSig='CALL'; S.fnoEntrySrc='RSI_ROCKET';
            S._rocketFiredThisLeg = true;
            S._p1EarlyScalePending = true;
            S._p1EarlyEntryCandle  = S.candles.length;
            conf = Math.min(85, Math.round(50 + (r9 - r9prev)));
            reason='[RSI ROCKET] '+modeLabel+' | Trend pullback re-entry'+
                   ' | RSI: '+r9prev+'→'+r9+' (jump '+(r9-r9prev).toFixed(1)+')'+
                   ' | Close ₹'+curCdl.c.toFixed(0)+' above midpoint'+
                   ' | EMA bull+slope | Vol '+volRatio.toFixed(2)+'×'+
                   ' | VWAPdist '+vwapDist.toFixed(2)+'%'+
                   (modeAdj.bonus!==0?' | ROCKET:+'+modeAdj.bonus.toFixed(1):'')+
                   ' | '+fibCall.label+
                   ' | Score:'+rktScoreAdj.toFixed(1)+'/'+rktMinScore+' | Half lots';
            logSignalOncePerCandle('fno','RSI_ROCKET_CALL',
              '🚀 RSI ROCKET CALL '+modeLabel+' — pullback re-entry | RSI:'+r9prev+'→'+r9+
              ' | '+fibCall.label+' | score:'+rktScoreAdj.toFixed(1)+'/'+rktMinScore+' | '+S.dayType);
          }
        } else {
          rawSig='CALL'; S.fnoEntrySrc='RSI_ROCKET';
          S._rocketFiredThisLeg = true;
          S._p1EarlyScalePending = true;
          S._p1EarlyEntryCandle  = S.candles.length;
          conf = Math.min(85, Math.round(50 + (r9 - r9prev)));
          reason='[RSI ROCKET] '+modeLabel+' | Trend pullback re-entry'+
                 ' | RSI: '+r9prev+'→'+r9+' (jump '+(r9-r9prev).toFixed(1)+')'+
                 ' | Close ₹'+curCdl.c.toFixed(0)+' above midpoint'+
                 ' | EMA bull+slope | Vol '+volRatio.toFixed(2)+'×'+
                 ' | VWAPdist '+vwapDist.toFixed(2)+'%'+
                 (modeAdj.bonus!==0?' | ROCKET:+'+modeAdj.bonus.toFixed(1):'')+
                 ' | '+fibCall.label+
                 ' | Score:'+rktScoreAdj.toFixed(1)+'/'+rktMinScore+' | Half lots';
          logSignalOncePerCandle('fno','RSI_ROCKET_CALL',
            '🚀 RSI ROCKET CALL '+modeLabel+' — pullback re-entry | RSI:'+r9prev+'→'+r9+
            ' | '+fibCall.label+' | score:'+rktScoreAdj.toFixed(1)+'/'+rktMinScore+' | '+S.dayType);
        }
      } else {
        reason='RSI ROCKET CALL skipped — score '+rktScoreAdj.toFixed(1)+' < '+rktMinScore+
               ' '+modeLabel+' | RSI jump: '+r9prev+'→'+r9;
      }

    // Path 3: Normal (non-squeeze) BB CALL breakout
    } else if(rawSig==='HOLD' && bbNrmLongBreak && aboveVwap && !bbCallBlocked && !bbNrmBlocked && !bbAlreadyFired){
      var isNearHighEntry = nearDayHigh;
      // Near-day-high entries use a special source tag for half-lot sizing and add-lot
      rawSig='CALL'; S.fnoEntrySrc= isNearHighEntry ? 'BB_NRM_NDH' : 'BB_NRM';
      conf  = Math.max(65, Math.min(95, Math.round(65+(volRatio-1.5)*10)));
      if(isNearHighEntry) conf = Math.max(60, conf - 8);  // lower confidence near highs
      reason='[BB] LONG BREAKOUT ▲'+
             ' | Close ₹'+curCdl.c.toFixed(0)+' > UB ₹'+bb.upper+
             ' | Vol '+volRatio.toFixed(1)+'×avg'+
             (nearDayHigh?' | ⚠ Near day high ₹'+S.high.toFixed(0)+
               ' | RangeExp:'+(nearHighRangeExp?'✓ new H:₹'+curCdl.h.toFixed(0):'✗')+
               ' | Score:'+entryScoreCall+'/'+getEffectiveRiskSettings().minEntryScore+' req'+(isNearHighEntry?'+2':''):'')+
             ' | SL ₹'+bbSLprice+' | T ₹'+bbTargetPrice+
             (emaBullCross?' | 🟢EMA BULL CROSS':'')+
             (isNearHighEntry?' | HALF LOTS':'');
      S.bbSL=bbSLprice; S.bbTarget=bbTargetPrice;
      S.bbFiredThisCandle = true;
      addLog('fno','📊 BB LONG'+(isNearHighEntry?' [NEAR HIGH — half lots]':'')+
             ' | UB:₹'+bb.upper+' Vol:'+volRatio.toFixed(1)+'×'+
             ' SL:₹'+bbSLprice+' T:₹'+bbTargetPrice+
             (isNearHighEntry?' | NewH:'+curCdl.h.toFixed(0)+' > sessH:'+S.high.toFixed(0):''));

    } else if(bbNrmLongBreak && (bbCallBlocked || bbNrmBlocked)){
      reason = bbNrmBlocked && !bbCallBlocked
        ? 'BB LONG skipped — BB_NRM disabled on '+S.dayType+' (squeeze-only day)'
        : !nearHighCallOk && nearDayHigh && S._dynBlockNDH
        ? 'BB LONG skipped — near day high entries BLOCKED on '+S.dayType
        : !nearHighCallOk && nearDayHigh
        ? 'BB LONG skipped — near day high ₹'+S.high.toFixed(0)+' failed: '+
          (!nearHighBaseOk   ? 'missing vol/EMA ('+volRatio.toFixed(1)+'× '+(emaBull?'EMA✓':'EMA✗')+')'  :
           !nearHighRangeExp ? 'no fresh range expansion (candle H:₹'+(curCdl?curCdl.h.toFixed(0):'--')+' ≤ sess H:₹'+S.high.toFixed(0)+')'  :
           !nearHighScoreOk  ? 'score '+entryScoreCall+' < '+(getEffectiveRiskSettings().minEntryScore+2)+' required near highs' :
                               'near-high gate failed')
        : 'BB LONG skipped — no fresh higher high after last CALL exit ['+S.lastExitQuality+'] (₹'+S.lastExitIndex.toFixed(0)+')';
    } else if(bbNrmLongBreak && !aboveVwap){
      reason='BB LONG skipped — price below VWAP';
    }

    // ══════════════════════════════════════════════════════════════════════
    // PATCH 03: TREND CONTINUATION HELPERS (PUT side)
    // ══════════════════════════════════════════════════════════════════════
    // Purpose: Helper variables for trend continuation PUT path (Patch 4).
    //          These provide structure detection and exhaustion filtering
    //          without modifying existing RSI_P1/P2/BB entry logic.
    //
    // Location: After scoring block, before PUT decision paths.
    //           This ensures helpers are available when needed but don't
    //           interfere with existing signal generation.
    // ══════════════════════════════════════════════════════════════════════
    
    // trendRegimePut, curClose, bullBarsRun, bearBarsRun are now defined at outer scope
    // Reassign curClose here to use S.ltp fallback (same value, different fallback)
    curClose = curCdl ? curCdl.c : S.ltp;
    trendRegimePut = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
    
    // Distance from EMA9 and VWAP (using candle close, not live tick)
    var distFromE9PctPut = (e9 && curClose) ? Math.abs((curClose - e9) / e9) * 100 : null;
    var distFromVwapPctPut = (vw && curClose) ? Math.abs((curClose - vw) / vw) * 100 : null;
    
    // ══════════════════════════════════════════════════════════════════════
    // CONTINUATION STRUCTURE DETECTION (CALL & PUT)
    // ══════════════════════════════════════════════════════════════════════
    
    // Recount consecutive candle runs using closed candles (4-bar lookback)
    var closedCandles = S.candles || [];
    bearBarsRun = 0;
    bullBarsRun = 0;
    if(closedCandles.length >= 3){
      for(var bi = closedCandles.length - 1; bi >= Math.max(0, closedCandles.length - 4); bi--){
        var bc = closedCandles[bi];
        if(bc && bc.c < bc.o) bearBarsRun++;
        else break;
      }
      // Count bullish run
      for(var ci = closedCandles.length - 1; ci >= Math.max(0, closedCandles.length - 4); ci--){
        var cc = closedCandles[ci];
        if(cc && cc.c > cc.o) bullBarsRun++;
        else break;
      }
    }
    
    // ── PUT Pullback Detection ──────────────────────────────────────────
    // Pullback rejection detection (Version A - strict but simple)
    // Price tested EMA9 intrabar, got rejected, closed below with bearish body
    var pullbackRejectedPut =
      !!(curCdl && e9 &&
         curCdl.h >= e9 &&          // intrabar tested EMA9
         curCdl.c < e9 &&           // closed back below EMA9
         curCdl.c < curCdl.o &&     // bearish body
         curCdl.h > curCdl.c);      // rejection wick exists
    
    // Lower-high structure vs previous candle
    var lowerHighFormed =
      !!(prevCdl && curCdl && curCdl.h <= prevCdl.h);
    
    // Exhaustion filter: avoid chasing when trend is fully stretched
    // Exception: if fresh pullback rejection occurs, allow it even if stretched
    var isShortExhausted =
      !!(trendRegimePut &&
         r9 < 16 &&
         distFromE9PctPut !== null && distFromE9PctPut > 0.90 &&
         distFromVwapPctPut !== null && distFromVwapPctPut > 1.20 &&
         bearBarsRun >= 3 &&
         !pullbackRejectedPut);
    
    // Structure bonus for continuation path (used in Patch 4)
    var contStructPutBonus =
      (pullbackRejectedPut ? 1.5 : 0) +
      (lowerHighFormed ? 1.0 : 0);
    
    // Location bonus: near day low on trend day with all bearish confirmations
    // ADJUSTMENT 1: Small bonus (0.5), not dominant
    var trendContLocationBonusPut =
      (trendRegimePut && nearDayLow && belowVwap && emaBear && pullbackRejectedPut) ? 0.5 : 0;
    
    // ── Contextual Volume Score for TREND_CONT_PUT ─────────────────────
    // Override default scoreVol with context-aware scoring for continuation
    // Trend continuation doesn't require volume spike - structure matters more
    var scoreVolContPut = getContextualVolumeScore(volRatio, S.dayType, 'TREND_CONT_PUT');
    
    // Total continuation score (base PUT score + structure + location)
    // Use contextual volume score instead of global scoreVol
    var entryScoreTrendContPut = (entryScorePut - scoreVol + scoreVolContPut) + contStructPutBonus + trendContLocationBonusPut;
    
    // ══════════════════════════════════════════════════════════════════════
    // CALL CONTINUATION STRUCTURE SETUP
    // ══════════════════════════════════════════════════════════════════════
    
    trendRegimeCall = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
    
    // Distance from EMA9 and VWAP for CALL exhaustion filter (using candle close, not live tick)
    var distFromE9PctCall = (e9 && curClose) ? Math.abs((curClose - e9) / e9) * 100 : null;
    var distFromVwapPctCall = (vw && curClose) ? Math.abs((curClose - vw) / vw) * 100 : null;
    
    // ── CALL Pullback Detection (bullish continuation) ─────────────────
    // Price tested EMA9 intrabar, got rejected, closed above with bullish body
    var pullbackRejectedCall =
      !!(curCdl && e9 &&
         curCdl.l <= e9 &&          // intrabar tested EMA9
         curCdl.c > e9 &&           // closed back above EMA9
         curCdl.c > curCdl.o &&     // bullish body
         curCdl.l < curCdl.c);      // rejection wick exists
    
    // Higher-low structure vs previous candle
    var higherLowFormed =
      !!(prevCdl && curCdl && curCdl.l >= prevCdl.l);
    
    // Exhaustion filter: avoid chasing when bullish trend is fully stretched
    var isLongExhausted =
      !!(trendRegimeCall &&
         r9 > 84 &&
         distFromE9PctCall !== null && distFromE9PctCall > 0.90 &&
         distFromVwapPctCall !== null && distFromVwapPctCall > 1.20 &&
         bullBarsRun >= 3 &&
         !pullbackRejectedCall);
    
    // Structure bonus for CALL continuation
    var contStructCallBonus =
      (pullbackRejectedCall ? 1.5 : 0) +
      (higherLowFormed ? 1.0 : 0);
    
    // ADJUSTMENT 1: Location bonus near day high - small (0.5), not dominant
    var trendContLocationBonusCall =
      (trendRegimeCall && nearDayHigh && aboveVwap && emaBull && pullbackRejectedCall) ? 0.5 : 0;
    
    // ── Contextual Volume Score for TREND_CONT_CALL ────────────────────
    // Override default scoreVol with context-aware scoring for continuation
    // Trend continuation doesn't require volume spike - structure matters more
    var scoreVolContCall = getContextualVolumeScore(volRatio, S.dayType, 'TREND_CONT_CALL');
    
    // Total continuation score for CALL
    // Use contextual volume score instead of global scoreVol
    var entryScoreTrendContCall = (entryScoreCall - scoreVol + scoreVolContCall) + contStructCallBonus + trendContLocationBonusCall;
    
    // ── Momentum Persistence Helpers (VWAP override logic) ─────────────────
    // Allow continuation entries when strong momentum persists even if VWAP lags
    var strongBullPersistence =
      !!(trendRegimeCall &&
         emaBull &&
         r9 >= 60 &&
         bullBarsRun >= 2 &&
         candleRising !== false);
    
    var strongBearPersistence =
      !!(trendRegimePut &&
         emaBear &&
         r9 <= 40 &&
         bearBarsRun >= 2 &&
         candleFalling !== false);
    
    // ══════════════════════════════════════════════════════════════════════
    // END CONTINUATION STRUCTURE DETECTION
    // ══════════════════════════════════════════════════════════════════════
    
    // ══════════════════════════════════════════════════════════════════════
    // END PATCH 03
    // ══════════════════════════════════════════════════════════════════════

    // ── Strategy A: PUT (RSI + EMA + VWAP + Candle + Prev Low Break) ───
    // THREE PATHS based on EMA alignment — day-type gating mirrors CALL logic.
    if(rawSig==='HOLD'){
      // ── Demo warmup gate for RSI_P1 PUT ────────────────────────────────
      // TREND_CONT already has this gate. RSI_P1 was missing it — allowing entries
      // before enough new candles had formed after index rotation or session restore.
      // On 2026-04-03 a PUT fired 14s before the 2nd warmup candle closed, entering
      // into a market that immediately reversed (RSI went from 44→48→60 in 2 candles).
      var _p1PutWarmupBlocked = S.isDemo &&
        (!S.token || S.token === 'DEMO') &&
        typeof S._newCandlesSinceRestore === 'number' &&
        S._newCandlesSinceRestore < (S._warmupCandlesRequired || 3);
      if(_p1PutWarmupBlocked){
        var _wReqP1 = S._warmupCandlesRequired || 3;
        logSignalOncePerCandle('warn','RSI_P1_WARMUP_PUT',
          '⏳ RSI_P1 PUT blocked — demo warmup '+S._newCandlesSinceRestore+'/'+_wReqP1+' candles');
      } else
      if(r9prevForPut > 45 && r9 <= 45 && r9 >= 37 && belowVwap && candleFalling !== false && breaksPrevLow){

        if(emaPutOk){
          // ── PATH 1: EMA9 < EMA20 — confirmed bear trend ──────────
          var p1PBlock    = null;
          var dtP         = S.dayType;
          
          // Mode-based threshold for PUT (matches CALL pattern)
          var modeAdjPut = getModeAdjustments('RSI_P1', mode, 'PUT');
          var minScorePut = getBehaviorRequiredScore(dtP, 'RSI_P1', modeAdjPut.threshold);
          var entryScorePutAdj = entryScorePut + getBehaviorScoreBoost(dtP, 'RSI_P1');
          var modeLabelPut = mode === 'OPENING' ? '[🚀OPEN]' : 
                             mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';

          var scoreBreakdownPut =
            'EMA:'+(scoreEmaPut>0?'+'+scoreEmaPut:'0')+
            ' VWAP:'+(scoreVwapPut>0?'+'+scoreVwapPut:'0')+
            ' SQZ:'+(scoreSqueeze>0?'+'+scoreSqueeze:'0')+
            ' VOL:'+(scoreVol.toFixed(1)!=='0.0'?'+'+scoreVol.toFixed(1):'0')+
            ' ADX:'+(scoreAdx.toFixed(1)!=='0.0'?'+'+scoreAdx.toFixed(1):'0')+
            (scoreHTF!==0?' HTF:'+(scoreHTF>0?'+'+scoreHTF.toFixed(1):scoreHTF.toFixed(1)):'')+
            (scoreFlowPut!==0?' FLOW:'+(scoreFlowPut>0?'+'+scoreFlowPut.toFixed(1):scoreFlowPut.toFixed(1)):'')+
            (scoreSpreadPut<0?' SPR:'+scoreSpreadPut:'')+
            (scorePremJumpPut<0?' JMP:'+scorePremJumpPut:'')+
            (nearDayLowPenalty<0?' NDL:'+nearDayLowPenalty:'')+
            ' = '+entryScorePutAdj.toFixed(1)+'/'+minScorePut+' req';

          var p1PutAllow = shouldAllowBorderlineEntry(entryScorePutAdj, minScorePut, {strongVolume:volSpike, emaAligned:emaPutOk, persistence:freshLowerLow || volBuildDn});
          if(!p1PutAllow.allow){
            p1PBlock = 'PUT skipped — entry score '+entryScorePutAdj.toFixed(1)+' < '+minScorePut+' required '+modeLabelPut+' ['+dtP+']'+
                       ' | '+scoreBreakdownPut;
          }
          // ── Fix: SIDEWAYS_DAY EMA clarity gate ────────────────────────────
          // In SIDEWAYS_DAY, EMA9 and EMA20 converge constantly. emaPutOk can be
          // true (e9 < e20) even when the gap is only 5–10pts — noise, not direction.
          // Require EMA gap > emaFlatThresh to confirm genuine bear structure.
          // On 2026-04-03 02:50 a SIDEWAYS RSI_P1 PUT fired with ambiguous EMA,
          // reversed in 30s, and cost ₹748 net including round-trip costs.
          // This gate is not applied in TREND_DAY/GAP_TREND_DAY — EMA convergence
          // there is expected during pullbacks and should not block continuation.
          if(!p1PBlock && (dtP === 'SIDEWAYS_DAY' || dtP === 'FAKE_BREAKOUT_DAY') &&
             emaGapPctEarly !== null && emaGapPctEarly < emaFlatThresh * 2){
            p1PBlock = 'PUT skipped — SIDEWAYS EMA gap too narrow ('+
                       (emaGapNowEarly !== null ? emaGapNowEarly.toFixed(1) : '--')+
                       'pts, '+
                       (emaGapPctEarly !== null ? emaGapPctEarly.toFixed(3) : '--')+
                       '% < '+(emaFlatThresh*2).toFixed(3)+'% min) — EMAs not clearly separated in '+dtP;
          }
          var p1PutHalfLots = p1PutAllow.allow && p1PutAllow.small;

          if(p1PBlock){
            reason = p1PBlock;
          } else {
            if(regimeBiasNow === 'BULLISH'){
              rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
              reason='RSI v2 safety block — bearish RSI cross inside bullish regime';
            } else if(rsiV2 && rsiV2.side === 'PUT'){
              rawSig='PUT'; conf=Math.round(100-r9); S.fnoEntrySrc=rsiV2.family;
              reason='['+rsiV2.family+'] '+rsiV2.reason;
            } else {
              rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
              reason='RSI v2 hold — bearish RSI cross lacks continuation/reversal confirmation';
            }
            reason='[RSI] Crossed 45 ('+r9+') '+modeLabelPut+' | EMA9('+e9+')<EMA20('+e20+')'+
              (emaBearCross?' 🔴BEAR CROSS':'')+
              ' | Price<VWAP'+(candleFalling?' | Candle▼':'')+
              ' | Broke prev L:₹'+prevCdlLow.toFixed(0)+
              ' | Score:'+entryScorePutAdj.toFixed(1)+'/'+minScorePut+' ['+scoreBreakdownPut+']'+
              (p1PutHalfLots ? ' | BORDERLINE SMALL SIZE' : '')+
              ' | DayType:'+dtP+
              ' | '+allCandles.length+' candles';
          }

        } else if(emaBearCross && !bbSqueeze && freshLowerLow){
          // ── PATH 2: EMA9 > EMA20 but crossing DOWN ───────────────
          var dt2P      = S.dayType;
          var p2PBlock  = null;

          if(S._dynDisableP2){
            p2PBlock = 'EARLY PUT blocked — RSI_P2 DISABLED on '+dt2P+
                       ' (false EMA crosses common in chop — P1 confirmed only)';
          } else {

          // ── RSI_P2 PUT regime + quality pre-gate — mirrors CALL logic ─
          var p2PDtOk  = dt2P === 'TREND_DAY' || dt2P === 'GAP_TREND_DAY' ||
                         (dt2P === 'VOLATILE_EXPIRY_DAY' && volSpike);
          var p2PAdxOk = !adxWeak;
          var p2PVolOk = volSpike;
          var p2PSpreadSevere = scoreSpreadPut <= -2;
          var p2PPremJumpSevere = scorePremJumpPut <= -2;

          if(!p2PDtOk){
            p2PBlock = 'EARLY PUT blocked — RSI_P2 requires TREND/GAP_TREND day'+
                       ' (or EXPIRY+vol). Current: '+dt2P;
          } else if(!p2PAdxOk){
            p2PBlock = 'EARLY PUT blocked — RSI_P2 requires ADX ≥20 (current: '+
                       (adxVal?adxVal.toFixed(1):'--')+') ['+dt2P+']';
          } else if(p2PSpreadSevere){
            p2PBlock = 'EARLY PUT blocked — RSI_P2 severe spread risk (score: '+scoreSpreadPut+') ['+dt2P+']';
          } else if(p2PPremJumpSevere){
            p2PBlock = 'EARLY PUT blocked — RSI_P2 severe premium jump (score: '+scorePremJumpPut+') ['+dt2P+']';
          }
          
          // Mode-based threshold for PUT RSI_P2
          var minScrP2P = getBehaviorRequiredScore(dt2P, 'RSI_P2', getModeAdjustments('RSI_P2', mode, 'PUT').threshold + 0.5); // tuned for behavior-aware demo
          var modeLabelP2P = mode === 'OPENING' ? '[🚀OPEN]' : 
                             mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';
          
          var gapLimitP = (dt2P === 'TREND_DAY' || dt2P === 'GAP_TREND_DAY') ? 0.25 : 0.15;
          var p2SoftPenaltyP = 0;
          if(!p2PVolOk) p2SoftPenaltyP -= 1.0;
          if(emaGapPct !== null && emaGapPct >= gapLimitP) p2SoftPenaltyP -= 1.0;
          // Bug fix: scoreHTF and scoreFlowPut were omitted from PUT P2 score.
          // CALL P2 includes both (scoreHTF + scoreFlowCall). The scoreBreakdownP2P
          // log already printed them correctly — only the accumulator was missing them.
          var entryScoreP2P = scoreVwapPut + scoreSqueeze + scoreVol + scoreAdx
                            + scoreHTF + scoreFlowPut
                            + scoreSpreadPut + scorePremJumpPut + nearDayLowPenalty + p2SoftPenaltyP;

          var scoreBreakdownP2P =
            'VWAP:'+(scoreVwapPut>0?'+'+scoreVwapPut:'0')+
            ' SQZ:'+(scoreSqueeze>0?'+'+scoreSqueeze:'0')+
            ' VOL:'+(scoreVol.toFixed(1)!=='0.0'?'+'+scoreVol.toFixed(1):'0')+
            ' ADX:'+(scoreAdx.toFixed(1)!=='0.0'?'+'+scoreAdx.toFixed(1):'0')+
            (scoreHTF!==0?' HTF:'+(scoreHTF>0?'+'+scoreHTF.toFixed(1):scoreHTF.toFixed(1)):'')+
            (scoreFlowPut!==0?' FLOW:'+(scoreFlowPut>0?'+'+scoreFlowPut.toFixed(1):scoreFlowPut.toFixed(1)):'')+
            (!p2PVolOk?' VOL_SOFT:-1':'')+
            (emaGapPct!==null?' GAP:'+(emaGapPct<gapLimitP?'+0':'-1'):'')+
            (scoreSpreadPut<0?' SPR:'+scoreSpreadPut:'')+
            (scorePremJumpPut<0?' JMP:'+scorePremJumpPut:'')+
            (nearDayLowPenalty<0?' NDL:'+nearDayLowPenalty:'')+
            ' = '+entryScoreP2P+'/'+minScrP2P+' req';

          var entryScoreP2PAdj = entryScoreP2P + getBehaviorScoreBoost(dt2P, 'RSI_P2');
          var p2PutAllow = shouldAllowBorderlineEntry(entryScoreP2PAdj, minScrP2P, {strongVolume:volSpike, emaAligned:emaBearCross, persistence:freshLowerLow});
          if(!p2PutAllow.allow){
            p2PBlock = 'EARLY PUT skipped — entry score '+entryScoreP2PAdj.toFixed(1)+' < '+minScrP2P+' '+modeLabelP2P+' ['+dt2P+']'+
                       ' | '+scoreBreakdownP2P;
          }
          var p2PutHalfLots = p2PutAllow.allow && p2PutAllow.small;

          if(p2PBlock){
            reason = p2PBlock;
          } else {
            rawSig='PUT'; conf=Math.min(Math.round(100-r9)-5, 57); S.fnoEntrySrc='RSI_P2';
            reason='[RSI EARLY] 🔴 EMA BEAR CROSS '+modeLabelP2P+' (EMA9 '+e9+' crossed EMA20 '+e20+')'+
              ' | Gap:'+(emaGapPct!==null?emaGapPct.toFixed(3):'--')+'%'+
              ' | Vol:'+volRatio.toFixed(1)+'×'+
              ' | RSI:'+r9+' | Price<VWAP | Broke L:₹'+prevCdlLow.toFixed(0)+
              ' | Score:'+entryScoreP2PAdj.toFixed(1)+'/'+minScrP2P+' ['+scoreBreakdownP2P+']'+
              (p2PutHalfLots ? ' | BORDERLINE SMALL SIZE' : '')+
              ' | DayType:'+dt2P+' | EARLY ENTRY';
            addLog('fno','⚡ EARLY PUT — EMA bear cross '+modeLabelP2P+' | Score:'+entryScoreP2PAdj.toFixed(1)+'/'+minScrP2P+' | '+scoreBreakdownP2P+' | '+dt2P+(p2PutHalfLots?' | SMALL SIZE':''));
          }
          } // end else(!_dynDisableP2)

        } else {
          // ── PATH 3: EMA9 > EMA20, no qualifying cross — skip ────
          reason = emaSkipPut && !emaBearCross
            ? 'RSI PUT skipped — EMA9('+e9+')>EMA20('+e20+') uptrend, no bear cross yet'+(emaGapNarrow?' (gap narrowing '+emaGapNow.toFixed(1)+'pts)':'')
            : emaSkipPut && emaBearCross && !freshLowerLow
              ? 'RSI PUT skipped — EMA bear cross but no fresh lower low'
              : 'RSI PUT skipped — EMA conditions not met';
        }

      } else if(r9prevForPut>45&&r9<=45&&!belowVwap){
        reason='RSI PUT skipped — price above VWAP';
      } else if(r9prevForPut>45&&r9<=45&&candleFalling===false){
        reason=((S.dayType==='SIDEWAYS_DAY'||S.dayType==='FAKE_BREAKOUT_DAY'||S.dayType==='RANGE_BOUND') ? 'RSI PUT range-watch — candle lifting; wait for upper-edge rejection / stronger mean-reversion follow-through' : 'RSI PUT soft-block — candle rising (score penalty, waiting for better follow-through)');
      } else if(r9prevForPut>45&&r9<=45&&!breaksPrevLow){
        // Path 1b PUT EARLY — symmetric to CALL early path.
        // Restricted to TREND_DAY/GAP_TREND_DAY only — matching CALL early.
        // Non-trend days lack sustained directional momentum; early entry without
        // prevLow confirmation on SIDEWAYS/VOLATILE days has high false-entry risk.
        // Bug fixed: was allowing non-trend days with just emaPutOk (no vol/bias gate).
        // Issue 1 fix (PUT): require the live candle to be bearish with body >= 60% of range.
        // Symmetric to CALL fix — without prevL break we need the candle itself to confirm.
        // A doji or bullish body at the RSI cross means we are selling into ambiguity.
        var _earlyRangeP = curCdl ? (curCdl.h - curCdl.l) : 0;
        var _earlyBodyP  = curCdl ? (curCdl.o - curCdl.c) : 0;  // positive = bearish (open > close)
        var _earlyBearBodyOk = _earlyRangeP > 0 && (_earlyBodyP / _earlyRangeP) >= 0.60 && _earlyBodyP > 0;
        var isTrendDayPut = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
        if(rawSig === 'HOLD' && isTrendDayPut && emaPutOk && (volBuildDn || neutralBearBias) && _earlyBearBodyOk){
          var dtEP = S.dayType;
          
          // Mode-based threshold for PUT P1_EARLY
          var modeAdjEarlyP = getModeAdjustments('RSI_P1_EARLY', mode, 'PUT');
          var minScoreEarlyP = getBehaviorRequiredScore(dtEP, 'RSI_P1_EARLY', modeAdjEarlyP.threshold - ((dtEP === 'TREND_DAY' || dtEP === 'GAP_TREND_DAY') ? 0.25 : 0));
          var modeLabelEarlyP = mode === 'OPENING' ? '[🚀OPEN]' : 
                                mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';
          
          var scoreBreakdownEarlyP =
            'EMA:'+(scoreEmaPut>0?'+'+scoreEmaPut:'0')+
            ' VWAP:'+(scoreVwapPut>0?'+'+scoreVwapPut:'0')+
            ' VOL:'+(scoreVol.toFixed(1)!=='0.0'?'+'+scoreVol.toFixed(1):'0')+
            ' ADX:'+(scoreAdx.toFixed(1)!=='0.0'?'+'+scoreAdx.toFixed(1):'0')+
            ' SQZ:'+(scoreSqueeze>0?'+'+scoreSqueeze:'0')+
            (scoreSpreadPut<0?' SPR:'+scoreSpreadPut:'')+
            (scorePremJumpPut<0?' JMP:'+scorePremJumpPut:'')+
            (nearDayLowPenalty<0?' NDL:'+nearDayLowPenalty:'')+
            ' = '+entryScorePut.toFixed(1)+'/'+minScoreEarlyP+' req';
          // Bug fixed: was using getBehaviorScoreBoost (day-type based) instead of
          // modeAdjEarlyP.bonus (mode-based) — now symmetric with CALL early score formula.
          var entryScorePutEarlyAdj = entryScorePut + modeAdjEarlyP.bonus;
          var p1ePutAllow = shouldAllowBorderlineEntry(entryScorePutEarlyAdj, minScoreEarlyP, {strongVolume:(volBuildDn || volSpike), emaAligned:emaPutOk, persistence:(freshLowerLow || breaksPrevLow || neutralBearBias)});
          if(p1ePutAllow.allow){
            // Q3: block after decay
            if(S._smartDisableP1Early){
              reason='P1 EARLY PUT blocked — aggressive entries disabled after day-type decay';
            } else {
            if(regimeBiasNow === 'BULLISH'){
              rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
              reason='RSI v2 block — early PUT not allowed in bullish regime';
            } else if(rsiV2 && rsiV2.family === 'RSI_BOUNCE_PUT'){
              rawSig='PUT'; conf=Math.round(100-r9)-5; S.fnoEntrySrc='RSI_BOUNCE_PUT_EARLY';
              reason='[RSI_BOUNCE_PUT_EARLY] '+rsiV2.reason;
            } else {
              rawSig='HOLD'; sig='HOLD'; S.fnoEntrySrc='';
              reason='RSI v2 hold — early PUT lacks bearish bounce confirmation';
            }
            S._p1EarlyScalePending = true;
            S._p1EarlyEntryCandle  = S.candles.length;
            reason='[RSI EARLY TREND] Crossed 45 ('+r9+') '+modeLabelEarlyP+' | EMA9('+e9+')<EMA20('+e20+')'+
              ' | Price<VWAP | No prevL break yet — HALF LOTS'+
              ' | Score:'+entryScorePutEarlyAdj.toFixed(1)+'/'+minScoreEarlyP+' ['+scoreBreakdownEarlyP+']'+
              (p1ePutAllow.small ? ' | BORDERLINE SMALL SIZE' : '')+
              ' | DayType:'+dtEP+' | Add-lot check in 1 candle';
            logSignalOncePerCandle('fno','P1_EARLY_PUT','⚡ P1 EARLY TREND PUT '+modeLabelEarlyP+' — half lots, no prevL break | Score:'+entryScorePut.toFixed(1)+'/'+minScoreEarlyP+' | '+dtEP);
            }
          } else {
            reason='RSI PUT skipped — no prevL break + score '+entryScorePutEarlyAdj.toFixed(1)+' < '+minScoreEarlyP+' '+modeLabelEarlyP+
                   ' ['+dtEP+'] | '+scoreBreakdownEarlyP;
          }
        } else {
          reason='RSI PUT soft-block — did not break prev candle low ₹'+(prevCdlLow?prevCdlLow.toFixed(0):'--')+
                 ' (close ₹'+curClose.toFixed(0)+')'+(isTrendDayPut?' [trend day, waiting for structure]':' [non-trend day — breakout not mandatory, but score still weak]');
        }
      } else if(r9prevForPut>45&&r9<37){
        // RSI-cross entries only — same reasoning as CALL. Not applied to BB entries.
        reason='RSI '+r9+'<37 — PUT cross entry too late (extended drop)';
      }
    }


// ══════════════════════════════════════════════════════════════════════
// TREND CONTINUATION PUT PATH (CLEAN)
// Guard: skip entirely when a position is already open.
// Without this, contPutBlocked leaks into reason and corrupts the
// status display every tick while holding a CALL or PUT position.
// ══════════════════════════════════════════════════════════════════════
if(rawSig === 'HOLD' && !S.fnoPos){
  // Directional coherence gate: if EMA is bullish, the trend structure is UP.
  // Skip PUT CONT entirely regardless of RSI level.
  // RSI at 36 in an uptrend = deep pullback, NOT a reversal — no PUT setup exists.
  // Previous gate required r9 > 50 which caused PUT CONT to run during RSI pullbacks
  // in an uptrend (e.g. RSI 37 with EMA9 still above EMA20).
  // Skip when EMA is bullish — hard structural misalignment for PUT.
  // Note: r9 > 55 removed — getContPermission() already handles this via
  // RSI_REGIME_SOFT_OPPOSED. Removing the duplicate reduces log noise.
  // Symmetric source-side direction gate for PUT continuation.
  // Do not generate PUT candidates unless the EMA structure is actually bearish.
  var _skipPutCont = !emaBear;
  if(_skipPutCont){
    logSignalOncePerCandle('warn','CONT_PUT_SIDE_ALIGN','⏭ CONT PUT skipped — EMA side not bearish (source alignment guard)');
  }
  var _sidewaysPutRoute = getSidewaysContinuationDecision('PUT', { dayType:S.dayType, ltp:curClose, vwap:vw, ema9:e9, ema20:e20, r9:r9, bb:bb, curCdl:curCdl });
  if(!_skipPutCont && _sidewaysPutRoute && _sidewaysPutRoute.suppress){
    _skipPutCont = true;
    logSignalOncePerCandle('warn', _sidewaysPutRoute.code || 'SIDEWAYS_CONT_PUT', _sidewaysPutRoute.reason || '⏭ SIDEWAYS route — PUT continuation suppressed');
  }
  // RSI extreme floor: block PUT CONT when RSI is deeply oversold (< 28).
  // At RSI < 28 the dominant risk is a mean-reversion bounce, not further decline.
  // CONT PUT is a continuation setup — it requires momentum, not exhaustion.
  // The RSI-cross entry path already blocks at ≤ 28 on TREND_DAY; this aligns CONT.
  if(!_skipPutCont && r9 !== null && r9 < 28){
    _skipPutCont = true;
    logSignalOncePerCandle('warn','CONT_PUT_RSI_FLOOR','⚠ CONT PUT skipped — RSI '+r9.toFixed(1)+' < 28 (extreme oversold, bounce risk > continuation)');
  }
  if(!_skipPutCont){
  var contPutBlocked = null;
  // Fresh adaptive mode for PUT CONT — same stale-mode fix as CALL side.
  var _contAdaptiveCtxPut = {
    dayType: S.dayType, dayConfidence: S.dayConf || 0,
    liveCandles: liveCount, usableCandles: usableCount,
    candles: S.candles, rsi: r9, ema9: e9, ema9Prev: e9prev||e9, ema20: e20
  };
  if(typeof AdaptiveRsi !== 'undefined') AdaptiveRsi.getThresholds(_contAdaptiveCtxPut);
  var contModePut = (typeof AdaptiveRsi !== 'undefined' && AdaptiveRsi.session && AdaptiveRsi.session.currentMode)
    ? AdaptiveRsi.session.currentMode : getContModeName();
  var distFromE9PctPutLocal = (e9 && curClose) ? Math.abs((curClose - e9) / e9) * 100 : null;
  // VWAP sanity check: if VWAP is more than 15% away from current price it is stale
  // or from the wrong index (e.g. SENSEX VWAP when running NIFTY). Treat as null so
  // VWAP_DIST_EXTREME never fires on a data error.
  var _vwapPlausible = vw && curClose && Math.abs((curClose - vw) / vw) < 0.15;
  var distFromVwapPctPutLocal = _vwapPlausible ? Math.abs((curClose - vw) / vw) * 100 : null;
  var pullbackRejectedPutLocal = !!(curCdl && e9 && curCdl.h >= e9 * 0.9985 && curCdl.c < e9 && curCdl.c < curCdl.h);
  var lowerHighFormedLocal = !!(prevCdl && curCdl && curCdl.h <= prevCdl.h);
  // Fix (PUT symmetric): raised RSI ceiling from 40→37 (38-40 is still near neutral),
  // added r9 >= r9prev-1.0 (RSI must have stopped falling — still dropping = at trough, not confirming).
  var _rsiStabilisedPut = (r9prev !== null && r9 >= r9prev - 1.0);
  var strongBearPersistenceLocal = !!(trendRegimePut && emaBear && r9 <= 37 && r9 >= 32 && bearBarsRun >= 2 && candleFalling !== false && _rsiStabilisedPut);
  // isShortExhaustedLocal removed: r9<28 already kills _skipPutCont before this
  // code is reached. r9<20 condition was therefore unreachable. Replaced with false.
  var isShortExhaustedLocal = false;
  var vwapRejectedPutLocal = !!(curCdl && vw && curCdl.h >= vw * 0.9985 && curCdl.c < vw && curCdl.c < curCdl.o);
  var locationScorePutLocal = 0;
  if(distFromE9PctPutLocal !== null){
    if(distFromE9PctPutLocal <= 0.35) locationScorePutLocal += 0.50;
    else if(distFromE9PctPutLocal > 0.70) locationScorePutLocal -= 0.75;
  }
  if(distFromVwapPctPutLocal !== null){
    if(distFromVwapPctPutLocal <= 0.30) locationScorePutLocal += 0.35;
    else if(distFromVwapPctPutLocal > 0.80) locationScorePutLocal -= 0.50;
  }
  var ctxPut = {
    direction:'PUT', dayType:S.dayType, dayConfidence:S.dayConf || 0, trendRegime:trendRegimePut, emaBull:emaBull, emaBear:emaBear,
    emaFlat:emaFlat,  // flatness guard — blocks TREND_CONT when EMAs are oscillating not trending
    rsiRegime:getRsiDirectionalRegime(r9),
    aboveVwap:aboveVwap, belowVwap:belowVwap, persistence:strongBearPersistenceLocal,
    rsiMode:contModePut, r9:r9, extended:isShortExhaustedLocal,
    distFromE9Pct:distFromE9PctPutLocal, distFromVwapPct:distFromVwapPctPutLocal, locationScore:locationScorePutLocal,
    pullbackRejected:pullbackRejectedPutLocal, vwapRejected:vwapRejectedPutLocal,
    candleAligned:candleFalling !== false, structureGood:lowerHighFormedLocal,
    barsRun:bearBarsRun, nearDayExtreme:nearDayLow,
    squeezeBlocked:bbSqueeze, positionOpen:!!S.fnoPos, sideLocked:putSideLocked,
    badSpread:scoreSpreadPut < 0, badPremiumJump:scorePremJumpPut < 0, badPremium:false
  };
  var permPut = getContPermission(ctxPut);
  var safetyPut = getContSafetyBlock(ctxPut);
  var qualityPut = scoreContQuality(ctxPut);
  var totalPut = +(qualityPut.total + scoreContTimingPenalty(ctxPut) + (permPut.penalty||0)).toFixed(2);
  var reqPut = getContThresholds(S.dayType, contModePut);
  S._lastPermissionAudit = {
    side: 'PUT',
    source: 'TREND_CONT_PUT',
    permissionScore: permPut.permissionScore,
    permissionThreshold: permPut.permissionThreshold,
    thresholdPassed: !!permPut.thresholdPassed,
    blockedByHardRule: !!permPut.blockedByHardRule,
    hardRuleFlags: [permPut.trendOk ? '' : 'TREND', permPut.sideOk ? '' : 'EMA_SIDE_MISMATCH', permPut.modeOk ? '' : 'STRICT_MODE', permPut.extended ? 'EXTENDED' : '', permPut.extremeDistBlock ? 'VWAP_DIST_EXTREME' : ''].filter(Boolean).join('|') || '--',
    supportFlags: (permPut.supportFlags || []).join('|') || '--',
    supportCount: permPut.supportCount,
    shapeCount: permPut.shapeCount,
    regimeState: permPut.regimeState || '--',
    regimeSupport: permPut.regimeSupport ? 1 : 0,
    vwapSupport: permPut.vwapSupport ? 1 : 0,
    timingSupport: permPut.timingSupport ? 1 : 0,
    candleSupport: permPut.candleSupport ? 1 : 0,
    structureSupport: permPut.structureSupport ? 1 : 0,
    hardVwapOk: permPut.hardVwapOk ? 1 : 0,
    persistenceOk: permPut.persistenceOk ? 1 : 0,
    continuationOverrideOk: permPut.continuationOverrideOk ? 1 : 0,
    penalty: +(permPut.penalty || 0).toFixed(2),
    qualityScore: +(qualityPut.total || 0).toFixed(2),
    finalScore: totalPut,
    adaptiveThreshold: reqPut && Number.isFinite(reqPut.base) ? +reqPut.base.toFixed(2) : '--',
    failReasons: permPut.reasonText || 'OK'
  };
  var adaptivePut = getAdaptiveContThreshold(ctxPut, reqPut, totalPut);
  var qualityGatePut = getContinuationQualityGate(ctxPut, qualityPut, totalPut, adaptivePut);
  var contFreshnessPut = computeContinuationFreshness('PUT', { ltp:S.ltp, vwap:vw, r9:r9, prevCdl:prevCdl, curCdl:curCdl, allCandles:allCandles }, {
    opportunityType: (strongBearPersistenceLocal || pullbackRejectedPutLocal || vwapRejectedPutLocal) ? 'PULLBACK_RESUME' : 'IGNITION',
    reclaimActive: !!(pullbackRejectedPutLocal || vwapRejectedPutLocal),
    reclaimStrength: pullbackRejectedPutLocal ? 'ACCEPTABLE' : '',
    maturityPhase: (r9 <= 33 ? 'LATE' : 'MID'),
    exhaustionScore: isShortExhaustedLocal ? 1.4 : 0,
    lateEntry: !!(r9 <= 33 || ctxPut.nearDayExtreme),
    barsRun: bearBarsRun
  });
  var baseReentryPut = !!(trendRegimePut && getRsiDirectionalRegime(r9) === 'BEAR' && emaBear && !isShortExhaustedLocal && contModePut !== 'STRICT' && (!bbSqueeze || permPut.relaxSqueeze) && !putSideLocked && !S.fnoPos && (curCdl && prevCdl && curCdl.c < curCdl.o) && belowVwap && r9 <= 45 && r9 >= 32);
  // ── BANKNIFTY hard VWAP gate (symmetric with CALL) ───────────────────────
  // PUT requires price genuinely below VWAP. VWAP_SOFT (price above VWAP for PUT)
  // has been the sole common factor in all documented BANKNIFTY PUT losses.
  if(permPut.allow && !permPut.hardVwapOk && S.index === 'BANKNIFTY'){
    permPut.allow = false;
    permPut.reasons.push('BANKNIFTY_VWAP_HARD_REQUIRED');
    permPut.reasonText = (permPut.reasonText || '') + ',BANKNIFTY_VWAP_HARD_REQUIRED';
  }
  if(!S._dynAllowContinuation){
    contPutBlocked = null;
  } else if(S._smartDisableTrendCont){
    // Day type decayed — regime classification unreliable. Block until re-established.
    contPutBlocked = 'TREND CONT PUT blocked — day type decayed (regime unreliable)';
    logSignalOncePerCandle('warn','DECAY_BLOCK_PUT','⏸ TREND_CONT PUT blocked — day type decay active');
  } else if(S._gapDayContBlockPut){
    contPutBlocked = 'TREND CONT PUT blocked — gap-down day, chasing direction (opening RSI '+S._gapDayOpenRsi+'). CONT CALL open.';
    logSignalOncePerCandle('warn','GAP_DAY_CONT_BLOCK_PUT','⛔ Gap-down day: CONT PUT suppressed. Reversal CALL entries remain active.');
  } else if(S.isDemo && (!S.token || S.token === 'DEMO') && typeof S._newCandlesSinceRestore === 'number' && S._newCandlesSinceRestore < (S._warmupCandlesRequired || 3)){
    var _wReqP = S._warmupCandlesRequired || 3;
    contPutBlocked = 'Demo warmup — '+S._newCandlesSinceRestore+'/'+_wReqP+' new candles (CONT locked until indicators reflect current session)';
    logSignalOncePerCandle('warn','DEMO_WARMUP_PUT','⏳ CONT PUT blocked — demo warmup '+S._newCandlesSinceRestore+'/'+_wReqP+' candles');
  } else if(getBehaviorSetupPlan(S.dayType).blocked.indexOf('TREND_CONT') > -1){
    contPutBlocked = 'TREND CONT PUT blocked — behavior policy ['+(S.dayType||'UNKNOWN')+'] prefers '+getBehaviorSetupPlan(S.dayType).preferred.join(',');
    logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'PUT', source:'TREND_CONT_PUT', family:'TREND_CONT', stage:'SETUP', decision:'BLOCKED_BEHAVIOR_POLICY', score:totalPut, threshold:reqPut.base, reason:contPutBlocked, planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityPut.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxPut)||0).toFixed(2), perm:+(permPut.penalty||0).toFixed(2)} });
  } else if(contFreshnessPut.block){
    contPutBlocked = 'TREND CONT PUT blocked — '+contFreshnessPut.blockReason+' ('+contFreshnessPut.reason+')';
    logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'PUT', source:'TREND_CONT_PUT', family:'TREND_CONT', stage:'SETUP', decision:'BLOCKED_FRESHNESS', score:totalPut + contFreshnessPut.scoreAdj, threshold:reqPut.base, reason:contPutBlocked, planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityPut.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxPut)||0).toFixed(2), perm:+(permPut.penalty||0).toFixed(2)} });
  } else if(!permPut.allow && !baseReentryPut){
    // Dynamic override threshold — symmetric to CALL side.
    // For PUT: VWAP distance is price below VWAP (correct direction for PUT).
    // dist ≤ 0.80%: permissive — near VWAP, fine to override
    // dist 0.80-1.20%: moderate — need decent signal
    // dist 1.20-1.65%: strict — need strong signal
    // dist > 1.65%: blocked — too far extended even in correct direction
    var _distPut = distFromVwapPctPutLocal !== null ? distFromVwapPctPutLocal : 0;
    var _overrideThreshPut;
    if(_distPut > 1.65){
      _overrideThreshPut = null;
    } else if(_distPut > 1.20){
      _overrideThreshPut = reqPut.base + 0.25;
    } else if(_distPut > 0.80){
      _overrideThreshPut = reqPut.base - 0.75;
    } else {
      _overrideThreshPut = reqPut.base - 1.15;
    }
    // Recovery candle guard for PUT override:
    // Block if the last CLOSED candle is a recovery (bull) candle with body > 0.25%
    // of its open — this means the move we want to short has already reversed.
    // Also block if the FORMING candle's live high is already > 0.25% above its open
    // (price bouncing hard within the current bar before we even enter).
    // 0.25% ≈ 60pts on NIFTY 24000. This caught all 3 wrong-direction PUT entries
    // in session 6 (T2: 0.45% closed body, T5: 0.28% live high, T7: 0.32% live high).
    var _putRecovBodyPct = (prevCdl && prevCdl.o > 0)
      ? (prevCdl.c - prevCdl.o) / prevCdl.o * 100 : 0;
    var _putLiveBodyPct  = (curCdl && curCdl.o > 0)
      ? (curCdl.h - curCdl.o) / curCdl.o * 100 : 0;
    var _putRecoveryBlocked = (_putRecovBodyPct > 0.25) || (_putLiveBodyPct > 0.25);
    var finalPutOverride = _overrideThreshPut !== null && !_putRecoveryBlocked && S.dayType !== 'FAKE_BREAKOUT_DAY' && !!( // v68.5 A2
      trendRegimePut &&
      emaBear &&
      !isShortExhaustedLocal &&
      (!bbSqueeze || permPut.relaxSqueeze) &&
      !callSideLocked &&
      !S.fnoPos &&
      qualityGatePut.allow &&
      r9 <= 45 && r9 >= 32 &&
      totalPut >= _overrideThreshPut
    );
    if(_putRecoveryBlocked && _overrideThreshPut !== null && totalPut >= _overrideThreshPut){
      logSignalOncePerCandle('warn','PUT_RECOV_BLOCK',
        '⛔ PUT override blocked — recovery candle (prevBody:'+_putRecovBodyPct.toFixed(2)+'% liveBody:'+_putLiveBodyPct.toFixed(2)+'%) > 0.25% threshold');
    }
    if(HIGH_WR_MODE){
      finalPutOverride = false;
    }
    if(finalPutOverride){
      permPut.allow = true;
      permPut.soft = true;
      permPut.finalOverrideOk = true;
      permPut.reasonText = (permPut.reasonText || 'UNKNOWN') + ',FINAL_CONT_OVERRIDE';
      logSignalOncePerCandle('fno','SOFT_CONT_PUT','⚡ SOFT CONTINUATION ENTRY PUT (override) | ' + (permPut.reasonText||'UNKNOWN'));
    } else {
      contPutBlocked = 'TREND CONT PUT blocked — market permission failed ['+(permPut.reasonText||'UNKNOWN')+']';
    }
  } else if(safetyPut){
    contPutBlocked = 'TREND CONT PUT blocked — '+safetyPut;
  } else if(!qualityGatePut.allow){
    contPutBlocked = 'TREND CONT PUT blocked — quality filter ['+(qualityGatePut.reasonText||'UNKNOWN')+'] | '+qualityPut.parts;
  } else {
    var entryPlanPut = getContinuationEntryPlan(ctxPut, permPut, qualityGatePut, adaptivePut, totalPut, { req:reqPut });
    if(entryPlanPut.allow){
      rawSig = 'PUT';
      var adaptivePutEntry = !!entryPlanPut.adaptiveEntry;
      S._entryTier = entryPlanPut.tier;
      S._p1EarlyScalePending = (S._entryTier !== 'PREMIUM');
    S._p1EarlyEntryCandle = S.candles.length;
    S.fnoEntrySrc = 'TREND_CONT_PUT';   // suffix (_STANDARD/_PREMIUM) appended post-order — see Fix 3 below
    S._entryIntelMeta = {
      source:'TREND_CONT_PUT', tier:S._entryTier, qualityTotal:qualityPut.total,
      chaseRisk:qualityPut.chaseRisk, dayConf:S.dayConf||0, earlyEntry:false,
      mode:contModePut, direction:'PUT', qualityGate:qualityGatePut.reasonText||'OK', entryPlan:entryPlanPut.reason||'STANDARD'
    };
    conf = Math.min(92, Math.max(58, Math.round(100-r9)-3));
    reason = '[TREND CONT PUT '+S._entryTier+((adaptivePutEntry) ? ' ADAPTIVE' : '')+'] | Plan:'+(entryPlanPut.reason||'STANDARD')+' | RSI:'+r9.toFixed(1)+' | Mode:'+contModePut+' | Score:'+totalPut.toFixed(2)+' | Req:'+JSON.stringify(reqPut)+' | EffBase:'+adaptivePut.base.toFixed(2)+' | ScoreDeficitRaw:'+adaptivePut.rawDeficit.toFixed(2)+' | ScoreDeficitEff:'+adaptivePut.deficitBase.toFixed(2)+((adaptivePutEntry) ? ' | AdaptiveAdj:'+adaptivePut.adjustment.toFixed(2)+' ['+adaptivePut.parts+']' : '')+((permPut.softVwapTrendOk || permPut.vwapNearOk || permPut.vwapStretchOk) ? ' | VWAP_SOFT' : '')+((permPut.continuationOverrideOk || permPut.finalOverrideOk) ? ' | CONT_MODE_OVERRIDE' : '')+((permPut.softCandleOk) ? ' | CANDLE_SOFT' : '')+((permPut.softStructureOk) ? ' | STRUCT_SOFT' : '')+((qualityGatePut.reasonText && qualityGatePut.reasonText !== 'OK') ? ' | QF:'+qualityGatePut.reasonText : '')+' | PermScore:'+(permPut.permissionScore!==undefined?permPut.permissionScore.toFixed(2):'--')+'/'+(permPut.permissionThreshold!==undefined?permPut.permissionThreshold.toFixed(2):'--')+' | '+qualityPut.parts;
    logCont('PUT','PERMISSION | ALLOW:'+permPut.allow+' soft:'+permPut.softRetraceOk+' trendSoft:'+permPut.softTrendOk+' | MODE:'+contModePut+' | dVW:'+(distFromVwapPctPutLocal!==null?distFromVwapPctPutLocal.toFixed(2):'--')+' | pScore:'+(permPut.permissionScore!==undefined?permPut.permissionScore.toFixed(2):'--')+'/'+(permPut.permissionThreshold!==undefined?permPut.permissionThreshold.toFixed(2):'--')+' | fail:'+(permPut.reasonText||'OK'));
    logCont('PUT','QUALITY | total:'+totalPut.toFixed(2)+' | effBase:'+adaptivePut.base.toFixed(2)+' | rawDef:'+adaptivePut.rawDeficit.toFixed(2)+' | effDef:'+adaptivePut.deficitBase.toFixed(2)+' | adj:'+adaptivePut.adjustment.toFixed(2)+' | gate:'+(qualityGatePut.reasonText||'OK')+' | '+qualityPut.parts + ((permPut.softVwapTrendOk || permPut.vwapNearOk || permPut.vwapStretchOk) ? ' | VWAP_SOFT_PERMISSION' : '') + ((permPut.continuationOverrideOk || permPut.finalOverrideOk) ? ' | CONT_MODE_OVERRIDE' : '') + (permPut.softCandleOk ? ' | CANDLE_SOFT_PERMISSION' : '') + (permPut.softStructureOk ? ' | STRUCT_SOFT_PERMISSION' : '') + ((adaptivePutEntry && !baseReentryPut) ? ' | ADAPTIVE_THRESHOLD ['+adaptivePut.parts+']' : '')); 
    logCont('PUT','✅ '+S._entryTier+((adaptivePutEntry) ? ' ADAPTIVE_THRESHOLD' : '')+' ENTRY');
    logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'PUT', source:S.fnoEntrySrc||'TREND_CONT_PUT', family:'TREND_CONT', stage:'SETUP', decision:'SELECTED', score:+(totalPut + (contFreshnessPut.scoreAdj||0)).toFixed(2), threshold:adaptivePut.base, reason:reason||'', planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityPut.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxPut)||0).toFixed(2), perm:+(permPut.penalty||0).toFixed(2)} });
    } else {
      contPutBlocked = 'TREND CONT PUT blocked — tier plan '+(entryPlanPut.reason||'SKIP')+' | score '+totalPut.toFixed(2)+' < effBase '+adaptivePut.base.toFixed(2)+' (raw '+reqPut.base.toFixed(2)+') | ScoreDeficitRaw:'+adaptivePut.rawDeficit.toFixed(2)+' | ScoreDeficitEff:'+adaptivePut.deficitBase.toFixed(2)+' | '+qualityPut.parts + (adaptivePut.nearMiss ? ' | NEAR_MISS' : '');
    }
  }
  if(rawSig === 'HOLD' && !S.fnoPos && contPutBlocked){
    if(S.trendOpp && S.trendOpp.side === 'PUT'){
      S.trendOpp.missedIgnition = true;
      S.trendOpp.lastIgnitionBlockedReason = contPutBlocked;
      if(S.trendOpp.state === 'IGNITION') S.trendOpp.state = 'ACTIVE';
    }
    var _resumePut = tryTrendResumeLiveEntry('PUT', { ema9:e9, ema20:e20, ltp:S.ltp, vwap:vw, r9:r9, curCdl:curCdl, prevCdl:prevCdl, dayType:S.dayType, dayConf:+(S.dayConf||0) }, { qualityTotal:+(qualityPut.total||0), totalScore:+(totalPut||0), thresholdBase:+((adaptivePut&&adaptivePut.base)||0), r9:+(r9||0), emaAligned:!!emaBear, belowVwap:!!belowVwap, candleAligned:(candleFalling !== false) });
    if(_resumePut){
      rawSig = 'PUT';
      S._entryTier = _resumePut.tier;
      S.fnoEntrySrc = _resumePut.source;
      S._entryIntelMeta = { source:_resumePut.source, tier:S._entryTier, qualityTotal:qualityPut.total, opportunityType:'PULLBACK_RESUME', direction:'PUT', oppState:_resumePut.opp.state, pullbackDepthPct:_resumePut.opp.pullbackDepthPct, exhaustionScore:_resumePut.opp.exhaustionScore, reclaimStrength:_resumePut.opp.reclaimStrength||'', entryType:_resumePut.opp.entryType||'CONFIRMED', renewedBreak:!!_resumePut.opp.renewedBreak, renewalQualified:!!_resumePut.opp.renewalQualified, baseLate:!!_resumePut.opp.baseLate, maturityPhase:_resumePut.opp.maturityPhase||'MID' };
      conf = _resumePut.conf;
      reason = '[TREND PULLBACK RESUME PUT '+S._entryTier+' '+(_resumePut.opp.entryType||'PROBE')+'] | RSI:'+r9.toFixed(1)+' | Score:'+totalPut.toFixed(2)+' | Pullback:'+(100*_resumePut.opp.pullbackDepthPct).toFixed(1)+'% | Exh:'+(_resumePut.opp.exhaustionScore||0).toFixed(2);
      logCandidateAudit({ behavior:S.dayType||'UNKNOWN', side:'PUT', source:S.fnoEntrySrc, family:'TREND_CONT', stage:'SETUP', decision:'SELECTED', score:+(totalPut + (contFreshnessPut.scoreAdj||0)).toFixed(2), threshold:adaptivePut.base, reason:reason||'', planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','), planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(','), parts:{quality:+(qualityPut.total||0).toFixed(2), timing:+(scoreContTimingPenalty(ctxPut)||0).toFixed(2), perm:+(permPut.penalty||0).toFixed(2), opportunity:'PULLBACK_RESUME', entryType:_resumePut.opp.entryType||'PROBE', reclaimStrength:_resumePut.opp.reclaimStrength||'', pullbackDepthPct:+(_resumePut.opp.pullbackDepthPct||0).toFixed(4)} });
    } else {
      reason = contPutBlocked;
    }
  }
  } // end !_skipPutCont
}
// ══════════════════════════════════════════════════════════════════════
// END TREND CONTINUATION PUT PATH (CLEAN)
// ══════════════════════════════════════════════════════════════════════

    // ── Sticky confirmation rescue — PUT side ─────────────────────
    // Symmetric fix to the CALL sticky rescue above.
    // If fnoSigCount.PUT=1 and RSI ticked below 37 (from the >=37 required range)
    // on the confirmation tick, complete the confirmation as long as core PUT conditions
    // still hold. Lower bound 36 = one tick of leniency below 37; stays above the
    // RSI<=35 entry block in fnoTick which cancels entries at ≤35 anyway.
    if(rawSig === 'HOLD' && !S.fnoPos && (S.fnoSigCount.PUT||0) === 1 && !/^TREND_CONT_/.test(S.fnoEntrySrc||'')){
      if(r9 < 45 && r9 >= 36 && emaBear && belowVwap && candleFalling !== false){
        rawSig = 'PUT';
        reason = '[RSI] Sticky confirm — RSI '+r9.toFixed(1)+
                 ' (ticked below 37 on confirm tick, completing cross)'+
                 ' | EMA9('+e9+')<EMA20('+e20+')'+(belowVwap?' | VWAP ✓':'');
        if(!S.fnoEntrySrc || S.fnoEntrySrc === '') S.fnoEntrySrc = ((rsiV2 && rsiV2.side === 'PUT') ? rsiV2.family : 'RSI_P1');
      }
    }
    // BB breakout: prev candle closes INSIDE lower band, current closes BELOW it
    //
    // ── BB Squeeze → Breakout logic ───────────────────────────────
    // During squeeze (bbWidth < 0.4%): wait for release.
    // On squeezeBreakout + price closes BELOW lower band + volSpike + emaBear → PUT entry
    // Normal BB PUT (no prior squeeze): standard rules apply
    //
    // ── Day Low Proximity — selective logic ───────────────────────
    // Near day low raises the bar: BOTH volSpike AND emaBear required
    var nearDayLow       = S.low > 0 && curCdl && curCdl.c <= S.low * 1.005;
    // ── Near day low — three-tier gating (symmetric to near-day-high CALL) ─
    var nearLowBaseOk    = nearDayLow ? (volSpike && emaBear) : true;
    var nearLowRangeExp  = nearDayLow
      ? (curCdl && S.low > 0 && curCdl.l < S.low)   // candle low < prior session low
      : true;
    var nearLowScoreOk   = nearDayLow
      ? (entryScorePut >= getEffectiveRiskSettings().minEntryScore + 2)
      : true;
    var nearLowPutOk     = S._dynBlockNDH
      ? !nearDayLow   // block near-low entries on FAKE_BREAKOUT/SIDEWAYS days
      : nearLowBaseOk && nearLowRangeExp && nearLowScoreOk;
    // _dynBBSQOnly: block BB_NRM PUT entries on sideways days (squeeze-only)
    var bbNrmBlockedPut  = S._dynBBSQOnly;
    var bbPutBlocked     = !nearLowPutOk || !freshLowerLow;
    // BB_SQ PUT exempt from _dynBlockNDH — symmetric to CALL side.
    // A squeeze expanding at the session low is the valid bear entry.
    var bbSqPutBlocked   = !freshLowerLow;  // NDH-exempt: only structural guard applies

    // Path 1: Squeeze just released — highest priority BB PUT
    var candleBodyPut  = curCdl ? Math.abs(curCdl.c - curCdl.o) : 0;
    var largeBearBody  = candleRange > 0 && (candleBodyPut / candleRange) >= 0.5 && bearBody;

    var sqMomoPut  = (volSpike ? 1 : 0) + (largeBearBody ? 1 : 0) + (breaksPrevLow ? 1 : 0);
    var sqMomoOkP  = sqMomoPut >= 1;

    var squeezePutEntry  = squeezeBreakout && bbShortBreakStruct && emaBear && belowVwap && sqMomoOkP && !bbSqPutBlocked;
    if(rawSig==='HOLD' && squeezePutEntry){
      rawSig='PUT'; S.fnoEntrySrc='BB_SQ';
      var sqConfBaseP = sqMomoPut === 3 ? 90 :
                        sqMomoPut === 2 ? 82 : 72;
      conf = Math.min(98, Math.round(sqConfBaseP + (volRatio > 1.5 ? (volRatio-1.5)*6 : 0)));
      var sqMomoLabelP = [
        volSpike     ? 'vol:'+volRatio.toFixed(1)+'×' : null,
        largeBearBody? 'body:'+(candleBodyPut/candleRange*100).toFixed(0)+'%' : null,
        breaksPrevLow? 'prevL:₹'+prevCdlLow.toFixed(0) : null,
      ].filter(Boolean).join(' + ');
      reason='[BB SQUEEZE BREAKOUT] ▼ Bands expanded after coiling'+
             ' | Width '+(bbWidth?bbWidth.toFixed(2):'--')+'%'+
             ' | Close ₹'+curCdl.c.toFixed(0)+' < LB ₹'+bb.lower+
             ' | Momo: '+sqMomoLabelP+
             ' | EMA BEAR'+
             ' | SL ₹'+bbSLprice+' | T ₹'+bbTargetPrice;
      S.bbSL=bbSLprice; S.bbTarget=bbTargetPrice;
      S.bbFiredThisCandle = true;
      addLog('fno','🔥 BB SQUEEZE BREAKOUT PUT | Width:'+(bbWidth?bbWidth.toFixed(2):'--')+'%'+
             ' | Momo('+sqMomoPut+'/3): '+sqMomoLabelP+
             ' | Conf:'+conf+'% | SL:₹'+bbSLprice+' T:₹'+bbTargetPrice);

    // Path 2: Still inside squeeze — wait
    } else if(rawSig==='HOLD' && wasInSqueeze && bbSqueeze){
      // Already logged by CALL path above — no duplicate log needed

    // Path ROCKET PUT: Trend pullback + momentum re-entry (PUT/bear side)
    // Mirrors ROCKET CALL: RSI spikes above 50 then rockets below 37 in one candle.
    } else if(rawSig==='HOLD' &&
              (S.dayType==='TREND_DAY' || S.dayType==='GAP_TREND_DAY') &&
              !S._rocketFiredThisLeg &&
              !S._smartDisableP1Early &&
              r9prev > 50 &&
              r9 < 37 &&
              (r9prev - r9) >= 15 &&
              curCdl && curCdl.c < (curCdl.h + curCdl.l) / 2 &&
              (function(){
                // Issue 5 fix (PUT mirror): same session range maturity guard as CALL.
                // Require S.high - S.low > 80% of 5-bar true ATR before Rocket fires.
                // Ensures sessL is a meaningful reference point, not a 2-candle thin low.
                // A fast bear gap-trend day with 80pt range at candle 3 passes immediately.
                // Does NOT use minimum candle count — avoids blocking fast-moving days.
                var dayRange = (S.high > 0 && S.low > 0) ? (S.high - S.low) : 0;
                var atr5P = trueAtr(liveCandles, Math.min(5, liveCandles.length - 1));
                if(!atr5P || atr5P <= 0) return dayRange > 0;
                var rangeMatureP = dayRange >= atr5P * 0.80;
                var sessL = liveCandles.length > 1
                  ? Math.min.apply(null, liveCandles.slice(0,-1).map(function(c){return c.l;}))
                  : Infinity;
                var notAtSessLow = sessL === Infinity || curCdl.c > sessL;
                return rangeMatureP && notAtSessLow;
              })() &&
              emaBear &&
              emaSlope9 !== null && emaSlope9 < 0 &&
              volSpike &&
              vwapDist < 1.5){
      // Bug 1 fix: add scoreHTF + scoreFlowPut — mirrors CALL rktScore.
      // These were omitted, giving PUT a structurally lower max score than CALL.
      var rktScoreP = scoreEmaPut + scoreVwapPut + scoreVol + scoreAdx
                    + scoreHTF + scoreFlowPut
                    + scoreSpreadPut + scorePremJumpPut;

      // Fibonacci retracement score — symmetric to CALL.
      // PUT: measures how far price rallied back into the 38.2-50% Fib zone
      // of the most recent bearish impulse leg before the RSI rocket fired.
      var fibPut = computeFibScore('PUT', liveCandles, curCdl, S.high, S.low);
      rktScoreP = +(rktScoreP + fibPut.score).toFixed(2);

      // Bug 3 fix: apply modeAdj.bonus — mirrors CALL rktScoreAdj = rktScore + modeAdj.bonus.
      // PUT was using raw score vs threshold, missing the mode-based boost in OPENING mode.
      var modeAdjP     = getModeAdjustments('RSI_ROCKET', mode, 'PUT');
      var rktScorePAdj = rktScoreP + modeAdjP.bonus;
      var rktMinScoreP = modeAdjP.threshold;
      var modeLabelRktP = mode === 'OPENING' ? '[🚀OPEN]' :
                          mode === 'TRANSITION' ? '[⚖️TRANS]' : mode === 'LATE_SESSION' ? '[⏰LATE]' : '[🧠STRUCT]';

      // Bug 2 fix: 4-phase warmup gate — mirrors CALL block exactly.
      // PUT was firing without phase vetting in Phase 1 (early session).
      if(rktScorePAdj >= rktMinScoreP){
        if(typeof FourPhaseWarmup !== 'undefined'){
          var liveCountRktP = S.candles.filter(function(c){return !c.historical;}).length;
          if(!FourPhaseWarmup.isEntryTypeAllowed('RSI_ROCKET', rktScorePAdj)){
            reason = '⛔ Phase filter: RSI_ROCKET PUT blocked in Phase '+FourPhaseWarmup.getCurrentPhase(liveCountRktP)+' | Score:'+rktScorePAdj.toFixed(1);
          } else {
            rawSig='PUT'; S.fnoEntrySrc='RSI_ROCKET';
            S._rocketFiredThisLeg = true;
            S._p1EarlyScalePending = true;
            S._p1EarlyEntryCandle  = S.candles.length;
            conf = Math.min(85, Math.round(50 + (r9prev - r9)));
            reason='[RSI ROCKET] Trend pullback re-entry (PUT) '+modeLabelRktP+
                   ' | RSI: '+r9prev+'→'+r9+' (drop '+(r9prev-r9).toFixed(1)+')'+
                   ' | Close ₹'+curCdl.c.toFixed(0)+' below midpoint'+
                   ' | EMA bear+slope | Vol '+volRatio.toFixed(2)+'×'+
                   ' | VWAPdist '+vwapDist.toFixed(2)+'%'+
                   (modeAdjP.bonus!==0?' | ROCKET:+'+modeAdjP.bonus.toFixed(1):'')+
                   ' | '+fibPut.label+
                   ' | Score:'+rktScorePAdj.toFixed(1)+'/'+rktMinScoreP+' | Half lots';
            logSignalOncePerCandle('fno','RSI_ROCKET_PUT',
              '🚀 RSI ROCKET PUT '+modeLabelRktP+' — pullback re-entry | RSI:'+r9prev+'→'+r9+
              ' | '+fibPut.label+' | score:'+rktScorePAdj.toFixed(1)+'/'+rktMinScoreP+' | '+S.dayType);
          }
        } else {
          rawSig='PUT'; S.fnoEntrySrc='RSI_ROCKET';
          S._rocketFiredThisLeg = true;
          S._p1EarlyScalePending = true;
          S._p1EarlyEntryCandle  = S.candles.length;
          conf = Math.min(85, Math.round(50 + (r9prev - r9)));
          reason='[RSI ROCKET] Trend pullback re-entry (PUT) '+modeLabelRktP+
                 ' | RSI: '+r9prev+'→'+r9+' (drop '+(r9prev-r9).toFixed(1)+')'+
                 ' | Close ₹'+curCdl.c.toFixed(0)+' below midpoint'+
                 ' | EMA bear+slope | Vol '+volRatio.toFixed(2)+'×'+
                 ' | VWAPdist '+vwapDist.toFixed(2)+'%'+
                 (modeAdjP.bonus!==0?' | ROCKET:+'+modeAdjP.bonus.toFixed(1):'')+
                 ' | '+fibPut.label+
                 ' | Score:'+rktScorePAdj.toFixed(1)+'/'+rktMinScoreP+' | Half lots';
          logSignalOncePerCandle('fno','RSI_ROCKET_PUT',
            '🚀 RSI ROCKET PUT '+modeLabelRktP+' — pullback re-entry | RSI:'+r9prev+'→'+r9+
            ' | '+fibPut.label+' | score:'+rktScorePAdj.toFixed(1)+'/'+rktMinScoreP+' | '+S.dayType);
        }
      } else {
        reason='RSI ROCKET PUT skipped — score '+rktScorePAdj.toFixed(1)+' < '+rktMinScoreP+
               ' '+modeLabelRktP+' | RSI drop: '+r9prev+'→'+r9;
      }

    // Path 3: Normal (non-squeeze) BB PUT breakdown
    } else if(rawSig==='HOLD' && bbNrmShortBreak && belowVwap && !bbPutBlocked && !bbNrmBlockedPut && !bbAlreadyFired){
      var isNearLowEntry = nearDayLow;
      rawSig='PUT'; S.fnoEntrySrc= isNearLowEntry ? 'BB_NRM_NDL' : 'BB_NRM';
      conf  = Math.max(65, Math.min(95, Math.round(65+(volRatio-1.5)*10)));
      if(isNearLowEntry) conf = Math.max(60, conf - 8);
      reason='[BB] SHORT BREAKOUT ▼'+
             ' | Close ₹'+curCdl.c.toFixed(0)+' < LB ₹'+bb.lower+
             ' | Vol '+volRatio.toFixed(1)+'×avg'+
             (nearDayLow?' | ⚠ Near day low ₹'+S.low.toFixed(0)+
               ' | RangeExp:'+(nearLowRangeExp?'✓ new L:₹'+curCdl.l.toFixed(0):'✗')+
               ' | Score:'+entryScorePut+'/'+getEffectiveRiskSettings().minEntryScore+' req'+(isNearLowEntry?'+2':''):'')+
             ' | SL ₹'+bbSLprice+' | T ₹'+bbTargetPrice+
             (emaBearCross?' | 🔴EMA BEAR CROSS':'')+
             (isNearLowEntry?' | HALF LOTS':'');
      S.bbSL=bbSLprice; S.bbTarget=bbTargetPrice;
      S.bbFiredThisCandle = true;
      addLog('fno','📊 BB SHORT'+(isNearLowEntry?' [NEAR LOW — half lots]':'')+
             ' | LB:₹'+bb.lower+' Vol:'+volRatio.toFixed(1)+'×'+
             ' SL:₹'+bbSLprice+' T:₹'+bbTargetPrice+
             (isNearLowEntry?' | NewL:'+curCdl.l.toFixed(0)+' < sessL:'+S.low.toFixed(0):''));

    } else if(bbNrmShortBreak && (bbPutBlocked || bbNrmBlockedPut)){
      reason = bbNrmBlockedPut && !bbPutBlocked
        ? 'BB SHORT skipped — BB_NRM disabled on '+S.dayType+' (squeeze-only day)'
        : !nearLowPutOk && nearDayLow && S._dynBlockNDH
        ? 'BB SHORT skipped — near day low entries BLOCKED on '+S.dayType
        : !nearLowPutOk && nearDayLow
        ? 'BB SHORT skipped — near day low ₹'+S.low.toFixed(0)+' failed: '+
          (!nearLowBaseOk   ? 'missing vol/EMA ('+volRatio.toFixed(1)+'× '+(emaBear?'EMA✓':'EMA✗')+')' :
           !nearLowRangeExp ? 'no fresh range expansion (candle L:₹'+(curCdl?curCdl.l.toFixed(0):'--')+' ≥ sess L:₹'+S.low.toFixed(0)+')' :
           !nearLowScoreOk  ? 'score '+entryScorePut+' < '+(getEffectiveRiskSettings().minEntryScore+2)+' required near lows' :
                               'near-low gate failed')
        : 'BB SHORT skipped — no fresh lower low after last PUT exit ['+S.lastExitQuality+'] (₹'+S.lastExitIndex.toFixed(0)+')';
    } else if(bbNrmShortBreak && !belowVwap){
      reason='BB SHORT skipped — price above VWAP';
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // EXIT SIGNALS — entry-source-aware, immediate (bypass 2-tick confirmation)
  //
  //   Each entry source has its own exit contract:
  //
  //   RSI_P1 (confirmed RSI cross + EMA structure):
  //     Hold as long as EMA structure is intact and VWAP is held.
  //     RSI≥65 is a SECONDARY signal — only exit if EMA also agrees.
  //     Trail via checkSLTG at 1R partial / 1.2R trail activation.
  //
  //   RSI_P2 (early EMA-cross entry, lower conviction):
  //     RSI overbought (≥65) exits immediately — no waiting.
  //     EMA structure loss OR VWAP loss exits immediately.
  //     Trail via checkSLTG at 0.8R partial (tighter than RSI_P1).
  //
  //   BB_SQ / BB_NRM (breakout entries):
  //     RSI≥65 is NOT a primary exit — breakouts can run RSI high legitimately.
  //     Primary exits: BB re-entry (price back inside bands), trailing SL,
  //     lower-high + lower-close structure break (2 closes making LH/LC = trend done).
  //     BB SL / BB Target remain hard exits for both.
  //     RSI acts as secondary: only exit on RSI if EMA has also reversed.
  //
  //   Universal hard exits (all sources):
  //     BB SL hit, BB Target hit — always exit immediately.
  //     EMA hard reversal (cross, not just structure) — always exit.
  //
  // ═══════════════════════════════════════════════════════════════
  if(S.fnoPos && S.fnoPos.type==='CALL'){
    var callPrem   = S.fnoCeLtp;
    var entryPrem  = S.fnoPos.entryPrice;
    var callPnlAmt = (callPrem - entryPrem) * S.fnoPos.remainQty; // Fix #22: remainQty reflects actual open contracts after any partial exit
    var exitSrc    = getOpenTradeSetupType(S.fnoPos);  // 'RSI_P1'|'RSI_P2'|'BB_SQ'|'BB_NRM'

    // ── Universal hard exits (apply to ALL sources) ──────────────
    var bbTargHit = (S.bbTarget > 0 && S.ltp >= S.bbTarget);
    var bbSLHit   = (S.bbSL > 0 && S.ltp <= S.bbSL);
    var emaBearHard = emaBearCross;  // actual cross — not just state

    if(bbSLHit || bbTargHit || emaBearHard){
      rawSig = 'EXIT_CALL'; conf = 100; S.fnoSigCount.EXIT_CALL = 2;
      reason = bbSLHit   ? '⛔ BB SL ₹'+S.bbSL+' | P&L ₹'+callPnlAmt.toFixed(0) :
               bbTargHit ? '🎯 BB Target ₹'+S.bbTarget+' | P&L ₹'+callPnlAmt.toFixed(0) :
                           '🔴 EMA BEAR CROSS (hard reversal) | P&L ₹'+callPnlAmt.toFixed(0);

    // ── RSI_P1: hold through RSI unless EMA structure also fails ─
    // On TREND_DAY / GAP_TREND_DAY RSI 65–71 is momentum — don't exit until 72.
    // On VOLATILE_EXPIRY_DAY allow up to 68. All other days: 65.
    } else if(exitSrc === 'RSI_P1' || exitSrc === 'RSI_P1_EARLY' || exitSrc === 'RSI_PULLBACK_CALL' || exitSrc === 'RSI_PULLBACK_CALL_EARLY' || exitSrc === 'RSI_REVERSAL_CALL'){
      var _p1DayType  = S.dayType || 'UNKNOWN';
      var _p1RsiExit  = (_p1DayType === 'TREND_DAY' || _p1DayType === 'GAP_TREND_DAY') ? 72
                      : (_p1DayType === 'VOLATILE_EXPIRY_DAY') ? 68
                      : 65;
      var rsiObP1    = (r9 >= _p1RsiExit);
      var emaLostP1  = emaBear;
      // ML-5 fix: VWAP loss requires last CLOSED candle to have closed below VWAP.
      // Symmetric to Issue F fix applied to PUT — single-tick dips below VWAP
      // mid-candle were killing CALL trades that recovered within the same bar.
      var vwapLostP1 = (vw && S.ltp < vw && prevCdl && prevCdl.c < vw);
      var exitP1 = (rsiObP1 && emaLostP1) || vwapLostP1;
      if(exitP1){
        rawSig = 'EXIT_CALL'; conf = 100; S.fnoSigCount.EXIT_CALL = 2;
        reason = (rsiObP1 && emaLostP1)
          ? 'RSI_P1 EXIT — RSI≥'+_p1RsiExit+' ('+r9.toFixed(1)+') + EMA structure lost ['+_p1DayType+'] | P&L ₹'+callPnlAmt.toFixed(0)
          : 'RSI_P1 EXIT — VWAP lost ₹'+vw.toFixed(0)+' | P&L ₹'+callPnlAmt.toFixed(0);
      }

    // ── TREND_CONT_CALL: Bullish continuation exit (NOT mirrored PUT) ──
    // ADJUSTMENT 3: Bullish-specific exit conditions
    // Use indexOf so TREND_CONT_CALL_STANDARD and TREND_CONT_CALL_PREMIUM both match.
    // exitSrc === 'TREND_CONT_CALL' never matched the suffixed variants — Bug A.
    } else if(exitSrc.indexOf('TREND_CONT_CALL') === 0){
      var currentPremium = getOpenPositionPremium();

      // ── Dynamic RSI retrace exit ─────────────────────────────────────────
      var _entryRsiC   = (S.fnoPos.entryRsi !== null && S.fnoPos.entryRsi !== undefined)
                         ? S.fnoPos.entryRsi : 55;
      var _rsiGainC    = S.rsiPeak - _entryRsiC;
      var _tradeAgeC   = (Date.now() - S.fnoPos.entryTimestamp) / 1000;
      var _retraceRatioC = 0.50;
      var _dayConf = S.dayConf || 0;
      if(S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY'){
        if(_dayConf >= 80) _retraceRatioC += 0.10;
        else if(_dayConf >= 60) _retraceRatioC += 0.05;
      } else if(S.dayType === 'VOLATILE_EXPIRY_DAY'){
        _retraceRatioC -= 0.10;
      }
      if(_tradeAgeC >= 300) _retraceRatioC += 0.10;
      else if(_tradeAgeC >= 120) _retraceRatioC += 0.05;
      _retraceRatioC = Math.max(0.40, Math.min(0.70, _retraceRatioC));

      var _rsiExitLevelC = S.rsiPeak - (_rsiGainC * _retraceRatioC);
      var _rsiRetraceActiveC = _rsiGainC >= 5;
      var rsiWeakeningCont = _rsiRetraceActiveC && (r9 <= _rsiExitLevelC);
      var emaBearCont      = emaBear;
      var vwapBlwCont      = (vw && S.ltp < vw && S.fnoPos._wentAboveVwap && prevCdl && prevCdl.c < vw);
      var provedMoveHit    = (currentPremium >= S.profitTarget_05R);
      if(provedMoveHit && !S.fnoPos._provedTrade){
        S.fnoPos._provedTrade = true;
        S.fnoPos._provedAt = Date.now();
        S.fnoPos._proofPeakPremium = currentPremium;
        S.fnoPos._proofPeakIndex = S.ltp;
        S.fnoPos._proofStallTicks = 0;
      }

      if(!S._exitCheckState) S._exitCheckState = {};
      if(provedMoveHit && !S._exitCheckState.provedTrade){
        addLog('exit', 'EXIT CHECK — trade proved (+0.5R seen) at ₹' + currentPremium.toFixed(2));
        S._exitCheckState.provedTrade = true;
      }
      if(vwapBlwCont && !S._exitCheckState.vwap){
        addLog('exit', 'EXIT CHECK — VWAP lost (₹' + S.ltp.toFixed(0) + ' < ₹' + vw.toFixed(0) + ')');
        S._exitCheckState.vwap = true;
      }
      if(emaBearCont && !S._exitCheckState.ema){
        var e9 = ema(S.candles.map(function(c){return c.c;}), 9);
        var e20 = ema(S.candles.map(function(c){return c.c;}), 20);
        addLog('exit', 'EXIT CHECK — EMA bear structure (EMA9:₹' + e9.toFixed(0) + ' < EMA20:₹' + e20.toFixed(0) + ')');
        S._exitCheckState.ema = true;
      }
      var structureConfirmCont = vwapBlwCont || emaBearCont || (prevCdl && prevCdl.c < prevCdl.o);
      if(rsiWeakeningCont && structureConfirmCont && !S._exitCheckState.rsiWeaken){
        addLog('exit', 'EXIT CHECK — RSI retrace + structure ('+r9.toFixed(1)+' ≤ '+_rsiExitLevelC.toFixed(1)+
               ') peak:'+S.rsiPeak.toFixed(1)+' entry:'+_entryRsiC.toFixed(1)+
               ' ratio:'+(_retraceRatioC*100).toFixed(0)+'%');
        S._exitCheckState.rsiWeaken = true;
      }

      var tradeAge = (Date.now() - S.fnoPos.entryTime) / 1000;
      var currentGross = (currentPremium - S.fnoPos.entryPrice) * S.fnoPos.remainQty;
      var cfg = getFnoCfg();
      var bid = S.fnoCeBid;
      var ask = S.fnoCeAsk;
      var ltp = S.fnoCeLtp || currentPremium;
      var currentSpreadPct = getSpreadPct(bid, ask, ltp);
      var volRatio = (S._rsiSnapshot && S._rsiSnapshot.volRatio != null) ? S._rsiSnapshot.volRatio : null;
      var slippagePct = estimateSlippagePct(currentSpreadPct, currentPremium, volRatio, cfg);
      var lotSize = (IDX[S.index] || IDX.NIFTY).lot;
      var exitCostEst = estimateTradeCost({
        premium: currentPremium,
        lots: S.fnoPos.lots || 1,
        lotSize: lotSize,
        spreadPct: currentSpreadPct,
        slippagePct: slippagePct
      }, cfg);
      var minExitNetBuffer = exitCostEst.exitCost * 1.2;
      var isStructureBreak = vwapBlwCont || emaBearCont;
      var rsiExitReady = rsiWeakeningCont && structureConfirmCont && S.fnoPos._provedTrade;
      var exitCCont = false;
      if(isStructureBreak){
        exitCCont = true;
      } else if(tradeAge < 60){
        if(rsiExitReady && !S._exitCheckState.minHoldBlock){
          addLog('exit', '⏰ Holding TREND_CONT through first '+tradeAge.toFixed(0)+'s — waiting for stronger confirmation');
          S._exitCheckState.minHoldBlock = true;
        }
      } else if(rsiExitReady){
        if(currentGross > 0 && currentGross < minExitNetBuffer){
          if(!S._exitCheckState.minProfitBlock){
            addLog('exit', '💰 Skipping tiny discretionary exit — profit ₹' + currentGross.toFixed(0) +
                           ' < exit cost ₹' + minExitNetBuffer.toFixed(0));
            S._exitCheckState.minProfitBlock = true;
          }
        } else {
          exitCCont = true;
        }
      }
      
      if(exitCCont){
        rawSig = 'EXIT_CALL'; conf = 100; S.fnoSigCount.EXIT_CALL = 2;
        reason = vwapBlwCont      ? 'TREND_CONT EXIT — VWAP lost ₹'+vw.toFixed(0)+' | P&L ₹'+callPnlAmt.toFixed(0) :
                 emaBearCont      ? 'TREND_CONT EXIT — EMA bear structure | P&L ₹'+callPnlAmt.toFixed(0) :
                                    'TREND_CONT EXIT — RSI retrace + structure '+r9.toFixed(1)+'≤'+_rsiExitLevelC.toFixed(1)+' | P&L ₹'+callPnlAmt.toFixed(0);
      }

    // ── RSI_P2: tighter — RSI alone or any structure loss exits ──
    // P2 is an early/unconfirmed entry so stricter than P1, but still day-type aware.
    // TREND_DAY / GAP_TREND_DAY: allow up to 68 (was 65) before RSI alone exits.
    } else if(exitSrc === 'RSI_P2'){
      var _p2DayType  = S.dayType || 'UNKNOWN';
      var _p2RsiExit  = (_p2DayType === 'TREND_DAY' || _p2DayType === 'GAP_TREND_DAY') ? 68 : 65;
      var rsiObP2   = (r9 >= _p2RsiExit);
      var emaLostP2 = emaBear;
      var vwapLostP2= (vw && S.ltp < vw);
      if(rsiObP2 || emaLostP2 || vwapLostP2){
        rawSig = 'EXIT_CALL'; conf = 100; S.fnoSigCount.EXIT_CALL = 2;
        reason = rsiObP2   ? 'RSI_P2 EXIT — RSI≥'+_p2RsiExit+' ('+r9.toFixed(1)+') ['+_p2DayType+'] | P&L ₹'+callPnlAmt.toFixed(0) :
                 emaLostP2 ? 'RSI_P2 EXIT — EMA structure lost | P&L ₹'+callPnlAmt.toFixed(0) :
                             'RSI_P2 EXIT — VWAP lost ₹'+vw.toFixed(0)+' | P&L ₹'+callPnlAmt.toFixed(0);
      }

    // ── BB_SQ / BB_NRM: RSI has NO hard exit authority ────────────
    // RSI can stay pinned ≥65 for many bars on genuine trend days.
    // Exiting on RSI alone (or even RSI+EMA) cuts the exact moves that
    // pay for the losers. Structure and price action are the only hard exits.
    } else if(exitSrc === 'BB_SQ' || exitSrc === 'BB_PRE' || exitSrc === 'BB_NRM' || exitSrc === 'BB_NRM_NDH' || exitSrc === 'BB_NRM_NDL'){
      // Primary hard exit 1: BB midline loss — trend centre lost
      var bbMidLoss  = (bb && S.ltp < bb.mid);
      // Primary hard exit 2: price re-entered bands after breakout.
      // BB_PRE is explicitly excluded — it enters INSIDE the squeeze so
      // fnoEntryBBUpper > entry price from tick 0, making this check always
      // true and causing an instant exit. Only applies to BB_SQ/NRM which
      // enter ABOVE the upper band where a retreat inside is a real failure.
      var bbReEntry  = (exitSrc !== 'BB_PRE') &&
                       (bb && S.fnoEntryBBUpper > 0 && S.ltp < S.fnoEntryBBUpper);
      // Primary hard exit 3: lower-high + lower-close on 2 consecutive closes
      var recentCdls = S.candles.slice(-3);
      var lhBreak = false;
      if(recentCdls.length >= 2){
        var prevH  = recentCdls[recentCdls.length-2].h;
        var curH   = recentCdls[recentCdls.length-1].h;
        var prevC  = recentCdls[recentCdls.length-2].c;
        var curC   = recentCdls[recentCdls.length-1].c;
        lhBreak = (curH < prevH) && (curC < prevC);
      }

      // RSI overextension — WARNING only, not an exit trigger.
      // Log once per threshold crossing so the log isn't spammed.
      if(r9 >= 75 && !S.fnoPos._bbRsiWarn75){
        S.fnoPos._bbRsiWarn75 = true;
        addLog('warn','⚠ BB CALL ['+exitSrc+'] — RSI '+r9.toFixed(1)+
               ' ≥75 (overextended). NOT exiting — monitoring structure.'+
               ' Partial booking will trigger if configured.');
      }
      if(r9 >= 80 && !S.fnoPos._bbRsiWarn80){
        S.fnoPos._bbRsiWarn80 = true;
        addLog('warn','⚠ BB CALL ['+exitSrc+'] — RSI '+r9.toFixed(1)+
               ' ≥80 (extreme). Consider tightening trail manually.');
      }

      // BB_PRE-specific exits: no band breakout occurred so re-entry check is
      // excluded (Fix A). Instead, watch for squeeze resolving bearishly via
      // EMA reversal or RSI fading back below 48 (momentum not following through).
      var bbPreEmaExit = (exitSrc === 'BB_PRE') && emaBear;
      var bbPreRsiExit = (exitSrc === 'BB_PRE') && (r9 < 48);

      if(bbMidLoss || bbReEntry || lhBreak || bbPreEmaExit || bbPreRsiExit){
        rawSig = 'EXIT_CALL'; conf = 100; S.fnoSigCount.EXIT_CALL = 2;
        reason = bbMidLoss    ? 'BB EXIT — price below BB midline ₹'+bb.mid.toFixed(0)+' | P&L ₹'+callPnlAmt.toFixed(0) :
                 bbReEntry    ? 'BB EXIT — price re-entered bands below ₹'+S.fnoEntryBBUpper.toFixed(0)+' | P&L ₹'+callPnlAmt.toFixed(0) :
                 bbPreEmaExit ? 'BB_PRE EXIT — EMA turned bearish (squeeze not resolved bullishly) | P&L ₹'+callPnlAmt.toFixed(0) :
                 bbPreRsiExit ? 'BB_PRE EXIT — RSI faded below 48 (momentum lost pre-breakout) | P&L ₹'+callPnlAmt.toFixed(0) :
                                'BB EXIT — lower-high + lower-close structure break | P&L ₹'+callPnlAmt.toFixed(0);
      }

    // ── Fallback: unknown source → original flat logic ────────────
    } else {
      var rsiExitHit  = (r9 >= 65);
      var trailingHit = (S.rsiPeak >= 65 && r9 <= S.rsiPeak - 5);
      var bbMidExitFb = (bb && S.ltp < bb.mid && S.fnoPos.bbEntry);
      if(rsiExitHit || trailingHit || emaBear || bbMidExitFb){
        rawSig = 'EXIT_CALL'; conf = 100; S.fnoSigCount.EXIT_CALL = 2;
        reason = rsiExitHit  ? 'RSI≥65 | P&L ₹'+callPnlAmt.toFixed(0) :
                 emaBear     ? 'EMA structure lost | P&L ₹'+callPnlAmt.toFixed(0) :
                 bbMidExitFb ? 'BB midline | P&L ₹'+callPnlAmt.toFixed(0) :
                               'Trailing 5pt from peak '+S.rsiPeak.toFixed(1)+' | P&L ₹'+callPnlAmt.toFixed(0);
      }
    }
  }

  // ── PUT exits — symmetric mirror ─────────────────────────────
  if(S.fnoPos && S.fnoPos.type==='PUT'){
    var putPrem    = S.fnoPeLtp;
    var entryPremP = S.fnoPos.entryPrice;
    var putPnlAmt  = (putPrem - entryPremP) * S.fnoPos.remainQty; // Fix #22: remainQty reflects actual open contracts after any partial exit
    var exitSrcP   = getOpenTradeSetupType(S.fnoPos);

    // Universal hard exits
    var bbTargHitP = (S.bbTarget > 0 && S.ltp <= S.bbTarget);
    var bbSLHitP   = (S.bbSL > 0 && S.ltp >= S.bbSL);
    var emaBullHard = emaBullCross;

    if(bbSLHitP || bbTargHitP || emaBullHard){
      rawSig = 'EXIT_PUT'; conf = 100; S.fnoSigCount.EXIT_PUT = 2;
      reason = bbSLHitP   ? '⛔ BB SL ₹'+S.bbSL+' | P&L ₹'+putPnlAmt.toFixed(0) :
               bbTargHitP ? '🎯 BB Target ₹'+S.bbTarget+' | P&L ₹'+putPnlAmt.toFixed(0) :
                            '🟢 EMA BULL CROSS (hard reversal) | P&L ₹'+putPnlAmt.toFixed(0);

    } else if((exitSrcP === 'RSI_P1' || exitSrcP === 'RSI_P1_EARLY' || exitSrcP === 'RSI_BOUNCE_PUT' || exitSrcP === 'RSI_BOUNCE_PUT_EARLY' || exitSrcP === 'RSI_REVERSAL_PUT')){
      var _p1PDayType = S.dayType || 'UNKNOWN';
      var _p1PRsiExit = (_p1PDayType === 'TREND_DAY' || _p1PDayType === 'GAP_TREND_DAY') ? 28
                      : (_p1PDayType === 'VOLATILE_EXPIRY_DAY') ? 32
                      : 35;
      var rsiOsP1    = (r9 <= _p1PRsiExit);
      var emaBullP1  = emaBull;
      // Issue F fix: VWAP reclaim requires the last CLOSED candle to have closed
      // above VWAP, not just a single tick. Mid-candle spikes through VWAP were
      // killing trades that had valid structure — next candle went back below VWAP.
      var vwapAbvP1  = (vw && S.ltp > vw && prevCdl && prevCdl.c > vw);
      var exitPP1    = (rsiOsP1 && emaBullP1) || vwapAbvP1;
      if(exitPP1){
        rawSig = 'EXIT_PUT'; conf = 100; S.fnoSigCount.EXIT_PUT = 2;
        reason = (rsiOsP1 && emaBullP1)
          ? 'RSI_P1 PUT EXIT — RSI≤'+_p1PRsiExit+' ('+r9.toFixed(1)+') + EMA bull structure ['+_p1PDayType+'] | P&L ₹'+putPnlAmt.toFixed(0)
          : 'RSI_P1 PUT EXIT — VWAP reclaimed ₹'+vw.toFixed(0)+' | P&L ₹'+putPnlAmt.toFixed(0);
      }

    // Use indexOf so TREND_CONT_PUT_STANDARD and TREND_CONT_PUT_PREMIUM both match.
    } else if(exitSrcP.indexOf('TREND_CONT_PUT') === 0){
      // STEP 3: Separate exit family for TREND_CONT_PUT
      var currentPremium = getOpenPositionPremium();
      var _entryRsiP   = (S.fnoPos.entryRsi !== null && S.fnoPos.entryRsi !== undefined)
                         ? S.fnoPos.entryRsi : 45;
      var _rsiTroughP  = S.rsiPeak;
      var _rsiDropP    = _entryRsiP - _rsiTroughP;
      var _tradeAgeP   = (Date.now() - S.fnoPos.entryTimestamp) / 1000;

      var _retraceRatioP = 0.50;
      var _dayConfP = S.dayConf || 0;
      if(S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY'){
        if(_dayConfP >= 80) _retraceRatioP += 0.10;
        else if(_dayConfP >= 60) _retraceRatioP += 0.05;
      } else if(S.dayType === 'VOLATILE_EXPIRY_DAY'){
        _retraceRatioP -= 0.10;
      }
      if(_tradeAgeP >= 300) _retraceRatioP += 0.10;
      else if(_tradeAgeP >= 120) _retraceRatioP += 0.05;
      _retraceRatioP = Math.max(0.40, Math.min(0.70, _retraceRatioP));

      var _rsiExitLevelP    = _rsiTroughP + (_rsiDropP * _retraceRatioP);
      var _rsiRetraceActiveP = _rsiDropP >= 5;
      var rsiRecoveryCont   = _rsiRetraceActiveP && (r9 >= _rsiExitLevelP);
      var emaBullCont       = emaBull;
      var vwapAbvCont       = (vw && S.ltp > vw && S.fnoPos._wentBelowVwap && prevCdl && prevCdl.c > vw);
      var provedMoveHit     = (currentPremium >= S.profitTarget_05R);
      if(provedMoveHit && !S.fnoPos._provedTrade){
        S.fnoPos._provedTrade = true;
        S.fnoPos._provedAt = Date.now();
        S.fnoPos._proofPeakPremium = currentPremium;
        S.fnoPos._proofPeakIndex = S.ltp;
        S.fnoPos._proofStallTicks = 0;
      }

      if(!S._exitCheckState) S._exitCheckState = {};
      if(provedMoveHit && !S._exitCheckState.provedTrade){
        addLog('exit', 'EXIT CHECK — trade proved (+0.5R seen) at ₹' + currentPremium.toFixed(2));
        S._exitCheckState.provedTrade = true;
      }
      if(vwapAbvCont && !S._exitCheckState.vwap){
        addLog('exit', 'EXIT CHECK — VWAP reclaimed (₹' + S.ltp.toFixed(0) + ' > ₹' + vw.toFixed(0) + ')');
        S._exitCheckState.vwap = true;
      }
      if(emaBullCont && !S._exitCheckState.ema){
        var e9 = ema(S.candles.map(function(c){return c.c;}), 9);
        var e20 = ema(S.candles.map(function(c){return c.c;}), 20);
        addLog('exit', 'EXIT CHECK — EMA bull structure (EMA9:₹' + e9.toFixed(0) + ' > EMA20:₹' + e20.toFixed(0) + ')');
        S._exitCheckState.ema = true;
      }
      var structureConfirmPut = vwapAbvCont || emaBullCont || (prevCdl && prevCdl.c > prevCdl.o);
      if(rsiRecoveryCont && structureConfirmPut && !S._exitCheckState.rsiRecover){
        addLog('exit', 'EXIT CHECK — RSI retrace + structure ('+r9.toFixed(1)+' ≥ '+_rsiExitLevelP.toFixed(1)+
               ') trough:'+_rsiTroughP.toFixed(1)+' entry:'+_entryRsiP.toFixed(1)+
               ' ratio:'+(_retraceRatioP*100).toFixed(0)+'%');
        S._exitCheckState.rsiRecover = true;
      }

      var tradeAge = (Date.now() - S.fnoPos.entryTime) / 1000;
      var currentGross = (currentPremium - S.fnoPos.entryPrice) * S.fnoPos.remainQty;
      var cfg = getFnoCfg();
      var bid = S.fnoPeBid;
      var ask = S.fnoPeAsk;
      var ltp = S.fnoPeLtp || currentPremium;
      var currentSpreadPct = getSpreadPct(bid, ask, ltp);
      var volRatio = (S._rsiSnapshot && S._rsiSnapshot.volRatio != null) ? S._rsiSnapshot.volRatio : null;
      var slippagePct = estimateSlippagePct(currentSpreadPct, currentPremium, volRatio, cfg);
      var lotSize = (IDX[S.index] || IDX.NIFTY).lot;
      var exitCostEst = estimateTradeCost({
        premium: currentPremium,
        lots: S.fnoPos.lots || 1,
        lotSize: lotSize,
        spreadPct: currentSpreadPct,
        slippagePct: slippagePct
      }, cfg);
      var minExitNetBuffer = exitCostEst.exitCost * 1.2;
      var isStructureBreak = vwapAbvCont || emaBullCont;
      var rsiExitReady = rsiRecoveryCont && structureConfirmPut && S.fnoPos._provedTrade;
      var exitPCont = false;
      if(isStructureBreak){
        exitPCont = true;
      } else if(tradeAge < 60){
        if(rsiExitReady && !S._exitCheckState.minHoldBlock){
          addLog('exit', '⏰ Holding TREND_CONT through first '+tradeAge.toFixed(0)+'s — waiting for stronger confirmation');
          S._exitCheckState.minHoldBlock = true;
        }
      } else if(rsiExitReady){
        if(currentGross > 0 && currentGross < minExitNetBuffer){
          if(!S._exitCheckState.minProfitBlock){
            addLog('exit', '💰 Skipping tiny discretionary exit — profit ₹' + currentGross.toFixed(0) +
                           ' < exit cost ₹' + minExitNetBuffer.toFixed(0));
            S._exitCheckState.minProfitBlock = true;
          }
        } else {
          exitPCont = true;
        }
      }
      
      if(exitPCont){
        rawSig = 'EXIT_PUT'; conf = 100; S.fnoSigCount.EXIT_PUT = 2;
        reason = vwapAbvCont     ? 'TREND_CONT EXIT — VWAP reclaimed ₹'+vw.toFixed(0)+' | P&L ₹'+putPnlAmt.toFixed(0) :
                 emaBullCont     ? 'TREND_CONT EXIT — EMA bull structure | P&L ₹'+putPnlAmt.toFixed(0) :
                                   'TREND_CONT EXIT — RSI retrace + structure '+r9.toFixed(1)+'≥'+_rsiExitLevelP.toFixed(1)+' | P&L ₹'+putPnlAmt.toFixed(0);
      }

    } else if(exitSrcP === 'RSI_P2'){
      var _p2PDayType = S.dayType || 'UNKNOWN';
      var _p2PRsiExit = (_p2PDayType === 'TREND_DAY' || _p2PDayType === 'GAP_TREND_DAY') ? 32 : 35;
      var rsiOsP2   = (r9 <= _p2PRsiExit);
      var emaBullP2 = emaBull;
      var vwapAbvP2 = (vw && S.ltp > vw);
      if(rsiOsP2 || emaBullP2 || vwapAbvP2){
        rawSig = 'EXIT_PUT'; conf = 100; S.fnoSigCount.EXIT_PUT = 2;
        reason = rsiOsP2    ? 'RSI_P2 PUT EXIT — RSI≤'+_p2PRsiExit+' ('+r9.toFixed(1)+') ['+_p2PDayType+'] | P&L ₹'+putPnlAmt.toFixed(0) :
                 emaBullP2  ? 'RSI_P2 PUT EXIT — EMA bull structure | P&L ₹'+putPnlAmt.toFixed(0) :
                              'RSI_P2 PUT EXIT — VWAP reclaimed ₹'+vw.toFixed(0)+' | P&L ₹'+putPnlAmt.toFixed(0);
      }

    } else if(exitSrcP === 'BB_SQ' || exitSrcP === 'BB_PRE' || exitSrcP === 'BB_NRM' || exitSrcP === 'BB_NRM_NDH' || exitSrcP === 'BB_NRM_NDL'){
      // RSI has NO hard exit authority for BB PUT entries — symmetric to CALL.
      var bbMidLossP = (bb && S.ltp > bb.mid);
      // BB_PRE excluded (symmetric to CALL side) — pre-squeeze entries are inside
      // the bands so fnoEntryBBLower < entry price; the re-entry check is always true.
      var bbReEntryP = (exitSrcP !== 'BB_PRE') &&
                       (bb && S.fnoEntryBBLower > 0 && S.ltp > S.fnoEntryBBLower);
      var recentCdlsP = S.candles.slice(-3);
      var lhBreakP = false;
      if(recentCdlsP.length >= 2){
        var prevLP = recentCdlsP[recentCdlsP.length-2].l;
        var curLP  = recentCdlsP[recentCdlsP.length-1].l;
        var prevCP = recentCdlsP[recentCdlsP.length-2].c;
        var curCP  = recentCdlsP[recentCdlsP.length-1].c;
        lhBreakP = (curLP > prevLP) && (curCP > prevCP);
      }

      // RSI oversold — warning only, not a hard exit
      if(r9 <= 25 && !S.fnoPos._bbRsiWarn25){
        S.fnoPos._bbRsiWarn25 = true;
        addLog('warn','⚠ BB PUT ['+exitSrcP+'] — RSI '+r9.toFixed(1)+
               ' ≤25 (oversold). NOT exiting — monitoring structure.'+
               ' Partial booking will trigger if configured.');
      }
      if(r9 <= 20 && !S.fnoPos._bbRsiWarn20){
        S.fnoPos._bbRsiWarn20 = true;
        addLog('warn','⚠ BB PUT ['+exitSrcP+'] — RSI '+r9.toFixed(1)+
               ' ≤20 (extreme). Consider tightening trail manually.');
      }

      if(bbMidLossP || bbReEntryP || lhBreakP){
        rawSig = 'EXIT_PUT'; conf = 100; S.fnoSigCount.EXIT_PUT = 2;
        reason = bbMidLossP ? 'BB PUT EXIT — price above BB midline ₹'+bb.mid.toFixed(0)+' | P&L ₹'+putPnlAmt.toFixed(0) :
                 bbReEntryP ? 'BB PUT EXIT — price re-entered bands above ₹'+S.fnoEntryBBLower.toFixed(0)+' | P&L ₹'+putPnlAmt.toFixed(0) :
                              'BB PUT EXIT — higher-low + higher-close structure break | P&L ₹'+putPnlAmt.toFixed(0);
      }

    } else {
      // Fallback
      var rsiBullExitFb = (r9 > 55);
      var bbMidExitPFb  = (bb && S.ltp > bb.mid && S.fnoPos.bbEntry);
      if(rsiBullExitFb || emaBull || bbMidExitPFb){
        rawSig = 'EXIT_PUT'; conf = 100; S.fnoSigCount.EXIT_PUT = 2;
        reason = rsiBullExitFb ? 'RSI>55 | P&L ₹'+putPnlAmt.toFixed(0) :
                 emaBull       ? 'EMA bull structure | P&L ₹'+putPnlAmt.toFixed(0) :
                                 'BB midline | P&L ₹'+putPnlAmt.toFixed(0);
      }
    }
  }

  // ── Shadow pipeline audit (new regime/setup/quality/execution path) ─────
  try{
    var _shadowSnap = buildSignalSnapshot();
    if(_shadowSnap.ready){
      var _shadowRegime = updateRegimeState(_shadowSnap);
      logPipelineStage({ stage:'REGIME', status:'OK', dayType:_shadowSnap.dayType, reason:'raw='+_shadowRegime.rawType+' stable='+_shadowRegime.stableType });
      var _shadowCandidates = detectAllSetupFamilies(_shadowSnap, _shadowRegime);
      _shadowCandidates.forEach(function(c){
        logPipelineStage({ stage:'DETECT', family:c.family, side:c.side, setupId:c.setupId, status:'DETECTED', reason:c.source||'' });
        c.validity = checkHardValidity(c, _shadowSnap, _shadowRegime);
        logPipelineStage({ stage:'VALIDITY', family:c.family, side:c.side, setupId:c.setupId, validity:c.validity.ok?'PASS':'FAIL', status:c.validity.ok?'LIVE':'BLOCKED', reason:c.validity.blocker||'OK' });
        if(c.validity.ok){
          if(c.family === 'RSI_REVERSION' || c.family.indexOf('RSI_') === 0){
            c.quality = classifyRsiCandidateQuality(c, _shadowSnap, _shadowRegime);
            c.execProfile = mapRsiExecutionProfile(c, _shadowSnap, _shadowRegime);
          }else{
            c.quality = classifyCandidateQuality(c, _shadowSnap, _shadowRegime);
            c.execProfile = mapExecutionProfile(c, _shadowSnap, _shadowRegime);
          }
          logPipelineStage({ stage:'QUALITY', family:c.family, side:c.side, setupId:c.setupId, quality:c.quality.label, status:'SCORED', notes:(c.quality.notes||[]).join('|') });
          c.rank = rankCandidate(c, _shadowSnap, _shadowRegime);
          logPipelineStage({ stage:'EXEC_PROFILE', family:c.family, side:c.side, setupId:c.setupId, exec:c.execProfile.label, rank:c.rank, status:c.execProfile.action, reason:c.execProfile.reason });
        }
      });
      S._lastShadowCandidates = _shadowCandidates.map(summarizeCandidateForAudit);
      var _shadowChosen = chooseBestCandidate(_shadowCandidates, _shadowSnap, _shadowRegime);
      S._lastShadowChosen = _shadowChosen ? summarizeCandidateForAudit(_shadowChosen) : null;
      if(_shadowChosen){
        logPipelineStage({ stage:'SELECT', family:_shadowChosen.family, side:_shadowChosen.side, setupId:_shadowChosen.setupId, exec:_shadowChosen.execProfile.label, rank:_shadowChosen.rank, status:'SELECTED', reason:'best_candidate' });
      }else{
        logPipelineStage({ stage:'SELECT', status:'NONE', reason:'NO_EXECUTABLE_CANDIDATE' });
      }
      S.shadowPipelineDecision = _shadowChosen ? finalizeFnoSignal(_shadowChosen, _shadowSnap, _shadowRegime) : holdSignal('NO_EXECUTABLE_CANDIDATE');
    }
  }catch(e){
    addLog('warn', 'Shadow pipeline error: ' + (e && e.message ? e.message : e));
  }

  // ── Behavior-aware routing / audit ─────────────────────────────────────
  var behaviorPlan = getBehaviorSetupPlan(S.dayType);
  if(!S._lastBehaviorPlanLog || Date.now() - S._lastBehaviorPlanLog > 60000 || S._lastBehaviorPlanDayType !== (S.dayType||'UNKNOWN')){
    logCandidateAudit({
      stage:'PLAN',
      decision:'ROUTE',
      behavior:S.dayType||'UNKNOWN',
      reason:'Behavior routing plan active',
      planPreferred:behaviorPlan.preferred.join(','),
      planBlocked:behaviorPlan.blocked.join(',')
    });
    S._lastBehaviorPlanLog = Date.now();
    S._lastBehaviorPlanDayType = S.dayType||'UNKNOWN';
  }

  if((rawSig === 'CALL' || rawSig === 'PUT') && S.fnoEntrySrc){
    var chosenFamily = getEntrySourceFamily(S.fnoEntrySrc);
    var chosenScore = rawSig === 'CALL' ? entryScoreCall : entryScorePut;
    if(behaviorPlan.blocked.indexOf(chosenFamily) > -1){
      logCandidateAudit({
        behavior:S.dayType||'UNKNOWN', side:rawSig, source:S.fnoEntrySrc, family:chosenFamily,
        stage:'ROUTER', decision:'SOFT_NONPREFERRED', score:chosenScore,
        reason:'Behavior '+(S.dayType||'UNKNOWN')+' de-weights family '+chosenFamily+' but does not hard block it',
        planPreferred:behaviorPlan.preferred.join(','), planBlocked:behaviorPlan.blocked.join(',')
      });
    } else {
      logCandidateAudit({
        behavior:S.dayType||'UNKNOWN', side:rawSig, source:S.fnoEntrySrc, family:chosenFamily,
        stage:'ROUTER', decision:(behaviorPlan.preferred.indexOf(chosenFamily) > -1 ? 'ALLOWED_PREFERRED' : 'ALLOWED_NONPREFERRED'), score:chosenScore,
        reason:reason||'', planPreferred:behaviorPlan.preferred.join(','), planBlocked:behaviorPlan.blocked.join(',')
      });
    }
  } else if(reason){
    logCandidateAudit({
      behavior:S.dayType||'UNKNOWN', side:(/\bCALL\b/.test(reason||'') ? 'CALL' : /\bPUT\b/.test(reason||'') ? 'PUT' : ''),
      source:S.fnoEntrySrc||'', stage:'ROUTER', decision:'NO_ENTRY', reason:reason||'',
      planPreferred:behaviorPlan.preferred.join(','), planBlocked:behaviorPlan.blocked.join(',')
    });
  }

  // ── Dynamic family-based confirmation for ENTRIES only ──────────────────
  var allKeys = ['CALL','PUT','EXIT_CALL','EXIT_PUT'];
  var confirmNeed = 2;
  var confirmMode = 'STANDARD';
  var confirmMargin = null;
  S._entryConfirmState = S._entryConfirmState || null;
  S._familyConfirmCount = S._familyConfirmCount || { CALL_CONT:0, PUT_CONT:0 };
  S._contV2State = S._contV2State || null;

  function getEntryFamily(sig, src){
    src = src || '';
    if(sig === 'CALL' && /TREND_CONT_CALL/.test(src)) return 'CALL_CONT';
    if(sig === 'PUT'  && /TREND_CONT_PUT/.test(src))  return 'PUT_CONT';
    if(sig === 'CALL') return 'CALL';
    if(sig === 'PUT')  return 'PUT';
    return '';
  }
  function clamp(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); }
  function getRecentTickImpulse(){
    var px = (S.prices||[]).slice(-6);
    if(px.length < 3) return { side:'NONE', strength:0, fast:false, upCount:0, downCount:0, netPct:0, spanPct:0 };
    var up = 0, down = 0, net = 0, span = 0;
    for(var i=1;i<px.length;i++){
      var prev = +px[i-1] || 0;
      var cur = +px[i] || 0;
      if(!prev || !cur) continue;
      var diff = cur - prev;
      if(diff > 0) up++;
      else if(diff < 0) down++;
      net += diff;
      span += Math.abs(diff);
    }
    var basePx = +px[0] || +curCdl.c || +S.ltp || 1;
    var netPct = basePx ? (net / basePx) * 100 : 0;
    var spanPct = basePx ? (span / basePx) * 100 : 0;
    var side = netPct > 0 ? 'CALL' : (netPct < 0 ? 'PUT' : 'NONE');
    var domCount = Math.max(up, down);
    var fast = (Math.abs(netPct) >= 0.08 && domCount >= 3) || (Math.abs(spanPct) >= 0.14 && domCount >= 4);
    var strength = 0;
    if(domCount >= 3) strength += 1.2;
    if(domCount >= 4) strength += 0.8;
    if(Math.abs(netPct) >= 0.05) strength += 0.8;
    if(Math.abs(netPct) >= 0.10) strength += 1.1;
    if(Math.abs(spanPct) >= 0.12) strength += 0.7;
    return { side: side, strength: +clamp(strength,0,4.8).toFixed(2), fast: fast, upCount: up, downCount: down, netPct: +netPct.toFixed(3), spanPct: +spanPct.toFixed(3) };
  }
  function getIndicatorOwnership(){
    var priceNow = +curCdl.c || +S.ltp || 1;
    var emaGapPct = (e9!==null && e20!==null && priceNow) ? ((e9 - e20) / priceNow) * 100 : 0;
    var vwGapPct = (vw!==null && priceNow) ? ((priceNow - vw) / priceNow) * 100 : 0;
    // D9 Fix: If VWAP is stale (>15% from price), don't let it influence ownership scoring.
    // A 1500% VWAP distance would score maximum bull or bear regardless of reality.
    var vwapValid = vw !== null && Math.abs(vwGapPct) <= 15;
    var bull = 0, bear = 0;
    if(emaGapPct > 0.02) bull += 0.7;
    if(emaGapPct > 0.06) bull += 0.9;
    if(emaGapPct > 0.12) bull += 1.0;
    if(emaGapPct < -0.02) bear += 0.7;
    if(emaGapPct < -0.06) bear += 0.9;
    if(emaGapPct < -0.12) bear += 1.0;
    if(vwapValid){
      if(vwGapPct > 0.03) bull += 0.6;
      if(vwGapPct > 0.08) bull += 0.8;
      if(vwGapPct > 0.16) bull += 0.8;
      if(vwGapPct < -0.03) bear += 0.6;
      if(vwGapPct < -0.08) bear += 0.8;
      if(vwGapPct < -0.16) bear += 0.8;
    }
    if(r9 !== null){
      if(r9 >= 52 && r9 < 56) bull += 0.5;
      else if(r9 >= 56 && r9 < 62) bull += 1.0;
      else if(r9 >= 62 && r9 < 70) bull += 1.2;
      else if(r9 >= 70) bull += 0.7;
      if(r9 <= 48 && r9 > 44) bear += 0.5;
      else if(r9 <= 44 && r9 > 38) bear += 1.0;
      else if(r9 <= 38 && r9 > 30) bear += 1.2;
      else if(r9 <= 30) bear += 0.7;
    }
    if(candleRising) bull += 0.6;
    if(candleFalling) bear += 0.6;
    if(emaBullCross) bull += 0.8;
    if(emaBearCross) bear += 0.8;
    var side = bull > bear ? 'CALL' : (bear > bull ? 'PUT' : 'NONE');
    var gap = Math.abs(bull - bear);
    var strengthBand = gap >= 2.2 ? 'STRONG' : (gap >= 1.2 ? 'MODERATE' : (gap >= 0.45 ? 'WEAK' : 'NEUTRAL'));
    return {
      side: side,
      bull: +bull.toFixed(2),
      bear: +bear.toFixed(2),
      gap: +gap.toFixed(2),
      strengthBand: strengthBand,
      emaGapPct: +emaGapPct.toFixed(3),
      vwGapPct: vwapValid ? +vwGapPct.toFixed(3) : 0,
      vwapValid: vwapValid
    };
  }
  function getDirectionalOwnership(){
    var tick = getRecentTickImpulse();
    var indi = getIndicatorOwnership();
    var owner = 'NONE';
    var strength = 0;
    var mode = 'NONE';
    if(tick.fast && tick.side !== 'NONE'){
      var oppScore = tick.side === 'CALL' ? indi.bear : indi.bull;
      var ownScore = tick.side === 'CALL' ? indi.bull : indi.bear;
      if(oppScore <= ownScore + 0.8){
        owner = tick.side;
        strength = tick.strength + ownScore * 0.35;
        mode = 'TICK_PRIMARY';
      }
    }
    if(owner === 'NONE' && indi.side !== 'NONE' && indi.gap >= 0.45){
      owner = indi.side;
      strength = (indi.side === 'CALL' ? indi.bull : indi.bear) + indi.gap * 0.4;
      mode = 'INDICATOR_RANGE';
    }
    if(owner === 'NONE' && tick.side !== 'NONE' && tick.strength >= 1.6){
      owner = tick.side;
      strength = tick.strength;
      mode = 'TICK_WEAK';
    }
    var band = strength >= 4.6 ? 'STRONG' : (strength >= 3.2 ? 'MODERATE' : (strength >= 1.8 ? 'WEAK' : 'NONE'));
    return { owner: owner, strength: +strength.toFixed(2), band: band, mode: mode, tick: tick, indi: indi };
  }
  function getConfirmIndicators(family){
    var own = getDirectionalOwnership();
    var wanted = family === 'CALL_CONT' ? 'CALL' : (family === 'PUT_CONT' ? 'PUT' : 'NONE');
    var support = 0;
    if(wanted === 'CALL'){
      if(own.owner === 'CALL') support += own.band === 'STRONG' ? 2.2 : (own.band === 'MODERATE' ? 1.7 : 1.0);
      else if(own.owner === 'NONE') support += 0.4;
      if(own.tick.side === 'CALL') support += own.tick.fast ? 1.2 : 0.6;
      if(own.indi.side === 'CALL') support += own.indi.strengthBand === 'STRONG' ? 1.5 : (own.indi.strengthBand === 'MODERATE' ? 1.0 : 0.5);
      if(r9 !== null && r9 >= 50 && r9 <= 68) support += 0.8;
      if(candleRising !== false) support += 0.6;
      if(own.indi.emaGapPct > 0.02) support += 0.6;
      if(own.indi.vwGapPct > -0.02) support += 0.5;
      var hardInvalid2 = (own.owner === 'PUT' && own.band === 'STRONG') || (own.indi.side === 'PUT' && own.indi.gap >= 2.4) || (r9 !== null && r9 < 34);
      return {
        support: +support.toFixed(2),
        alive: !hardInvalid2 && (own.owner !== 'PUT' || own.band === 'WEAK'),
        strongEvent: own.owner === 'CALL' && (own.band === 'STRONG' || (own.mode === 'TICK_PRIMARY' && own.tick.fast)) && support >= 3.9,
        hardInvalid: hardInvalid2,
        ownership: own
      };
    }
    if(wanted === 'PUT'){
      if(own.owner === 'PUT') support += own.band === 'STRONG' ? 2.2 : (own.band === 'MODERATE' ? 1.7 : 1.0);
      else if(own.owner === 'NONE') support += 0.4;
      if(own.tick.side === 'PUT') support += own.tick.fast ? 1.2 : 0.6;
      if(own.indi.side === 'PUT') support += own.indi.strengthBand === 'STRONG' ? 1.5 : (own.indi.strengthBand === 'MODERATE' ? 1.0 : 0.5);
      if(r9 !== null && r9 >= 32 && r9 <= 50) support += 0.8;
      if(candleFalling !== false) support += 0.6;
      if(own.indi.emaGapPct < -0.02) support += 0.6;
      if(own.indi.vwGapPct < 0.02) support += 0.5;
      var hardInvalid = (own.owner === 'CALL' && own.band === 'STRONG') || (own.indi.side === 'CALL' && own.indi.gap >= 2.4) || (r9 !== null && r9 > 66);
      return {
        support: +support.toFixed(2),
        alive: !hardInvalid && (own.owner !== 'CALL' || own.band === 'WEAK'),
        strongEvent: own.owner === 'PUT' && (own.band === 'STRONG' || (own.mode === 'TICK_PRIMARY' && own.tick.fast)) && support >= 3.9,
        hardInvalid: hardInvalid,
        ownership: own
      };
    }
    return { support: 0, alive: false, strongEvent: false, hardInvalid: false, ownership: getDirectionalOwnership() };
  }
  var confirmScore = rawSig === 'CALL' ? (entryScoreCall||0) : (rawSig === 'PUT' ? (entryScorePut||0) : 0);
  var confirmSrc = S.fnoEntrySrc||'';
  var effBaseMatch = reason && reason.match(/EffBase:([0-9.]+)/);
  var modeMatch = reason && reason.match(/\| Mode:([^|]+)/);
  var effBase = effBaseMatch ? parseFloat(effBaseMatch[1]) : NaN;
  var setupMode = modeMatch ? String(modeMatch[1]||'').trim() : '';
  var entryFamily = getEntryFamily(rawSig, confirmSrc);
  var pending = S._entryConfirmState;
  var continuationOwned = false;
  var contEventReady = false;
  var contInvalidated = false;

  function isContFamily(f){ return f === 'CALL_CONT' || f === 'PUT_CONT'; }
  function clearContFamilyState(f){
    if(f && S._familyConfirmCount && S._familyConfirmCount[f] != null) S._familyConfirmCount[f] = 0;
    if(S._entryConfirmState && (!f || S._entryConfirmState.family === f)) S._entryConfirmState = null;
  }
  function getOppContFamily(f){ return f === 'CALL_CONT' ? 'PUT_CONT' : (f === 'PUT_CONT' ? 'CALL_CONT' : ''); }
  function purgeOppositePending(side, why){
    var oppFam = side === 'CALL' ? 'PUT_CONT' : (side === 'PUT' ? 'CALL_CONT' : '');
    if(!oppFam) return false;
    if(S._entryConfirmState && S._entryConfirmState.family === oppFam){
      clearContFamilyState(oppFam);
      addLog('debug', '🧹 Purged stale '+oppFam+' — '+(why||'opposite ownership gained'));
      return true;
    }
    return false;
  }

  // Continuation Engine V2: continuation is a confidence enhancer, not a gate.
  // The old pending/grace controller delayed otherwise valid entries until they either
  // matured late or got killed by chase filters. V2 enters immediately when the base
  // continuation signal is valid, and keeps a separate stateful tracker for follow-through.
  S._contV2State = S._contV2State || {
    active:false, family:'', dir:'', strength:0, pullbackSeen:false,
    entryCount:0, lastUpdate:0, lastEntryAt:0, lastReason:'', ownershipBand:'NONE', support:0
  };
  function clearContV2State(why){
    if(S._contV2State && S._contV2State.active && why){
      S._contV2State.lastReason = why;
    }
    S._contV2State = {
      active:false, family:'', dir:'', strength:0, pullbackSeen:false,
      entryCount:0, lastUpdate:0, lastEntryAt:0, lastReason:(why||''), ownershipBand:'NONE', support:0
    };
  }
  function updateContV2State(family, dir, indicators, sourceReason, scoreMargin){
    var st = S._contV2State || {};
    var sameLeg = st.active && st.family === family && st.dir === dir;
    var baseStrength = 0;
    if(indicators.ownership.owner === dir) baseStrength += indicators.ownership.band === 'STRONG' ? 2.0 : (indicators.ownership.band === 'MODERATE' ? 1.3 : 0.6);
    if(indicators.strongEvent) baseStrength += 1.2;
    if(isFinite(scoreMargin) && scoreMargin >= 0.25) baseStrength += 0.9;
    else if(isFinite(scoreMargin) && scoreMargin >= 0.0) baseStrength += 0.45;
    if(/EARLY_LEG|AGGRESSIVE_EARLY_TREND|AGGRESSIVE_STRONG_TREND|AGGRESSIVE_SHAPE/.test(sourceReason||'')) baseStrength += 0.5;
    var pullbackSeen = /PULLBACK|BUY_THE_DIP|SELL_THE_BOUNCE|EMA9/.test(sourceReason||'');
    S._contV2State = {
      active:true,
      family:family,
      dir:dir,
      strength:+Math.max(0, Math.min(5, sameLeg ? (st.strength * 0.55 + baseStrength) : baseStrength)).toFixed(2),
      pullbackSeen: !!(sameLeg ? (st.pullbackSeen || pullbackSeen) : pullbackSeen),
      entryCount: sameLeg ? ((st.entryCount||0) + 1) : 1,
      lastUpdate: Date.now(),
      lastEntryAt: Date.now(),
      lastReason: sourceReason || '',
      ownershipBand: indicators.ownership.band || 'NONE',
      support: indicators.support || 0
    };
    return S._contV2State;
  }

  if(!S.fnoPos){
    if((rawSig === 'CALL' || rawSig === 'PUT') && isContFamily(entryFamily)){
      continuationOwned = true;
      var indFresh = getConfirmIndicators(entryFamily);
      var marginFresh = isFinite(effBase) ? +(confirmScore - effBase).toFixed(2) : NaN;
      var qualityTextFresh = String(reason || '');
      var chaseRiskFresh = /QUALITY_LATE_CHASE|RSI_PEAK|CHASE_RUN|CHASE_E9|CHASE_VWAP|DAY_EXTREME_CHASE/i.test(qualityTextFresh);
      var softQualityFresh = /VWAP_SOFT|CANDLE_SOFT|STRUCT_SOFT/i.test(qualityTextFresh);
      var ownershipOpposingStrong = indFresh.ownership.owner && indFresh.ownership.owner !== rawSig && indFresh.ownership.band === 'STRONG';

      // Keep the trend-day put/VWAP reversal protection as a true hard block.
      var _vwapDistPctH = (vw && S.ltp) ? ((S.ltp - vw) / vw * 100) : 0;
      var _putVwapBlock = rawSig === 'PUT' &&
                          _vwapDistPctH > 1.0 &&
                          (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');

      if(indFresh.hardInvalid || !indFresh.alive || ownershipOpposingStrong){
        contInvalidated = true;
        reason = '[CONT_V2_BLOCK '+entryFamily+' support:'+indFresh.support.toFixed(2)+' own:'+indFresh.ownership.owner+'/'+indFresh.ownership.band+'] — ' + (reason||'continuation invalidated');
        clearContFamilyState(entryFamily);
        clearContV2State('hard invalidation');
        sig = 'HOLD';
      } else if(_putVwapBlock){
        contInvalidated = true;
        reason = '[CONT_V2_BLOCK PUT_CONT vwap_block — price +'+_vwapDistPctH.toFixed(2)+'% above VWAP on '+S.dayType+' (RSI pullback in uptrend, not reversal)] — ' + (reason||'PUT blocked: price above VWAP');
        logSignalOncePerCandle('warn','PUT_VWAP_BLOCK',
          '⛔ CONT PUT blocked — price +'+_vwapDistPctH.toFixed(2)+'% above VWAP on '+S.dayType+' | RSI pullback in uptrend, not reversal');
        clearContFamilyState(entryFamily);
        clearContV2State('trend-day put vwap hard block');
        sig = 'HOLD';
      } else {
        var contStateFresh = updateContV2State(entryFamily, rawSig, indFresh, qualityTextFresh, marginFresh);
        contEventReady = indFresh.strongEvent;
        purgeOppositePending(rawSig, 'continuation v2 immediate ownership');
        clearContFamilyState(entryFamily);
        reason = '[CONT_V2 '+entryFamily+' enter support:'+indFresh.support.toFixed(2)+' own:'+indFresh.ownership.owner+'/'+indFresh.ownership.band+' mode:'+indFresh.ownership.mode+' strength:'+contStateFresh.strength.toFixed(2)+' margin:'+(isNaN(marginFresh)?'na':marginFresh.toFixed(2))+' quality:'+(chaseRiskFresh ? 'MEDIUM' : (softQualityFresh ? 'MEDIUM_HIGH' : 'HIGH'))+'] — ' + (reason||'continuation immediate entry');
        sig = rawSig;
      }
    } else if(rawSig === 'HOLD' && S._contV2State && S._contV2State.active){
      continuationOwned = true;
      var st = S._contV2State;
      var dirNow = st.dir;
      var familyNow = st.family;
      var indNow = familyNow ? getConfirmIndicators(familyNow) : null;
      var ageMs = st.lastUpdate ? (Date.now() - st.lastUpdate) : 0;
      if(!indNow || indNow.hardInvalid || !indNow.alive || ageMs > 45000 || (indNow.ownership.owner && indNow.ownership.owner !== dirNow && indNow.ownership.band === 'STRONG')){
        clearContV2State('continuation context faded');
      } else {
        st.support = indNow.support;
        st.ownershipBand = indNow.ownership.band || 'NONE';
        st.lastUpdate = Date.now();
        st.strength = +Math.max(0, Math.min(5, st.strength * 0.92 + (indNow.strongEvent ? 0.15 : 0))).toFixed(2);
        // Informational hold only. V2 never turns a valid continuation setup into a pending gate.
        reason = '[CONT_V2_TRACK '+familyNow+' support:'+indNow.support.toFixed(2)+' own:'+indNow.ownership.owner+'/'+indNow.ownership.band+' strength:'+st.strength.toFixed(2)+'] — continuation context active';
        sig = 'HOLD';
      }
    }
  }

  // Legacy counter-based confirmation remains only for non-continuation entries.
  if(!continuationOwned){
    var ownershipNow = getDirectionalOwnership();
    if(rawSig === 'CALL' || rawSig === 'PUT'){
      if(ownershipNow.owner === rawSig && ownershipNow.band !== 'NONE') purgeOppositePending(rawSig, 'non-cont ownership lead');
      var adaptiveStrongEligible = /TREND_CONT_(CALL|PUT)/.test(confirmSrc) && isFinite(effBase);
      if(adaptiveStrongEligible){
        confirmMargin = +(confirmScore - effBase).toFixed(2);
        var hasSoftPermission = /VWAP_SOFT|CANDLE_SOFT|STRUCT_SOFT/.test(reason||'');
        var extendedLike = /EXTENDED/.test(reason||'');
        var strictLike = setupMode === 'STRICT';
        if(!strictLike && !extendedLike && confirmMargin >= 0.25 && !hasSoftPermission){
          confirmNeed = 1;
          confirmMode = 'ADAPTIVE_STRONG';
        } else if(!strictLike && !extendedLike && confirmMargin >= 0.40){
          confirmNeed = 1;
          confirmMode = 'ADAPTIVE_MARGIN';
        }
      }
      if(ownershipNow.owner === rawSig && ownershipNow.band === 'STRONG'){
        confirmNeed = Math.min(confirmNeed, 1);
        confirmMode = confirmMode === 'STANDARD' ? 'OWNERSHIP_STRONG' : (confirmMode + '+OWNERSHIP');
      } else if(ownershipNow.owner === rawSig && ownershipNow.band === 'MODERATE'){
        confirmNeed = Math.min(confirmNeed, 2);
        confirmMode = confirmMode === 'STANDARD' ? 'OWNERSHIP_MOD' : (confirmMode + '+MOD');
      } else if(ownershipNow.owner && ownershipNow.owner !== rawSig && ownershipNow.band === 'STRONG'){
        reason = '[OWNERSHIP '+ownershipNow.owner+'/'+ownershipNow.band+' '+ownershipNow.mode+'] — blocked opposite non-cont signal | '+(reason||'');
        rawSig = 'HOLD';
      }
      S._entryConfirmState = null;
    }

    allKeys.forEach(function(k){ if(k !== rawSig) S.fnoSigCount[k] = 0; });

    if(rawSig !== 'HOLD'){
      S.fnoSigCount[rawSig] = (S.fnoSigCount[rawSig]||0) + 1;
      var activeCount = (S.fnoSigCount[rawSig]||0);
      if(activeCount >= confirmNeed){
        sig = rawSig;
        if(rawSig==='CALL'||rawSig==='PUT'){
          reason += ' [confirmed ✓ '+activeCount+'/'+confirmNeed+(confirmNeed===1 ? ' '+confirmMode : '')+' | own:'+ownershipNow.owner+'/'+ownershipNow.band+' '+ownershipNow.mode+']';
          purgeOppositePending(rawSig, 'non-cont confirmed');
        }
      } else {
        if(rawSig === 'CALL' || rawSig === 'PUT') snapshotEntrySignalPremium(rawSig);
        var confirmExtra = (rawSig === 'CALL' || rawSig === 'PUT')
          ? ' ['+confirmMode+(confirmMargin!==null ? ' margin:'+confirmMargin.toFixed(2) : '')+' own:'+ownershipNow.owner+'/'+ownershipNow.band+' '+ownershipNow.mode+']'
          : '';
        reason = 'Confirming '+activeCount+'/'+confirmNeed+confirmExtra+' — '+reason;
        sig = 'HOLD';
      }
    } else {
      if(ownershipNow.owner && ownershipNow.band === 'STRONG') purgeOppositePending(ownershipNow.owner, 'ownership-only strong purge');
      S._entryConfirmState = null;
    }

  } else {
    // Continuation-family controller fully replaces legacy confirmation. Do not let HOLD
    // fall through into the old reset / 0/2 gate.
    S.fnoSigCount.CALL = 0;
    S.fnoSigCount.PUT = 0;
    S.fnoSigCount.EXIT_CALL = 0;
    S.fnoSigCount.EXIT_PUT = 0;
    if(sig !== 'CALL' && sig !== 'PUT') sig = 'HOLD';
  }
  // ── Bias / state classification ─────────────────────────────────
  var isNeutralState = false;
  var bias = 'NEUTRAL';
  if(sig === 'CALL' || rawSig === 'CALL' || /\bCALL\b/.test(reason||'')) bias = 'CALL';
  else if(sig === 'PUT' || rawSig === 'PUT' || /\bPUT\b/.test(reason||'')) bias = 'PUT';

  var signalState = 'HOLD';
  if(isNeutralState) signalState = 'NEUTRAL';
  else if(sig === 'CALL') signalState = 'CALL_ACTIVE';
  else if(sig === 'PUT') signalState = 'PUT_ACTIVE';
  else if(bias === 'CALL' && /blocked/i.test(reason||'')) signalState = 'CALL_BLOCKED';
  else if(bias === 'PUT' && /blocked/i.test(reason||'')) signalState = 'PUT_BLOCKED';
  else if(bias === 'CALL' && /(Confirming|PENDING|EVENT_CONFIRM)/i.test(reason||'')) signalState = 'CALL_PENDING';
  else if(bias === 'PUT' && /(Confirming|PENDING|EVENT_CONFIRM)/i.test(reason||'')) signalState = 'PUT_PENDING';
  else if(bias === 'CALL') signalState = 'CALL_BIAS';
  else if(bias === 'PUT') signalState = 'PUT_BIAS';

  // ── Signal log recording ─────────────────────────────────────
  if(sig !== 'HOLD' || reason){
    var permissionAudit = S._lastPermissionAudit || null;
    var permissionAuditMatches = !!(permissionAudit && ((bias === permissionAudit.side) || ((S.fnoEntrySrc||'') === permissionAudit.source) || ((reason||'').indexOf(permissionAudit.source.replace(/_/g,' ')) >= 0)));
    var auditCandidate = null;
    if(S._lastShadowChosen && (!bias || !S._lastShadowChosen.side || S._lastShadowChosen.side === bias)) auditCandidate = S._lastShadowChosen;
    if(!auditCandidate) auditCandidate = findShadowCandidateForAudit(bias, S.fnoEntrySrc||'');
    S.signalLog.push({
      ts:       ts(),
      sig:      sig,
      state:    signalState,
      bias:     bias,
      src:      S.fnoEntrySrc||'',
      action:   sig!=='HOLD' ? 'SIGNAL' : (reason&&reason.length>2?'SKIP':''),
      reason:   reason||'',
      r9:       r9!==null?r9.toFixed(1):'--',
      e9:       e9||'--',
      e20:      e20||'--',
      vwap:     vw||'--',
      score:    entryScoreCall||entryScorePut||0,
      dayType:  S.dayType||'--',
      exitQual: S.lastExitQuality||'--',
      permScore: permissionAuditMatches && permissionAudit.permissionScore !== undefined ? permissionAudit.permissionScore : '--',
      permThreshold: permissionAuditMatches && permissionAudit.permissionThreshold !== undefined ? permissionAudit.permissionThreshold : '--',
      permPassed: permissionAuditMatches ? (permissionAudit.thresholdPassed ? 'Y' : 'N') : '--',
      blockedByHardRule: permissionAuditMatches ? (permissionAudit.blockedByHardRule ? 'Y' : 'N') : '--',
      hardRuleFlags: permissionAuditMatches ? permissionAudit.hardRuleFlags : '--',
      supportFlags: permissionAuditMatches ? permissionAudit.supportFlags : '--',
      supportCount: permissionAuditMatches && permissionAudit.supportCount !== undefined ? permissionAudit.supportCount : '--',
      shapeCount: permissionAuditMatches && permissionAudit.shapeCount !== undefined ? permissionAudit.shapeCount : '--',
      regimeState: permissionAuditMatches ? permissionAudit.regimeState : '--',
      regimeSupport: permissionAuditMatches ? permissionAudit.regimeSupport : '--',
      vwapSupport: permissionAuditMatches ? permissionAudit.vwapSupport : '--',
      timingSupport: permissionAuditMatches ? permissionAudit.timingSupport : '--',
      candleSupport: permissionAuditMatches ? permissionAudit.candleSupport : '--',
      structureSupport: permissionAuditMatches ? permissionAudit.structureSupport : '--',
      hardVwapOk: permissionAuditMatches ? permissionAudit.hardVwapOk : '--',
      persistenceOk: permissionAuditMatches ? permissionAudit.persistenceOk : '--',
      contOverride: permissionAuditMatches ? permissionAudit.continuationOverrideOk : '--',
      permPenalty: permissionAuditMatches ? permissionAudit.penalty : '--',
      qualityScore: permissionAuditMatches ? permissionAudit.qualityScore : '--',
      finalScore: permissionAuditMatches ? permissionAudit.finalScore : '--',
      adaptiveThreshold: permissionAuditMatches ? permissionAudit.adaptiveThreshold : '--',
      permFailReasons: permissionAuditMatches ? permissionAudit.failReasons : '--',
      family: auditCandidate ? auditCandidate.family : '--',
      setupId: auditCandidate ? auditCandidate.setupId : '--',
      validity: auditCandidate ? auditCandidate.validity : '--',
      qualityLabel: auditCandidate ? auditCandidate.qualityLabel : '--',
      qualityScoreV3: auditCandidate && auditCandidate.qualityScore !== null ? auditCandidate.qualityScore : '--',
      execLabel: auditCandidate ? auditCandidate.execLabel : '--',
      execAction: auditCandidate ? auditCandidate.execAction : '--',
      execSize: auditCandidate && auditCandidate.execSize !== null ? auditCandidate.execSize : '--',
      execReason: auditCandidate ? auditCandidate.execReason : '--',
      rank: auditCandidate && auditCandidate.rank !== null ? auditCandidate.rank : '--',
      pullbackGrade: auditCandidate ? auditCandidate.pullbackGrade : '--',
      pullbackHealth: auditCandidate ? auditCandidate.pullbackHealth : '--',
      maturityPhase: auditCandidate ? auditCandidate.maturityPhase : '--',
      reclaimStrength: auditCandidate ? auditCandidate.reclaimStrength : '--',
      expansionState: auditCandidate ? auditCandidate.expansionState : '--',
      transitionState: auditCandidate ? auditCandidate.transitionState : '--',
      chopState: auditCandidate ? auditCandidate.chopState : '--',
      exhaustionScoreV3: auditCandidate && auditCandidate.exhaustionScore !== null ? auditCandidate.exhaustionScore : '--',
      premiumDecayRisk: auditCandidate ? auditCandidate.premiumDecayRisk : '--',
      vwapAcceptedV3: auditCandidate ? auditCandidate.vwapAccepted : '--',
      finalDecision: auditCandidate ? auditCandidate.finalDecision : '--'
    });
    var candidateSide = (bias === 'CALL' || bias === 'PUT') ? bias : '';
    var candidateScore = candidateSide === 'CALL' ? (entryScoreCall||0) : (candidateSide === 'PUT' ? (entryScorePut||0) : 0);
    var candidateStatus = '';
    if(signalState === 'CALL_ACTIVE' || signalState === 'PUT_ACTIVE') candidateStatus = 'SIGNAL';
    else if(/_BLOCKED$/.test(signalState)) candidateStatus = 'BLOCKED';
    else if(/_PENDING$/.test(signalState)) candidateStatus = 'PENDING';
    if(candidateStatus){
      logSetupCandidate({
        side: candidateSide,
        source: S.fnoEntrySrc||'',
        status: candidateStatus,
        reason: reason||'',
        score: candidateScore,
        r9: r9,
        dayType: S.dayType||'--',
        family: auditCandidate ? auditCandidate.family : '',
        setupId: auditCandidate ? auditCandidate.setupId : '',
        validity: auditCandidate ? auditCandidate.validity : '',
        qualityLabel: auditCandidate ? auditCandidate.qualityLabel : '',
        qualityScore: auditCandidate ? auditCandidate.qualityScore : null,
        execLabel: auditCandidate ? auditCandidate.execLabel : '',
        execAction: auditCandidate ? auditCandidate.execAction : '',
        execSize: auditCandidate ? auditCandidate.execSize : null,
        execReason: auditCandidate ? auditCandidate.execReason : '',
        rank: auditCandidate ? auditCandidate.rank : null,
        pullbackGrade: auditCandidate ? auditCandidate.pullbackGrade : '',
        pullbackHealth: auditCandidate ? auditCandidate.pullbackHealth : '',
        maturityPhase: auditCandidate ? auditCandidate.maturityPhase : '',
        reclaimStrength: auditCandidate ? auditCandidate.reclaimStrength : '',
        expansionState: auditCandidate ? auditCandidate.expansionState : '',
        transitionState: auditCandidate ? auditCandidate.transitionState : '',
        chopState: auditCandidate ? auditCandidate.chopState : '',
        exhaustionScore: auditCandidate ? auditCandidate.exhaustionScore : null,
        premiumDecayRisk: auditCandidate ? auditCandidate.premiumDecayRisk === 'Y' : false,
        vwapAccepted: auditCandidate ? auditCandidate.vwapAccepted === 'Y' : false,
        finalDecision: auditCandidate ? auditCandidate.finalDecision : ''
      });
      logCandidateAudit({
        behavior:S.dayType||'UNKNOWN',
        side:candidateSide,
        source:S.fnoEntrySrc||'',
        family:getEntrySourceFamily(S.fnoEntrySrc||''),
        stage:'FINAL',
        decision:candidateStatus,
        score:candidateScore,
        reason:reason||'',
        planPreferred:getBehaviorSetupPlan(S.dayType).preferred.join(','),
        planBlocked:getBehaviorSetupPlan(S.dayType).blocked.join(',')
      });
    }
    // Trim to last 500 entries to avoid memory bloat
    if(S.signalLog.length > 500) S.signalLog = S.signalLog.slice(-500);
    
    // Auto-refresh signal journal if currently viewing signals tab
    if(_curJTab === 'signals' && typeof renderJournalSignals === 'function'){
      renderJournalSignals();
    }
  }

  var _setupType = S.fnoEntrySrc || '';
  var _requiresPersistence = false;
  if(rawSig === 'CALL' || rawSig === 'PUT'){
    if(HIGH_WR_MODE){
      if(isTrendDay && dayConf < 55 && (_setupType.indexOf('TREND_CONT') === 0 || _setupType === 'RSI_P1_EARLY')){
        rawSig='HOLD'; sig='HOLD'; reason='HIGH_WR block — low trend confidence ('+dayConf+'%)'; S.fnoEntrySrc='';
      } else if(isTrendDay && dayConf < 70 && _setupType === 'RSI_P1_EARLY'){
        rawSig='HOLD'; sig='HOLD'; reason='HIGH_WR block — RSI_P1_EARLY needs stronger trend confidence'; S.fnoEntrySrc='';
      }
    }
    var _vwapDistPct = (vw && S.ltp) ? Math.abs((S.ltp - vw) / vw) * 100 : 0;
    var _lastBodyPct = (curCdl && curCdl.o && curCdl.c && S.ltp) ? Math.abs((curCdl.c - curCdl.o) / S.ltp) * 100 : 0;
    var _tooExtendedCall = (rawSig === 'CALL' && r9 >= 62 && vw && S.ltp > vw && _vwapDistPct >= 0.30 && _lastBodyPct >= 0.18);
    var _tooExtendedPut  = (rawSig === 'PUT'  && r9 <= 38 && vw && S.ltp < vw && _vwapDistPct >= 0.30 && _lastBodyPct >= 0.18);
    if(HIGH_WR_MODE && (_tooExtendedCall || _tooExtendedPut)){
      rawSig='HOLD'; sig='HOLD'; reason=(rawSig==='PUT'?'PUT':'CALL')+' TOO EXTENDED'; S.fnoEntrySrc='';
    }
    if(isStabilityMode()){
      var _stabilitySide = rawSig;
      // _trendReconfirmed + _strongTrendStructure removed:
      // These duplicated getContPermission() checks (aboveVwap/emaBull/rsiRegime).
      // Any TREND_CONT that reached here already passed getContPermission.
      // Kept: flatMarketLockUntil — the genuine new V54 stability feature.
      var _isTrendContSetup = (_setupType.indexOf('TREND_CONT') === 0);
      if(_isTrendContSetup && S.flatMarketLockUntil && Date.now() < (S.flatMarketLockUntil[_stabilitySide] || 0)){
        rawSig='HOLD'; sig='HOLD'; reason='STABILITY block — flat-market memory active for '+_stabilitySide; S.fnoEntrySrc='';
      }
    }
    _setupType = S.fnoEntrySrc || _setupType;
    _requiresPersistence = HIGH_WR_MODE && (_setupType.indexOf('TREND_CONT') === 0 || _setupType === 'RSI_P1_EARLY');
    if(HIGH_WR_MODE && _setupType){
      var _allowedSetup = (_setupType === 'RSI_P1' || _setupType.indexOf('TREND_CONT') === 0 || _setupType.indexOf('BB_SQ') === 0);
      if(!_allowedSetup){
        rawSig='HOLD'; sig='HOLD'; reason='SETUP_DISABLED_HIGH_WR'; S.fnoEntrySrc=''; _setupType=''; _requiresPersistence=false;
      }
    }
  }

  return{sig:sig, conf:conf, r9:r9,
         reason:reason, rawSig:rawSig, neutralZone:isNeutralState,
         bias:bias, state:signalState,
         vw:vw, bb:bb,
         e9:e9, e20:e20, emaBullCross:emaBullCross, emaBearCross:emaBearCross,
         emaBull:emaBull, emaBear:emaBear,
         volRatio:volRatio,
         r9prev:r9prev,
         r9PrevCandle: S._rsiPrevCandleClose,
         adxVal:adxVal,
         confirmNeed:confirmNeed,
         confirmMode:confirmMode,
         confirmMargin:confirmMargin,
         entryScoreCall:entryScoreCall,  // Bug T: passed to fnoTick for journal storage
         entryScorePut:entryScorePut,
         setupType:_setupType,
         requiresPersistence:_requiresPersistence,
         h:curCdl?curCdl.h:null, l:curCdl?curCdl.l:null, o:curCdl?curCdl.o:null, c:curCdl?curCdl.c:null};
}

function renderSig(){
  // Always render basic signal state — early return only blocks indicator computation
  if(S.mode==='cash'){
    if(S.prices.length<15) return;
    var x=computeCashSig();
    var el=document.getElementById('sig');el.textContent=x.sig;el.className='sv '+x.sig;
    var f=document.getElementById('cfill');f.style.width=x.conf+'%';f.className='cfill '+x.sig;
    t('ctxt','Confidence: '+x.conf+'%');
    var vc={BUY:'var(--buy)',SELL:'var(--sell)',HOLD:'var(--text3)'};
    var gateInfo='';
    if(S.strats.vwapGate&&x.vw&&S.ltp){var abv=S.ltp>x.vw;gateInfo=' <span style="font-size:9px;color:'+(abv?'var(--buy)':'var(--sell)')+'">['+(abv?'ABOVE':'BELOW')+' VWAP]</span>';}
    document.getElementById('vts').innerHTML=[['EMA',x.s1],['RSI',x.s2],['VWAP',x.s3]].map(function(v){var c=vc[v[1]]||'var(--text3)';return'<span class="vt" style="border-color:'+c+';color:'+c+'">'+v[0]+': '+v[1]+'</span>';}).join('')+gateInfo;
  } else {
    // Bug H: use cached signal from this tick's updatePrice call.
    // computeFnoSig() is called once per price tick by fnoTick (engTick interval).
    // renderSig() runs every 3s price tick — re-calling computeFnoSig here would
    // double-increment fnoSigCount, bypassing the 2-tick confirmation gate.
    // S._lastSig is written by computeFnoSig() and cleared on engine stop.
    var x = S._lastSig || computeFnoSig();
    // Time block — only in live mode
    var ist2 = getIST();
    var m2   = ist2.getUTCHours()*60 + ist2.getUTCMinutes();
    var blocked = !S.isDemo && (
      (S.strats.blockOpen  && m2>=555 && m2<585) ||
      (S.strats.blockLunch && m2>=750 && m2<810)
    );

    var uiState = blocked ? 'BLOCKED' : (x.state || (x.neutralZone ? 'NEUTRAL' : 'HOLD'));
    var displaySig = 'HOLD';
    if(/^CALL/.test(uiState)) displaySig = 'CALL';
    else if(/^PUT/.test(uiState)) displaySig = 'PUT';

    var sigLabel = 'HOLD';
    if(blocked) sigLabel = 'BLOCKED';
    else if(uiState === 'NEUTRAL') sigLabel = 'NEUTRAL';
    else if(uiState === 'CALL_ACTIVE') sigLabel = 'CALL';
    else if(uiState === 'PUT_ACTIVE') sigLabel = 'PUT';
    else if(uiState === 'CALL_PENDING') sigLabel = 'CALL PENDING';
    else if(uiState === 'PUT_PENDING') sigLabel = 'PUT PENDING';
    else if(uiState === 'CALL_BLOCKED') sigLabel = 'CALL BLOCKED';
    else if(uiState === 'PUT_BLOCKED') sigLabel = 'PUT BLOCKED';
    else if(uiState === 'CALL_BIAS') sigLabel = 'CALL BIAS';
    else if(uiState === 'PUT_BIAS') sigLabel = 'PUT BIAS';

    var el=document.getElementById('sig');
    el.textContent = sigLabel;
    el.className   = 'sv '+((uiState === 'NEUTRAL' || displaySig === 'HOLD') ? 'HOLD' : displaySig);

    var f=document.getElementById('cfill');
    f.style.width  = (x.conf||0)+'%';
    f.className    = 'cfill '+((displaySig === 'HOLD') ? 'HOLD' : displaySig);

    var r9 = x.r9 || 0;
    var statusTxt = blocked        ? '🚫 NO-TRADE WINDOW ACTIVE' :
                    x.neutralZone  ? '⚪ NEUTRAL ZONE 45–55 — No new trades' :
                    x.reason       ? x.reason :
                    r9>65 ? '— EXIT CALL' : r9>55 ? '— CALL ZONE' :
                    r9>45 ? '— NEUTRAL'   : r9>40 ? '— CAUTION'   : '— PUT ZONE';
    t('ctxt','RSI(9): '+(r9||'--')+'  '+statusTxt);

    // Confirmation + trailing info
    var confirmInfo = '';
    var confirmKey = (x.bias === 'CALL' ? 'CALL' : (x.bias === 'PUT' ? 'PUT' : (x.rawSig && x.rawSig !== 'HOLD' ? x.rawSig : '')));
    if(confirmKey){
      var cnt = S.fnoSigCount[confirmKey]||0;
      var need = x.confirmNeed || 2;
      var cMode = x.confirmMode && x.confirmMode !== 'STANDARD' ? ' '+x.confirmMode : '';
      confirmInfo = '<span class="vt" style="border-color:var(--warn);color:var(--warn)">CONFIRM: '+cnt+'/'+need+cMode+'</span>';
    }
    var peakInfo = '';
    if(S.fnoPos && S.fnoPos.type==='CALL' && S.rsiPeak>=55){
      var r9cur = x.r9||0;
      var dropFromPeak = S.rsiPeak - r9cur;
      peakInfo = '<span class="vt" style="border-color:var(--accent);color:var(--accent)">PEAK: '+S.rsiPeak.toFixed(1)+' | DROP: '+dropFromPeak.toFixed(1)+'/3</span>';
    }

    document.getElementById('vts').innerHTML =
      '<span class="vt" style="border-color:var(--fno);color:var(--fno)">RSI: '+(r9||'--')+'</span>'+
      (x.e9&&x.e20?'<span class="vt" style="border-color:'+(x.e9>x.e20?'var(--buy)':'var(--sell)')+';color:'+(x.e9>x.e20?'var(--buy)':'var(--sell)')+'">EMA9 '+(x.e9>x.e20?'▲ BULL':'▼ BEAR')+'</span>':'')+
      (x.bb?'<span class="vt" style="border-color:'+(S.ltp>x.bb.upper?'var(--buy)':S.ltp<x.bb.lower?'var(--sell)':'var(--text2)')+';color:'+(S.ltp>x.bb.upper?'var(--buy)':S.ltp<x.bb.lower?'var(--sell)':'var(--text2)')+'">BB '+(S.ltp>x.bb.upper?'▲ BREAK':S.ltp<x.bb.lower?'▼ BREAK':'INSIDE')+'</span>':'')+
      (x.volRatio>=1.5?'<span class="vt" style="border-color:var(--buy);color:var(--buy)">🔥 Vol '+x.volRatio.toFixed(1)+'×</span>':'')+
      (x.emaBullCross?'<span class="vt" style="border-color:var(--buy);color:var(--buy)">🟢 EMA BULL CROSS</span>':'')+
      (x.emaBearCross?'<span class="vt" style="border-color:var(--sell);color:var(--sell)">🔴 EMA BEAR CROSS</span>':'')+
      (x.vw&&S.ltp?'<span class="vt" style="border-color:'+(S.ltp>x.vw?'var(--buy)':'var(--sell)')+';color:'+(S.ltp>x.vw?'var(--buy)':'var(--sell)')+'">Price '+(S.ltp>x.vw?'▲ ABOVE':'▼ BELOW')+' VWAP</span>':'')+
      (x.neutralZone?'<span class="vt" style="border-color:var(--text2);color:var(--text2)">⚪ NEUTRAL 45–55</span>':'')+
      (S.fnoPos?'<span class="vt" style="border-color:var(--warn);color:var(--warn)">HOLDING: '+S.fnoPos.type+'</span>':
                '<span class="vt" style="border-color:var(--text3);color:var(--text3)">NO POSITION</span>')+
      confirmInfo + peakInfo +
      (blocked?'<span class="vt" style="border-color:var(--sell);color:var(--sell)">🚫 BLOCKED</span>':'');

    // Update live entry score display
    var scoreEl = document.getElementById('entry-score-display');
    if(scoreEl && !S.fnoPos){
      // Recompute direction-specific scores from x (computeFnoSig already ran above)
      var liveScoreCall = (x.e9&&x.e20&&x.e9>x.e20?2:0)+(x.vw&&S.ltp>x.vw?2:0)+(x.volRatio>=1.5?1:0);
      var liveScorePut  = (x.e9&&x.e20&&x.e9<x.e20?2:0)+(x.vw&&S.ltp<x.vw?2:0)+(x.volRatio>=1.5?1:0);
      var liveMinScore  = getEffectiveRiskSettings().minEntryScore;
      var cScore  = liveScoreCall >= liveMinScore;
      var pScore  = liveScorePut  >= liveMinScore;
      scoreEl.innerHTML =
        'CALL score: <strong style="color:'+(cScore?'var(--buy)':'var(--sell)')+'">'+liveScoreCall+'</strong>'+
        ' | PUT score: <strong style="color:'+(pScore?'var(--fno)':'var(--sell)')+'">'+liveScorePut+'</strong>'+
        ' | Threshold: <strong style="color:var(--accent)">'+liveMinScore+'</strong>'+
        ' ['+S.dayType+']';
    } else if(scoreEl && S.fnoPos){
      scoreEl.textContent = 'Score: N/A — position open';
    }
    // Update entry readiness bars (additive — does not replace any existing UI)
    renderReadiness(x);
  }
}

// ═══════════════════════════════════════════════════════════════
// ENTRY READINESS SCORING
// Scores the 8 RSI_P1 conditions independently every tick so the
// user can see graphically how close the market is to a CALL or
// PUT signal without reading every indicator row.
//
// Each condition is either met (weight added) or missing (label shown).
// Score = met weight / total weight × 100.
// Both compact bars (command center) and full detail (ind-panel) are
// updated together. Neither replaces existing UI — purely additive.
// ═══════════════════════════════════════════════════════════════
function computeReadiness(x){
  // ══════════════════════════════════════════════════════════════════
  // STEP 3: Use RSI snapshot - single source of truth
  // ══════════════════════════════════════════════════════════════════
  var snap = S._rsiSnapshot || {};
  var r9 = snap.r9Live !== null && snap.r9Live !== undefined ? snap.r9Live : (x.r9 || 0);
  var r9PrevForCall = snap.r9PrevForCall !== null && snap.r9PrevForCall !== undefined ? snap.r9PrevForCall : (x.r9prev || 0);
  var r9PrevForPut = snap.r9PrevForPut !== null && snap.r9PrevForPut !== undefined ? snap.r9PrevForPut : (x.r9prev || 0);
  var rsiAtClose = snap.rsiAtCandleClose;
  var rsiPrevClose = snap.rsiPrevCandleClose;
  
  // Other indicators from x
  var e9    = x.e9   || 0;
  var e20   = x.e20  || 0;
  var vw    = x.vw;
  var ltp   = S.ltp  || 0;
  var volR  = x.volRatio || 0;
  var adxV  = (x.adxVal != null) ? x.adxVal : null;  // treat undefined same as null

  // Derived booleans (mirrors computeFnoSig logic exactly)
  var aboveVwap     = vw ? ltp > vw : false;
  var belowVwap     = vw ? ltp < vw : false;
  var emaBull       = e9 > e20;
  var emaBear       = e9 < e20;
  var adxOk         = adxV === null || adxV >= 20;
  var volSpike      = volR >= 1.5;
  // ══════════════════════════════════════════════════════════════════
  // Cross detection using snapshot values
  // ══════════════════════════════════════════════════════════════════
  // Fresh CALL cross: r9PrevForCall was below 55, r9Live is now above
  var freshCallCross = (r9PrevForCall < 55 && r9 >= 55 && r9 <= 63);
  var alreadyAbove55 = (r9 > 55 && !(r9PrevForCall < 55 && r9 >= 55));
  var rsiCrossCall = freshCallCross;

  // Fresh PUT cross: r9PrevForPut was above 45, r9Live is now below
  var freshPutCross = (r9PrevForPut > 45 && r9 <= 45 && r9 >= 37);
  var alreadyBelow45 = (r9 < 45 && !(r9PrevForPut > 45 && r9 <= 45));
  var rsiCrossPut = freshPutCross;

  var rsiApprCall   = r9 > 50 && r9 <= 55;   // approaching — partial credit
  var rsiApprPut    = r9 < 50 && r9 >= 45;

  // Previous candle high/low break from last candles
  var allC    = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var prevCdl = allC.length >= 2 ? allC[allC.length-2] : null;
  var curCdl  = allC.length >= 1 ? allC[allC.length-1]  : null;
  var curClose = curCdl  ? curCdl.c  : 0;
  var prevClose= prevCdl ? prevCdl.c : 0;
  var candleRising  = prevClose ? curClose > prevClose : false;
  var candleFalling = prevClose ? curClose < prevClose : false;
  var breaksPrevHigh = prevCdl && curClose > prevCdl.h;
  var breaksPrevLow  = prevCdl && curClose < prevCdl.l;

  // Day type allows entry
  var dt = S.dayType;
  // Day type allows entry — checks both hard block AND effective risk/lot viability
  // SIDEWAYS/FAKE_BREAKOUT cut risk to 0.5% which makes lot sizing impossible at low capital
  var effRisk    = S._dynRiskPct !== null ? S._dynRiskPct : getFnoCfg().riskPct;
  var effBudget  = getFnoCfg().cap * effRisk / 100;
  var idxCfgDT   = IDX[S.index] || IDX.NIFTY;
  var estSLCost  = (S.fnoCeLtp > 0 ? S.fnoCeLtp : 150) * 0.10 * (idxCfgDT.lot || 25);
  var lotViable  = effBudget >= estSLCost;
  var dtHardBlock= S._dynEntriesBlocked;
  var dtAllowsCall = !dtHardBlock && lotViable;
  var dtAllowsPut  = dtAllowsCall;

  function dtDetail(allowed){
    if(dtHardBlock) return dt+' — entries HARD BLOCKED (chop≥80%)';
    if(!lotViable)  return dt+' — risk '+effRisk+'% = ₹'+effBudget.toFixed(0)+
                           ' budget < ₹'+estSLCost.toFixed(0)+' needed (lot sizing blocked)';
    return dt+' ✓';
  }

  // ── Build condition lists ──────────────────────────────────────
  // Each condition: { label, met, detail, weight }
  // weight: 2=critical, 1=important, 0.5=supporting
  function cond(label, met, detail, weight){
    return{label:label, met:met, detail:detail, w:weight||1};
  }

  var callConds = [
    cond('RSI cross above 55 (CALL)',  rsiCrossCall,
         rsiCrossCall ? 'RSI '+r9.toFixed(1)+' ✓ crossed 55'
           : (function(){
               var _dt = S.dayType || 'UNKNOWN';
               var _blk = (_dt === 'TREND_DAY' || _dt === 'GAP_TREND_DAY') ? 72
                        : (_dt === 'VOLATILE_EXPIRY_DAY') ? 68 : 65;
               return r9 > _blk ? '⚠️ RSI extended ('+r9.toFixed(1)+') > '+_blk+' on '+_dt+' — entry blocked, wait for pullback'
                    : r9 > 55   ? 'RSI '+r9.toFixed(1)+' above 55 but cross not confirmed (entry threshold: <'+_blk+')'
                    : rsiApprCall ? 'RSI '+r9.toFixed(1)+' → approaching 55 (not crossed yet)'
                    : 'RSI '+r9.toFixed(1)+' — needs to reach and cross 55';
             })(), 2),
    cond('EMA9 > EMA20 (bull)',   emaBull,
         emaBull ? 'EMA9 '+e9.toFixed(0)+' > EMA20 '+e20.toFixed(0)+' ✓'
                 : 'EMA9 '+e9.toFixed(0)+' < EMA20 '+e20.toFixed(0), 2),
    cond('Price above VWAP',      aboveVwap,
         vw ? (aboveVwap ? 'Above VWAP ₹'+vw.toFixed(0)+' ✓'
                          : 'Below VWAP ₹'+vw.toFixed(0)+' by ₹'+(vw-ltp).toFixed(0))
            : 'VWAP not ready', 2),
    cond('Candle rising',         candleRising,
         candleRising ? 'Close '+curClose.toFixed(0)+' > prev '+prevClose.toFixed(0)+' ✓'
                      : 'Close '+curClose.toFixed(0)+' ≤ prev '+prevClose.toFixed(0), 1),
    cond('Broke prev candle high',breaksPrevHigh,
         prevCdl ? (breaksPrevHigh ? 'Above prev H ₹'+prevCdl.h.toFixed(0)+' ✓'
                                   : 'Needs close above ₹'+prevCdl.h.toFixed(0))
                 : 'No prev candle', 1),
    cond('ADX ≥ 20 (trend)',      adxOk,
         adxV !== null ? (adxOk ? 'ADX '+adxV.toFixed(1)+' ✓'
                                : 'ADX '+adxV.toFixed(1)+' — choppy (<20)') : 'ADX warming', 1),
    cond('Volume spike ≥ 1.5×',  volSpike,
         volSpike ? 'Vol '+volR.toFixed(2)+'× avg ✓' 
                  : volR >= 1.2 ? 'Vol '+volR.toFixed(2)+'× avg — moderate (small boost)'
                  : volR >= 0.7 ? 'Vol '+volR.toFixed(2)+'× avg — low participation (neutral for continuation)'
                  : 'Vol '+volR.toFixed(2)+'× avg — weak confirmation', 1),
    cond('Day type allows entry', dtAllowsCall,
         dtDetail(dtAllowsCall), 1),
  ];

  var putConds = [
    cond('RSI crossed below 45',  rsiCrossPut,
         rsiCrossPut ? 'RSI '+r9.toFixed(1)+' ✓ crossed 45'
           : r9 < 45  ? '⚠️ RSI oversold ('+r9.toFixed(1)+') - need recovery above 45, then fresh cross below'
           : rsiApprPut ? 'RSI '+r9.toFixed(1)+' → approaching 45'
           : 'RSI '+r9.toFixed(1)+' → needs 45', 2),
    cond('EMA9 < EMA20 (bear)',   emaBear,
         emaBear ? 'EMA9 '+e9.toFixed(0)+' < EMA20 '+e20.toFixed(0)+' ✓'
                 : 'EMA9 '+e9.toFixed(0)+' > EMA20 '+e20.toFixed(0), 2),
    cond('Price below VWAP',      belowVwap,
         vw ? (belowVwap ? 'Below VWAP ₹'+vw.toFixed(0)+' ✓'
                         : 'Above VWAP ₹'+vw.toFixed(0)+' by ₹'+(ltp-vw).toFixed(0))
            : 'VWAP not ready', 2),
    cond('Candle falling',        candleFalling,
         candleFalling ? 'Close '+curClose.toFixed(0)+' < prev '+prevClose.toFixed(0)+' ✓'
                       : 'Close '+curClose.toFixed(0)+' ≥ prev '+prevClose.toFixed(0), 1),
    cond('Broke prev candle low', breaksPrevLow,
         prevCdl ? (breaksPrevLow ? 'Below prev L ₹'+prevCdl.l.toFixed(0)+' ✓'
                                  : 'Needs close below ₹'+prevCdl.l.toFixed(0))
                 : 'No prev candle', 1),
    cond('ADX ≥ 20 (trend)',      adxOk,
         adxV !== null ? (adxOk ? 'ADX '+adxV.toFixed(1)+' ✓'
                                : 'ADX '+adxV.toFixed(1)+' — choppy (<20)') : 'ADX warming', 1),
    cond('Volume spike ≥ 1.5×',  volSpike,
         volSpike ? 'Vol '+volR.toFixed(2)+'× avg ✓' 
                  : volR >= 1.2 ? 'Vol '+volR.toFixed(2)+'× avg — moderate (small boost)'
                  : volR >= 0.7 ? 'Vol '+volR.toFixed(2)+'× avg — low participation (neutral for continuation)'
                  : 'Vol '+volR.toFixed(2)+'× avg — weak confirmation', 1),
    cond('Day type allows entry', dtAllowsPut,
         dtDetail(dtAllowsPut), 1),
  ];

  function score(conds){
    var total=conds.reduce(function(a,c){return a+c.w;},0);
    var met  =conds.filter(function(c){return c.met;}).reduce(function(a,c){return a+c.w;},0);
    return total>0 ? Math.round(met/total*100) : 0;
  }

  return{
    callPct:  score(callConds),
    putPct:   score(putConds),
    callConds:callConds,
    putConds: putConds,
  };
}

function renderReadiness(x){
  if(S.mode !== 'fno') return;

  var compact = document.getElementById('readiness-compact');
  var detail  = document.getElementById('readiness-detail');
  var hasData = S.candles.length >= 5;

  // Show panels only in FNO mode with enough data
  if(compact) compact.style.display = hasData ? 'block' : 'none';
  if(detail)  detail.style.display  = hasData ? 'block' : 'none';
  if(!hasData) return;

  var rd = computeReadiness(x);
  
  // ── Directional suppression — hide opposing panel when market is clearly one-sided ──
  // When RSI > 55 on TREND/GAP_TREND day: market is bullish — PUT panel is noise.
  // When RSI < 45 on TREND/GAP_TREND day: market is bearish — CALL panel is noise.
  // In neutral zone (45–55) or non-trend days: show both panels normally.
  // This replaces the old 0.4 opacity dimming which still showed misleading PUT %s.
  var r9 = x.r9 || 50;
  var dt = S.dayType || 'UNKNOWN';
  var isTrendDay = (dt === 'TREND_DAY' || dt === 'GAP_TREND_DAY');
  var suppressPut  = isTrendDay && r9 > 55;
  var suppressCall = isTrendDay && r9 < 45;

  var callDetailPanel = document.getElementById('readiness-detail-call');
  var putDetailPanel  = document.getElementById('readiness-detail-put');
  var callCompactPanel = document.getElementById('readiness-call-panel');
  var putCompactPanel  = document.getElementById('readiness-put-panel');

  if(suppressPut){
    // CALL is dominant — show CALL at full, replace PUT panel with context message
    if(callDetailPanel){ callDetailPanel.style.opacity = '1'; callDetailPanel.style.pointerEvents = ''; }
    if(callCompactPanel){ callCompactPanel.style.opacity = '1'; }
    if(putDetailPanel){
      putDetailPanel.style.opacity = '0.25';
      putDetailPanel.style.pointerEvents = 'none';
      var putDetEl2 = document.getElementById('readiness-detail-put-conditions');
      if(putDetEl2) putDetEl2.innerHTML =
        '<div style="color:var(--text3);font-size:10px;padding:6px 0;line-height:1.6">'+
        '⛔ PUT not applicable<br>'+
        'RSI '+r9.toFixed(1)+' · EMA bull · Price above VWAP<br>'+
        'All indicators confirm upside — no PUT setup exists here.</div>';
    }
    if(putCompactPanel){ putCompactPanel.style.opacity = '0.2'; }
  } else if(suppressCall){
    // PUT is dominant — show PUT at full, replace CALL panel with context message
    if(putDetailPanel){ putDetailPanel.style.opacity = '1'; putDetailPanel.style.pointerEvents = ''; }
    if(putCompactPanel){ putCompactPanel.style.opacity = '1'; }
    if(callDetailPanel){
      callDetailPanel.style.opacity = '0.25';
      callDetailPanel.style.pointerEvents = 'none';
      var callDetEl2 = document.getElementById('readiness-detail-call-conditions');
      if(callDetEl2) callDetEl2.innerHTML =
        '<div style="color:var(--text3);font-size:10px;padding:6px 0;line-height:1.6">'+
        '⛔ CALL not applicable<br>'+
        'RSI '+r9.toFixed(1)+' · EMA bear · Price below VWAP<br>'+
        'All indicators confirm downside — no CALL setup exists here.</div>';
    }
    if(callCompactPanel){ callCompactPanel.style.opacity = '0.2'; }
  } else {
    // Neutral zone — show both, neutral opacity
    var callOpacity = r9 > 55 ? 1.0 : (r9 > 45 ? 0.7 : 0.4);
    var putOpacity  = r9 < 45 ? 1.0 : (r9 < 55 ? 0.7 : 0.4);
    if(callDetailPanel){ callDetailPanel.style.opacity = callOpacity; callDetailPanel.style.pointerEvents = ''; }
    if(putDetailPanel){  putDetailPanel.style.opacity  = putOpacity;  putDetailPanel.style.pointerEvents  = ''; }
    if(callCompactPanel) callCompactPanel.style.opacity = callOpacity;
    if(putCompactPanel)  putCompactPanel.style.opacity  = putOpacity;
  }

  // ── Compact (command center) ─────────────────────────────────
  function setBar(barId, pctId, pct){
    var bar = document.getElementById(barId);
    var lbl = document.getElementById(pctId);
    if(bar) bar.style.width = pct + '%';
    if(lbl) lbl.textContent = pct + '%';
  }
  setBar('readiness-call-bar', 'readiness-call-pct', rd.callPct);
  setBar('readiness-put-bar',  'readiness-put-pct',  rd.putPct);

  // Missing conditions for compact view — show up to 3 most critical
  function missingLabels(conds, max){
    var missing = conds.filter(function(c){return !c.met;})
                       .sort(function(a,b){return b.w - a.w;})
                       .slice(0, max||3);
    if(!missing.length) return '<span style="color:var(--buy)">All conditions met ✓</span>';
    return missing.map(function(c){
      return '<span style="color:var(--sell)">✗</span> <span style="color:var(--text2)">'+E(c.label)+'</span>';
    }).join('<br>');
  }

  var callMissEl = document.getElementById('readiness-call-missing');
  var putMissEl  = document.getElementById('readiness-put-missing');
  if(callMissEl) callMissEl.innerHTML = missingLabels(rd.callConds, 3);
  if(putMissEl)  putMissEl.innerHTML  = missingLabels(rd.putConds,  3);

  // ── Full detail (ind-panel) ──────────────────────────────────
  setBar('readiness-detail-call-bar', 'readiness-detail-call-pct', rd.callPct);
  setBar('readiness-detail-put-bar',  'readiness-detail-put-pct',  rd.putPct);

  function fullConditionList(conds){
    return conds.map(function(c){
      var icon  = c.met ? '✅' : '❌';
      var color = c.met ? 'var(--buy)' : 'var(--sell)';
      var lbl   = c.met ? 'color:var(--text)' : 'color:var(--text2)';
      return '<div style="display:flex;gap:6px;align-items:baseline">'+
             '<span style="flex-shrink:0">'+icon+'</span>'+
             '<span style="'+lbl+';flex:1">'+E(c.label)+'</span>'+
             '<span style="color:'+color+';font-size:9px;flex-shrink:0;margin-left:4px">'+E(c.detail)+'</span>'+
             '</div>';
    }).join('');
  }

  var callDetEl = document.getElementById('readiness-detail-call-conditions');
  var putDetEl  = document.getElementById('readiness-detail-put-conditions');
  // Only write condition lists for the active panel — the suppressed panel
  // already has its context message set above and must not be overwritten.
  if(callDetEl && !suppressCall) callDetEl.innerHTML = fullConditionList(rd.callConds);
  if(putDetEl  && !suppressPut)  putDetEl.innerHTML  = fullConditionList(rd.putConds);
}

// ═══════════════════════════════════════════════════════════════
// ENGINE
// ═══════════════════════════════════════════════════════════════
function getCfg(){return{cap:+document.getElementById('cc').value||5000,qty:+document.getElementById('cq').value||5,risk:(+document.getElementById('cr').value||1)/100,loss:+document.getElementById('cl').value||500,ef:+document.getElementById('cef').value||9,es:+document.getElementById('ces').value||21,rp:+document.getElementById('crp').value||14,prod:document.getElementById('cprod').value};}

function syncAutoRiskProfileNow(silent){
  if(!isAutoRiskProfileEnabled()) return null;
  var capEl = document.getElementById('fno-cap');
  if(!capEl) return null;
  var cap = +capEl.value || 0;
  if(cap <= 0) return null;

  var p = getCapitalAutoRiskProfile(cap);
  var map = {
    'fno-loss': p.maxDailyLoss,
    'fno-trade-hard-stop': p.perTradeHardStop,
    'fno-risk-pct': p.riskPerTradePct,
    'fno-lots': p.maxLots
  };

  Object.keys(map).forEach(function(id){
    var el = document.getElementById(id);
    if(el) el.value = map[id];
  });

  toggleAutoRiskInputs(true);

  if(!silent){
    addLog('sys','⚡ Auto risk hard-sync | cap=₹'+cap+' -> loss=₹'+p.maxDailyLoss+' stop=₹'+p.perTradeHardStop+' risk='+p.riskPerTradePct+'% lots='+p.maxLots);
  }
  return p;
}


function getFnoCfg(){
  var _autoRisk = syncAutoRiskProfileNow(true);
  return{
    cap:            +document.getElementById('fno-cap').value            || 5000,
    loss:           (_autoRisk ? _autoRisk.maxDailyLoss : (+document.getElementById('fno-loss').value || 1500)),
    // tradeHardStop: per-trade emergency exit ceiling, independent of daily loss limit.
    // If the element is absent (older HTML), fall back to the daily loss value.
    tradeHardStop:  (_autoRisk ? _autoRisk.perTradeHardStop : (+(document.getElementById('fno-trade-hard-stop') ? document.getElementById('fno-trade-hard-stop').value : 0) || +document.getElementById('fno-loss').value || 1500)),
    premSL:         +document.getElementById('fno-prem-sl').value        || 20,
    riskPct:        (_autoRisk ? _autoRisk.riskPerTradePct : (+document.getElementById('fno-risk-pct').value || 2)),    // % of capital to risk per trade
    lots:           (_autoRisk ? _autoRisk.maxLots : (+document.getElementById('fno-lots').value || 10)),   // max lots ceiling
    minLots:        +document.getElementById('fno-min-lots').value       || 1,    // min lots floor
    // forceMinLot: when false (default), a computed safe size below minLots SKIPS the trade.
    // When true, the entry is forced up to minLots — useful only if you accept the extra risk.
    forceMinLot: document.getElementById('fno-force-min-lot')
                   ? document.getElementById('fno-force-min-lot').checked
                   : false,
    partial:  document.getElementById('fno-partial')
                ? document.getElementById('fno-partial').checked
                : true,
    // ── Guard 5 — Spread / slippage quality ─────────────────────
    // maxSpreadPct:       reject if (ask−bid)/mid×100 exceeds this % (liquid ATM = 1.2%)
    // maxSpreadPts:       absolute spread ceiling in ₹ points
    // maxSlipPct:         reject if spread > premium × this ratio (catches relative slippage)
    // maxEntryPremiumJumpPct: reject if live premium has jumped this % from last-seen snapshot
    maxSpreadPct:     +(document.getElementById('fno-max-spread-pct')  ? document.getElementById('fno-max-spread-pct').value  : 1.2),
    maxSpreadPts:     +(document.getElementById('fno-max-spread-pts')  ? document.getElementById('fno-max-spread-pts').value  : 8),
    maxSlipPct:       +(document.getElementById('fno-max-slip-pct')    ? document.getElementById('fno-max-slip-pct').value    : 1.5) / 100,
    maxEntryPremiumJumpPct: +(document.getElementById('fno-max-prem-jump') ? document.getElementById('fno-max-prem-jump').value : 2),
    // ── Premium ATR sizing ───────────────────────────────────────
    // optAtrMult: multiplier applied to option premium ATR to compute SL estimate.
    // Day-type engine adjusts this at runtime — see getEffectiveRiskSettings().
    // Default 1.5 (normal), tighter on volatile days, wider on trend days.
    optAtrMult: +(document.getElementById('fno-opt-atr-mult') ? document.getElementById('fno-opt-atr-mult').value : 1.5),
    // ── Entry quality score threshold ────────────────────────────
    // Score is computed from secondary signals at signal time.
    // Day-type engine overrides this threshold at runtime.
    // Default 4 (trend) / 6 (chop) — set via UI or override.
    minEntryScore: +(document.getElementById('fno-min-entry-score') ? document.getElementById('fno-min-entry-score').value : 5),
    
    // ══════════════════════════════════════════════════════════════
    // REALISTIC COST MODEL — Replace fixed ₹90 with actual components
    // ══════════════════════════════════════════════════════════════
    
    // Brokerage per order (entry OR exit)
    // Zerodha/Groww: ₹20 per order or 0.03% (whichever lower)
    // Adjust based on your actual broker
    brokeragePerOrder: 20,
    
    // Exchange fees + SEBI + GST as % of turnover (per leg)
    // NSE F&O: ~0.053% total (exchange 0.0495% + SEBI 0.0001% + GST on all)
    // Verify with your broker's contract note
    feesPctTurnover: 0.00053,  // 0.053%
    
    // Extra sell-side burden (STT on options on sell side only)
    // STT: 0.0625% on sell side (0.000625 in decimal)
    extraExitPctTurnover: 0.000625,  // 0.0625% STT
    
    // Default slippage as % of premium (base case)
    // Will be adjusted dynamically based on spread/liquidity
    defaultSlippagePct: 0.0015,  // 0.15% base slippage
    
    // Minimum gross profit multiplier (dynamic - see passesEconomicFilter)
    minGrossProfitMultiplier: 2.8,
    
    // Minimum option premium to enter (prevents tiny premium trades)
    minOptionPremium: 90,
    
    // Minimum ATR14 to enter (prevents compressed range trades)
    // Calibrated for 5-min candles: NIFTY normal afternoon ATR = 15-40 pts
    // 100 was calibrated for opening burst only — blocked all afternoon trades
    minATR14_NIFTY: 25,
    minATR14_BANKNIFTY: 40,
    
    // Track MFE/MAE (Max Favorable/Adverse Excursion) in journal
    trackExcursions: true,
    
    // ══════════════════════════════════════════════════════════════
    // RAISED QUALITY REQUIREMENTS (UPDATED)
    // ══════════════════════════════════════════════════════════════
    
    // Quality score gates by warmup phase (aligned with runtime warmup policy)
    minQualityScorePhase0: 6.5,  // Phase 0 - still cautious, but no longer unrealistically high
    minQualityScorePhase1: 6.5,  // Phase 1 - matches relaxed continuation floor
    minQualityScorePhase2: 6.0,  // Phase 2-3 - normal runtime threshold
    
    // ══════════════════════════════════════════════════════════════
    
  };
}

// ── IST time helper — always use this, never raw Date() ───────
// getIST() — returns a Date object whose getUTC* methods give correct IST values.
// Method: add the IST offset (UTC+5:30 = 19800000ms) to the current UTC epoch,
// then use getUTCHours/getUTCDay/getUTCMinutes. This is system-timezone-agnostic —
// the old toLocaleString approach returned a Date whose getDay/getHours used the
// HOST system's local timezone, producing wrong results on non-IST servers/containers.
function getIST(){
  return new Date(Date.now() + 19800000); // UTC + 5h30m = IST
}
function getISTDateKey(input){
  var d = input ? new Date(input) : new Date();
  var ist = new Date(d.getTime() + 19800000);
  return ist.getUTCFullYear() + '-' + String(ist.getUTCMonth()+1).padStart(2,'0') + '-' + String(ist.getUTCDate()).padStart(2,'0');
}
function getISTTimeParts(){
  var n = getIST();
  return { h:n.getUTCHours(), m:n.getUTCMinutes(), s:n.getUTCSeconds() };
}
function getISTMins(){
  var n=getIST(); return n.getUTCHours()*60+n.getUTCMinutes();
}

function getTrueDemoTestProfile(){
  var td = isTrueDemoMode();
  return {
    enabled: td,
    consecLossPauseMs: td ? 45 * 1000 : 5 * 60 * 1000,
    consecLossPauseLabel: td ? '45s fast-cycle pause' : '5 min + next candle close',
    sideLockMs: td ? 90 * 1000 : 25 * 60 * 1000,
    sideLockLabel: td ? '90s fast-cycle lock' : '25min side lock',
    rejectCooldownScale: td ? 0.55 : 1,
    spreadReleaseTicks: td ? 2 : 3,
    setupUnlockCandleFloor: td ? 1 : 2
  };
}

function formatLockTimeLeft(ms){
  if(ms <= 0) return '0s';
  if(ms < 120000) return Math.ceil(ms/1000) + 's';
  return Math.ceil(ms/60000) + 'min';
}

function getAdaptiveRejectCooldownMs(side, reason, meta){
  meta = meta || {};
  var dt = S.dayType || 'UNKNOWN';
  var conf = +S.dayConf || 0;
  var baseMs = reason === 'PREMIUM_JUMP_REJECT' ? 8000 : 15000;
  if(reason === 'SPREAD_REJECT') baseMs = 12000;
  if(dt === 'VOLATILE_EXPIRY_DAY') baseMs += 4000;
  if(dt === 'TREND_DAY' || dt === 'GAP_TREND_DAY') baseMs = Math.max(5000, baseMs - 2000);
  if(conf >= 70) baseMs = Math.max(5000, baseMs - 1000);

  if(meta.jumpPct){
    baseMs += Math.min(12000, Math.round(meta.jumpPct * 700));
  }
  if(meta.spreadPct){
    baseMs += Math.min(15000, Math.round(meta.spreadPct * 1800));
  }
  var _demoProf = getTrueDemoTestProfile();
  if(_demoProf.enabled){
    baseMs = Math.max(2500, Math.round(baseMs * _demoProf.rejectCooldownScale));
  }
  return Math.max(_demoProf.enabled ? 2500 : 4000, baseMs);
}

function clearSideReject(side){
  if(!S.sideCooldownUntil) S.sideCooldownUntil = {CALL:0,PUT:0};
  if(!S.sideRejectState) S.sideRejectState = {CALL:null,PUT:null};
  S.sideCooldownUntil[side] = 0;
  S.sideRejectState[side] = null;
}

function registerSideReject(side, reason, meta){
  meta = meta || {};
  if(!S.sideCooldownUntil) S.sideCooldownUntil = {CALL:0,PUT:0};
  if(!S.sideRejectState) S.sideRejectState = {CALL:null,PUT:null};
  var now = Date.now();
  var cooldownMs = getAdaptiveRejectCooldownMs(side, reason, meta);
  S.sideCooldownUntil[side] = now + cooldownMs;
  S.sideRejectState[side] = {
    side: side,
    reason: reason,
    at: now,
    expiresAt: now + cooldownMs,
    index: S.ltp || 0,
    premium: meta.premium || 0,
    spreadOkTicks: 0,
    meta: meta
  };
}

function isSideRejectActive(side){
  return !!(S.sideRejectState && S.sideRejectState[side] && S.sideCooldownUntil && Date.now() < (S.sideCooldownUntil[side] || 0));
}

function refreshSideRejects(){
  if(!S.sideRejectState || !S.sideCooldownUntil) return;
  var now = Date.now();
  var cfg = getFnoCfg();
  ['CALL','PUT'].forEach(function(side){
    var st = S.sideRejectState[side];
    if(!st) return;

    if(st.reason === 'SPREAD_REJECT'){
      var bid = side === 'CALL' ? S.fnoCeBid : S.fnoPeBid;
      var ask = side === 'CALL' ? S.fnoCeAsk : S.fnoPeAsk;
      var spreadOk = false;
      if(bid > 0 && ask > bid){
        var mid = (bid + ask) / 2;
        var spreadPct = ((ask - bid) / mid) * 100;
        spreadOk = spreadPct <= cfg.maxSpreadPct;
      }
      st.spreadOkTicks = spreadOk ? ((st.spreadOkTicks || 0) + 1) : 0;
      var _demoProf = getTrueDemoTestProfile();
      if(now >= st.expiresAt && st.spreadOkTicks >= _demoProf.spreadReleaseTicks){
        addLog('fno','✓ '+side+' spread reject lifted — '+st.spreadOkTicks+' good ticks');
        clearSideReject(side);
      }
      return;
    }

    if(now >= st.expiresAt){
      clearSideReject(side);
    }
  });
}

function getSideRejectReason(side){
  if(!isSideRejectActive(side)) return '';
  var st = S.sideRejectState[side];
  if(!st) return '';
  var secs = Math.max(1, Math.ceil((S.sideCooldownUntil[side] - Date.now()) / 1000));
  if(st.reason === 'SPREAD_REJECT') return side+' spread unstable — '+secs+'s';
  if(st.reason === 'PREMIUM_JUMP_REJECT') return side+' premium jumped — '+secs+'s';
  return side+' entry cooling — '+secs+'s';
}

var _engToggleLastMs = 0;

// ═══════════════════════════════════════════════════════════════
// SMART DEFAULTS — Dynamic parameter derivation
// ═══════════════════════════════════════════════════════════════
// Called at engine start and silently on day-type changes mid-session.
// Derives all tunable risk params from just two static inputs:
//   - Capital (fno-cap)          — your money, never changes
//   - Daily loss limit (fno-loss) — your pain threshold, never changes
//
// Rules:
//   - Only tightens mid-session, never loosens while session running
//   - Never touches open positions
//   - All changes are logged so you can see what changed and why
//   - Capital and daily loss limit inputs are never modified
// ═══════════════════════════════════════════════════════════════

function isAutoRiskProfileEnabled(){
  var el = document.getElementById('fno-auto-risk');
  return el ? !!el.checked : true;
}

function getCapitalAutoRiskProfile(capital){
  capital = +capital || 0;
  var p = {
    maxDailyLoss: 1500,
    perTradeHardStop: 800,
    riskPerTradePct: 1.0,
    maxLots: 1,
    minLots: 1,
    premiumSlPct: 18
  };

  if(capital < 50000){
    p.maxDailyLoss = Math.round(capital * 0.025);
    p.perTradeHardStop = Math.round(capital * 0.008);
    p.riskPerTradePct = 1.0;
    p.maxLots = 1;
    p.premiumSlPct = 18;
  } else if(capital < 150000){
    p.maxDailyLoss = Math.round(capital * 0.03);
    p.perTradeHardStop = Math.round(capital * 0.012);
    p.riskPerTradePct = 1.5;
    p.maxLots = 2;
    p.premiumSlPct = 18;
  } else if(capital < 500000){
    p.maxDailyLoss = Math.round(capital * 0.03);
    p.perTradeHardStop = Math.round(capital * 0.01);
    p.riskPerTradePct = 0.75;
    p.maxLots = 2;
    p.premiumSlPct = 18;
  } else {
    p.maxDailyLoss = Math.round(capital * 0.035);
    p.perTradeHardStop = Math.round(capital * 0.0125);
    p.riskPerTradePct = 0.6;
    p.maxLots = 3;
    p.premiumSlPct = 18;
  }

  p.maxDailyLoss = Math.max(500, p.maxDailyLoss);
  p.perTradeHardStop = Math.max(300, p.perTradeHardStop);
  return p;
}

function toggleAutoRiskInputs(isAuto){
  ['fno-loss','fno-trade-hard-stop','fno-risk-pct','fno-lots'].forEach(function(id){
    var el = document.getElementById(id);
    if(!el) return;
    el.disabled = !!isAuto;
    el.style.opacity = isAuto ? '0.65' : '1';
    el.style.cursor = isAuto ? 'not-allowed' : '';
    if(isAuto) el.setAttribute('title','Managed automatically from capital');
    else el.removeAttribute('title');
  });
}

function applyCapitalAutoRiskProfile(trigger, silent){
  if(!isAutoRiskProfileEnabled()) return;
  var capEl = document.getElementById('fno-cap');
  if(!capEl) return;

  var cap = +capEl.value || 0;
  if(cap <= 0) return;

  var p = getCapitalAutoRiskProfile(cap);
  function setVal(id, val){
    var el = document.getElementById(id);
    if(!el) return;
    var prev = String(el.value);
    var next = String(val);
    if(prev !== next){
      el.value = val;
      try{ el.dispatchEvent(new Event('input', { bubbles:true })); }catch(_){}
      try{ el.dispatchEvent(new Event('change', { bubbles:true })); }catch(_){}
    }
  }

  setVal('fno-loss', p.maxDailyLoss);
  setVal('fno-trade-hard-stop', p.perTradeHardStop);
  setVal('fno-risk-pct', p.riskPerTradePct);
  setVal('fno-lots', p.maxLots);

  toggleAutoRiskInputs(true);

  if(!silent){
    addLog('sys','⚡ Auto risk profile ['+(trigger||'AUTO')+'] applied | cap=₹'+cap+
      ' loss=₹'+p.maxDailyLoss+' stop=₹'+p.perTradeHardStop+
      ' risk='+p.riskPerTradePct+'% lots='+p.maxLots);
    toast('success','⚡ Auto risk updated from capital ₹'+cap);
  }

  saveCfg();
}

function initAutoRiskProfileUI(){
  var tog = document.getElementById('fno-auto-risk');
  var cap = document.getElementById('fno-cap');
  if(!tog || !cap) return;

  // Default to AUTO ON unless the user explicitly turned it off before.
  // Old configs may not contain this checkbox, so preserve the HTML default.
  if(typeof tog.checked === 'undefined') tog.checked = true;

  function refreshAutoRisk(trigger, silent){
    toggleAutoRiskInputs(isAutoRiskProfileEnabled());
    if(isAutoRiskProfileEnabled()){
      applyCapitalAutoRiskProfile(trigger || 'REFRESH', !!silent);
      computeSmartDefaults('START');
    }
  }

  refreshAutoRisk('INIT', true);

  if(!tog._autoRiskBound){
    tog._autoRiskBound = true;
    tog.addEventListener('change', function(){
      toggleAutoRiskInputs(!!this.checked);
      if(this.checked){
        refreshAutoRisk('TOGGLE_ON', false);
        toast('success','⚡ Auto risk enabled');
      } else {
        addLog('warn','✋ Manual risk mode enabled');
        toast('warn','Manual risk mode enabled');
        saveCfg();
      }
    });
  }

  if(!cap._autoRiskBound){
    cap._autoRiskBound = true;
    ['input','change','blur','keyup'].forEach(function(evt){
      cap.addEventListener(evt, function(){
        if(isAutoRiskProfileEnabled()){
          refreshAutoRisk('CAPITAL_CHANGE', false);
          syncAutoRiskProfileNow(true);
        }
      });
    });
  }

  // Expose manual refresh for debugging / future buttons
  window.refreshAutoRiskProfile = function(){
    refreshAutoRisk('MANUAL_REFRESH', false);
    syncAutoRiskProfileNow(false);
  };

  if(isAutoRiskProfileEnabled()){
    syncAutoRiskProfileNow(true);
  }
}


function computeSmartDefaults(trigger){
  var capEl  = document.getElementById('fno-cap');
  var lossEl = document.getElementById('fno-loss');
  if(!capEl || !lossEl) return;

  toggleAutoRiskInputs(isAutoRiskProfileEnabled());
  if(!isAutoRiskProfileEnabled()) return;

  applyCapitalAutoRiskProfile(trigger || 'SMART', true);

  var cap      = +capEl.value  || 5000;
  var loss     = +lossEl.value || 1500;
  var dayType  = S.dayType  || 'UNKNOWN';
  var dayConf  = S.dayConf  || 0;
  var isMid      = (trigger === 'DECAY' || trigger === 'DAYTYPE_CHANGE' || trigger === 'INDEX_ROTATION');
  var isIdxRotation = (trigger === 'INDEX_ROTATION');
  var isDecay  = (trigger === 'DECAY');

  // ── Q2: Never touch an open position ─────────────────────────
  // Mid-session calls only affect sizing for the NEXT trade.
  // If a position is currently open, silently skip — do not change
  // any parameter that could affect the live trade's SL, sizing, or exit.
  if(isMid && S.fnoPos) return;

  // ── Step 1: Base risk% derived from capital + daily loss ──────
  // Assumption: max 2 trades per day should reach the daily limit.
  // riskPct = (loss / cap / 2) × 100, capped at 5%.
  // Examples:
  //   cap=15000, loss=750  → 2.5%
  //   cap=15000, loss=1500 → 5.0%  (capped)
  //   cap=50000, loss=2000 → 2.0%
  var baseRisk = Math.min(5.0, +(loss / cap / 2 * 100).toFixed(1));

  // ── Step 2: Day-type + confidence modifier ────────────────────
  var riskMult, maxLots, minScore, premSL;
  switch(dayType){
    case 'TREND_DAY':
      riskMult = dayConf >= 80 ? 1.0 : dayConf >= 60 ? 0.75 : 0.50;
      maxLots  = dayConf >= 70 ? 2   : 1;
      minScore = dayConf >= 80 ? 4   : 5;
      premSL   = 18;
      break;
    case 'GAP_TREND_DAY':
      riskMult = 0.80; maxLots = 2; minScore = 3; premSL = 20;
      break;
    case 'VOLATILE_EXPIRY_DAY':
      riskMult = 0.50; maxLots = 1; minScore = 5; premSL = 25;
      break;
    case 'SIDEWAYS_DAY':
      riskMult = 0.30; maxLots = 1; minScore = 5; premSL = 20;
      break;
    case 'FAKE_BREAKOUT_DAY':
      riskMult = 0.20; maxLots = 1; minScore = 7; premSL = 22;
      break;
    default:
      riskMult = 0.40; maxLots = 1; minScore = 5; premSL = 20;
  }

  // ── Step 2b: Index-aware parameter floors ────────────────────────────────
  //
  //   BANKNIFTY options cost ~2-3× more per lot than NIFTY (higher ATR, wider
  //   premiums). The day-type riskMult alone is calibrated for NIFTY. On BANKNIFTY
  //   the risk budget can fall below 1-lot cost, silently blocking valid trades
  //   (as seen on 2026-04-03: rawLots = floor(0.50) = 0 → entry blocked).
  //
  //   These floors only RAISE values — never override day-type tightening.
  //   riskPctMin : ensures budget covers at least 1 BN lot at typical SL.
  //   premSLMin  : gives BN's wider bid/ask spread enough breathing room.
  //   minScoreMin: BN is faster/noisier → stricter quality gate.
  //   maxLotsMax : BN moves harder — cap lots to avoid oversizing.
  //
  //   NIFTY: no floors — day-type values already calibrated for it.
  //
  var idxFloors = {
    BANKNIFTY: { riskPctMin: 1.2, premSLMin: 20, minScoreMin: 5, maxLotsMax: 2 },
    NIFTY:     { riskPctMin: 0,   premSLMin: 0,  minScoreMin: 0, maxLotsMax: 99 },
    SENSEX:    { riskPctMin: 1.2, premSLMin: 20, minScoreMin: 5, maxLotsMax: 2 }
  };
  var idxF = idxFloors[S.index] || idxFloors.NIFTY;

  // Apply minScore floor and maxLots cap from index table (quality/size guards)
  if(idxF.minScoreMin > 0) minScore = Math.max(minScore, idxF.minScoreMin);
  if(idxF.maxLotsMax < 99) maxLots  = Math.min(maxLots,  idxF.maxLotsMax);

  // ── Step 3: ATR / spread / behavior aware Premium SL tuning ─────────────
  var atrExpanding = false;
  var recentATR = null, avgATR = null;
  if(S._atrHistory && S._atrHistory.length >= 5){
    recentATR = S._atrHistory[S._atrHistory.length-1];
    avgATR    = S._atrHistory.reduce(function(a,b){return a+b;},0)/S._atrHistory.length;
    if(recentATR > avgATR * 1.5){ atrExpanding = true; }
  }

  var spreadPct = 0;
  if(S.fnoPos && S.fnoPos.entrySym){
    spreadPct = 0;
  } else if(S.fnoCeBid > 0 && S.fnoCeAsk > 0){
    spreadPct = ((S.fnoCeAsk - S.fnoCeBid) / Math.max(1, (S.fnoCeAsk + S.fnoCeBid) / 2)) * 100;
  } else if(S.fnoPeBid > 0 && S.fnoPeAsk > 0){
    spreadPct = ((S.fnoPeAsk - S.fnoPeBid) / Math.max(1, (S.fnoPeAsk + S.fnoPeBid) / 2)) * 100;
  }

  var premiumVolPct = 0;
  var premSamples = [];
  if(dayType === 'CALL') premSamples = safeArr(S._cePremSamples);
  if(dayType === 'PUT') premSamples = safeArr(S._pePremSamples);
  if(!premSamples.length) premSamples = safeArr(S._cePremSamples).concat(safeArr(S._pePremSamples)).slice(-40);
  if(premSamples.length >= 6){
    var pAvg = premSamples.reduce(function(a,b){return a + (+b || 0);}, 0) / premSamples.length;
    var pVar = premSamples.reduce(function(a,b){ var x=(+b||0)-pAvg; return a + x*x; }, 0) / premSamples.length;
    premiumVolPct = pAvg > 0 ? (Math.sqrt(pVar) / pAvg) * 100 : 0;
  }

  var behavior = (typeof getActiveTestingLabBehavior === 'function' ? getActiveTestingLabBehavior() : null) || dayType || 'UNKNOWN';
  var behaviorAdjMap = {
    TREND_DAY: -2,
    GAP_TREND_DAY: +1,
    VOLATILE_EXPIRY_DAY: +5,
    SIDEWAYS_DAY: +2,
    FAKE_BREAKOUT_DAY: +4,
    COOLING: +1,
    UNKNOWN: 0
  };
  premSL += (behaviorAdjMap[behavior] || 0);
  if(dayConf >= 80 && (behavior === 'TREND_DAY' || behavior === 'GAP_TREND_DAY')) premSL -= 1;
  if(atrExpanding) premSL += 4;
  if(recentATR && avgATR && recentATR > avgATR * 1.25) premSL += 2;
  if(spreadPct >= 0.6) premSL += 2;
  if(spreadPct >= 1.0) premSL += 2;
  if(premiumVolPct >= 8) premSL += 2;
  if(premiumVolPct >= 12) premSL += 2;
  premSL = Math.max(12, Math.min(32, Math.round(premSL)));

  // ── Step 3b: Apply index-aware premSL floor (after ATR tuning clamp) ──────
  // Done here (after the Math.max/min clamp above) so BN floor always wins
  // even when ATR tuning would have left premSL below the index minimum.
  var premSLPreIdx = premSL;
  if(idxF.premSLMin > 0 && premSL < idxF.premSLMin){
    premSL = idxF.premSLMin;
  }

  var finalRisk = +(baseRisk * riskMult).toFixed(1);

  // ── Step 3c: Apply index-aware riskPct floor ──────────────────────────────
  // MUST run after finalRisk is computed from baseRisk × riskMult so we
  // only raise it, never lower it.  Logged separately so it's auditable.
  var finalRiskPreIdx = finalRisk;
  if(idxF.riskPctMin > 0 && finalRisk < idxF.riskPctMin){
    finalRisk = idxF.riskPctMin;
  }

  var hardStop  = +(document.getElementById('fno-trade-hard-stop') ? document.getElementById('fno-trade-hard-stop').value : 0) || Math.round(loss * 0.4);

  // ── Dynamic stability: debounce repeated identical smart-param writes ─────
  var behaviorKey = (typeof getActiveTestingLabBehavior === 'function' ? getActiveTestingLabBehavior() : null) || 'NATURAL';
  var dynamicFp = [
    trigger || 'SMART',
    dayType || 'UNKNOWN',
    getDynamicConfBucket(dayConf),
    behaviorKey,
    S.index || 'NIFTY',   // index included — rotation always produces a new fp
    finalRisk,
    maxLots,
    minScore,
    premSL,
    hardStop,
    isDecay ? 1 : 0,
    isMid ? 1 : 0
  ].join('|');

  // INDEX_ROTATION is added to the force list because riskPct and premSL are
  // safety-critical sizing parameters — a stale hold after rotating to BANKNIFTY
  // leaves the budget too small to cover 1 lot, blocking valid trades entirely.
  // minScore and maxLots are also recomputed but are quality/ceiling params and
  // would be caught by the normal isMid "only tighten" guard anyway.
  var forceDynamicApply = /^(START|INIT|TOGGLE_ON|CAPITAL_CHANGE|MANUAL_REFRESH|INDEX_ROTATION)$/i.test(String(trigger || ''));
  if(!shouldApplyDynamicFingerprint(dynamicFp, trigger || 'SMART', {
    holdMs: isMid ? 120000 : 15000,
    force: forceDynamicApply
  })) return;

  // ── Q2 Mid-session: only tighten, never loosen ───────────────
  if(isMid){
    var curRisk  = +document.getElementById('fno-risk-pct').value  || 99;
    var curLots  = +document.getElementById('fno-lots').value      || 99;
    var curScore = +(document.getElementById('fno-min-entry-score')||{value:0}).value || 0;
    var willTighten = (finalRisk < curRisk) || (maxLots < curLots) || (minScore > curScore);
    if(!willTighten) return; // nothing to tighten — skip silently
  }

  // ── Write to UI inputs ────────────────────────────────────────
  function setEl(id, val){ var el=document.getElementById(id); if(el) el.value=val; }
  setEl('fno-risk-pct',        finalRisk);
  setEl('fno-lots',            maxLots);
  setEl('fno-prem-sl',         premSL);
  setEl('fno-trade-hard-stop', hardStop);
  setEl('fno-min-entry-score', minScore);
  var premDispEl = document.getElementById('prem-sl-display');
  if(premDispEl) premDispEl.textContent = premSL + '% drop → auto exit';

  // ── Q3: Disable aggressive entry paths after decay ────────────
  // Aggressive paths: P1_EARLY (pre-breakout without prevH confirmation)
  //                   BB_PRE   (pre-squeeze entry before breakout confirmed)
  // On a decayed TREND_DAY (confidence dropped 25+ pts), these paths have the
  // highest false-signal rate. Confirmed entries (P1, BB_SQ, BB_NRM) still allowed.
  // On fresh engine start the paths follow normal day-type logic — no override.
  if(isDecay){
    S._smartDisableP1Early    = true;
    S._smartDisableBBPre      = true;
    // Block TREND_CONT entries after decay — the regime classification is now
    // unreliable. On 2026-04-03 a TREND_CONT_PUT entered 28s after a 75→34
    // score collapse and was immediately rejected (SL_FAST_FAIL, -₹437).
    // S.dayType still reads TREND_DAY and dayConf still shows 75% at that tick —
    // the stale values make TREND_CONT think the regime is valid when it is not.
    // Clears automatically when day type re-establishes with conf >= 65%, or on
    // engine start. Does not block BB_SQ, BB_NRM, RSI_P1 confirmed entries.
    S._smartDisableTrendCont  = true;
  } else {
    // On engine start: clear any stale decay flags
    S._smartDisableP1Early    = false;
    S._smartDisableBBPre      = false;
    S._smartDisableTrendCont  = false;
  }

  // ── Q1: Silent execution + visible alert in the UI ───────────
  // Log silently to activity log (always). Show a toast alert so you
  // see it immediately without having to open the log panel.
  // Build index-floor annotation — only shown when floors actually raised a value
  var idxNote = '';
  if(finalRisk > finalRiskPreIdx) idxNote += ' risk↑'+finalRiskPreIdx+'→'+finalRisk+'%['+S.index+']';
  if(premSL    > premSLPreIdx)    idxNote += ' premSL↑'+premSLPreIdx+'→'+premSL+'%['+S.index+']';

  var ctx = dayType+' conf:'+dayConf+'% premSLdyn:'+premSL+'%'+(atrExpanding?' ATR↑':'')+(isMid?' [decay tighten]':'');
  var pathNote = (isDecay) ? ' | P1_EARLY+BB_PRE DISABLED' : '';
  addLog('sys','⚙ Smart params ['+trigger+'/'+( S.index||'?')+']: risk='+finalRisk+'% lots='+maxLots+
         ' premSL='+premSL+'% stop=₹'+hardStop+' score='+minScore+pathNote+idxNote+' — '+ctx);
  if(isMid){
    if(isIdxRotation){
      toast('fno','⚙ Params recalibrated for '+S.index+': risk→'+finalRisk+'%'+
            (idxNote ? ' (idx floors applied)' : ''));
    } else {
      toast('warn','⚙ Params tightened: risk→'+finalRisk+'% lots→'+maxLots+
            (isDecay?' | P1_EARLY+BB_PRE off':''));
    }
  }

  saveCfg();
}
function toggleEng(){
  var now = Date.now();
  if(now - _engToggleLastMs < 1000) return; // ignore double-clicks within 1 second
  _engToggleLastMs = now;
  S.running ? stopEng() : startEng();
}
function startEng(){
  // ── Smart defaults: derive all risk params from capital + daily loss + day-type ──
  // Called at engine start. Silently writes sensible values into the UI inputs
  // so the user never needs to manually tune risk%, lots, SL, or score.
  // Capital and daily loss limit are read-only inputs — never touched here.
  computeSmartDefaults('START');

  // Warn if premium SL is dangerously low before starting
  if(S.mode==='fno'){
    var cfg=getFnoCfg();
    if(cfg.premSL < 8){
      addLog('warn','⚠ Premium SL '+cfg.premSL+'% is very tight — option may hit SL on normal bid/ask noise. Recommended: 10–20%.');
    } else if(cfg.premSL < 12){
      addLog('fno','ℹ Premium SL '+cfg.premSL+'% is workable but tight. For volatile days consider 15–20%.');
    }
  }
  S.running=true;
  // Fix #23: if engine is started while a stale fnoPos exists (e.g. after a page refresh
  // mid-trade or engine stop/start cycle), warn the user and clear the ghost position.
  // Without this, all entry guards fire 'Already holding position' indefinitely.
  if(S.fnoPos){
    addLog('warn','⚠ Engine started with stale open position ('+S.fnoPos.type+' '+S.fnoPos.entrySym+') — clearing ghost position. Verify real broker status manually.');
    toast('warn','⚠ Ghost position cleared — check broker');
    S.fnoPos = null; S.bbSL=0; S.bbTarget=0; S.fnoIndexSL=0; S.fnoIndexSLType=''; S.entryPending=false; S.exitPending=false; S.addLotPending=false; S.fnoLockedLtp=0; S.fnoLockedBid=0; S.fnoLockedAsk=0; S._heldQuotePending=false; S._heldQuoteErrLogged=false;
  }
  S.cooldownUntil=0;  // reset cooldown on fresh start
  S.sameSideProfitLockUntil = {CALL:0, PUT:0};
  S.pendingEntry = null;
  S.lastExitMeta = null;
  S.sideCooldown={CALL:0,PUT:0};
  S.flatMarketLockUntil = {CALL:0,PUT:0};
  S.postFailLockUntil = {CALL:0,PUT:0};
  S._cdSnap=null;     // reset condition snapshot
  S._consecLossPauseActive=false; // reset consecutive-loss pause state
  S.consecLosses=0;   // reset consecutive loss counter
  // Reset entry decay flags — must happen unconditionally in startEng, NOT inside
  // computeSmartDefaults which returns early when auto-risk is disabled.
  // Without this, flags set by a previous session's decay persist into the next
  // session via S state, blocking all TREND_CONT entries even on clean new sessions.
  S._smartDisableP1Early   = false;
  S._smartDisableBBPre     = false;
  S._smartDisableTrendCont = false;
  // Reset WATCH MODE state on fresh engine start
  S._watchMode             = { active: false };
  S._watchModeEntryActive  = false;
  // Journal and signal log are intentionally NOT reset here — use the 🗑 CLEAR button
  // in the journal tab to explicitly wipe them. This preserves trade history when the
  // engine is paused and restarted for config changes or after consecutive-loss pauses.
  S.lastExitType='';  // reset re-entry direction guard
  S.lastExitIndex=0;
  S.lastExitPremium=0;
  S.lastExitQuality='';
  S._spreadOkTicks=0;
  S._p1EarlyScalePending=false;
  S._p1EarlyEntryCandle=0;
  // Reset escalation tracking
  S._escalCallChurn=[]; S._escalPutChurn=[];
  S._escalCallFastFail=[]; S._escalPutFastFail=[];
  S._escalCallReversal=0; S._escalPutReversal=0;
  S._sideLockCall=0; S._sideLockPut=0;
  S.squeezeActive=false; // reset squeeze state tracker
  S._ceLastLtp=0; S._ceTicks=0; S._ceFetchCount=0; S._ceTickWindow=[];  // reset tick activity
  S._peLastLtp=0; S._peTicks=0; S._peFetchCount=0; S._peTickWindow=[];
  S.entryPending=false; S.exitPending=false; S.addLotPending=false; S.fnoLockedLtp=0; S.fnoLockedBid=0; S.fnoLockedAsk=0; S._heldQuotePending=false; S._heldQuoteErrLogged=false; S._entrySignalSnapshot={CALL:0,PUT:0};
  S.fnoCeBid=0; S.fnoCeAsk=0; S.fnoPeBid=0; S.fnoPeAsk=0;  // reset bid/ask
  S._ceLastSeenPremium=0; S._peLastSeenPremium=0;            // reset premium snapshots
  S._cePremSamples=[]; S._pePremSamples=[];                  // reset premium ATR sample arrays
  // Reset fast-failure state
  S.fnoEntryCandleTs=0; S.fnoEntryIndexPrice=0;
  S.fnoEntryBBUpper=0;  S.fnoEntryBBLower=0;
  S.fnoBarsSinceEntry=0; S.fnoPeakPremium=0; S.fnoBreakoutExtended=false;
  S._postEntryIndexHigh=0; S._postEntryIndexLow=0; S._rsi2FollowChecked=false; S._ffVwapBreachCount=0;
  S._openBypassLoggedMin = null;  // reset opening block bypass log tracker
  S._exitRetryReason = null;      // Bug B: clear any stale exit retry from previous session
  S._exitRetryQty    = null;
  S._prevBBWidth=null;  // reset BBW expanding tracker
  
  // Journal clear timestamp tracker
  S._journalClearedAt = null;

  // Day-type engine reset — but only if we have no live candles yet.
  // If today's candles are already loaded (mid-session restart or refresh),
  // preserve the day-type state so CONT entries don't need to wait 6 candles
  // before the classifier recovers. detectDayType() will immediately recompute
  // from the existing live candles on the first engTick anyway.
  var _liveCandlesNow = S.candles.filter(function(c){return !c.historical;}).length;
  if(_liveCandlesNow < 6){
    S.dayScores={trend:0,chop:0,volatility:0,fakeBreakout:0,gap:0};
    S.dayType='UNKNOWN'; S.dayConf=0; S.dayTypeReason=''; S.dayTypeSince=Date.now();
  }
  // Always reset prev tracking to avoid stale change detection
  S.dayTypePrev='UNKNOWN'; S.dayTypeConfPrev=0;
  S._autoIdxEnabled=false;
  S._decayLogged25=false; S._decayLogged40=false;
  S._adoptionScore=0; S._dropConfirmCount=0;
  S._vwapCrossCount=0; S._vwapSide=null; S._failedBreakouts=0; S._successBreakouts=0;
  S._lastBreakoutCandle=0; S._lastBreakoutDir=null; S._lastBreakoutIdx=0;
  S._atrHistory=[]; S._openGapPct=0; S._openGapCounted=false; S._failedTradesDay=0;
  S._dynRiskPct=null; S._dynMaxLots=null; S._dynMinLots=null;
  S._dynEntriesBlocked=false; S._dynStricter=false;
  S._dynDisableP2=false; S._dynBBSQOnly=false; S._dynBlockNDH=false;
  S._dynTrendBonus=false; S._dynTighterNP=false;
  S._smartDisableP1Early=false; S._smartDisableBBPre=false;  // Q3: reset on fresh start
  S._rocketFiredThisLeg=false;  // RSI_ROCKET: reset leg flag on fresh engine start
  S._lastDayModeLog='';
  // Reset new-fix state variables so they never carry over between sessions
  S._gapDayContBlock     = false;   // reset gap-day CONT block on fresh engine start
  S._gapDayContBlockCall = false;
  S._gapDayContBlockPut  = false;
  S._gapDayChecked       = false;
  S._gapDayOpenRsi       = 0;
  S._lastSig = null;          // Bug H: clear cached signal
  S._pendingEntryScore = 0;   // Bug T: clear pending score
  S._sessionPeak = 0;         // Bug L: reset drawdown tracking
  S._sessionMaxDD = 0;
  S._infraPendingSide = null; // Fix 3: clear any deferred infra-pending entry
  S._infraLock = null;        // clear infra lock on engine stop
  S._entryConfirmState = null;
  S._familyConfirmCount = { CALL_CONT:0, PUT_CONT:0 };
  S._contV2State = null;
  S.sideCooldown = {CALL:0,PUT:0};
  document.getElementById('eb').textContent='STOP ALGO';
  document.getElementById('eb').className='eb st';
  t('ebadge','RUNNING');document.getElementById('ebadge').className='ib ibuy';
  var eb2=document.getElementById('ebadge2'); if(eb2){eb2.textContent='RUNNING';eb2.className='ib ibuy';}
  var mode=S.mode==='fno'?'F&O RSI+EMA+VWAP+BB on '+S.index:'CASH EMA+RSI+VWAP on '+S.sym;
  addLog(S.mode==='fno'?'fno':'sys','▶ Algo engine started — '+mode);
  if(S.mode==='fno' && S.token && S.token !== 'DEMO'){
    addLog('sys','ℹ Spread guard inactive — Groww /live-data/quote API does not support FNO segment. Using /ltp only. All other guards active.');
  }
  toast(S.mode==='fno'?'fno':'info','Algo started — '+mode);
  if(typeof ensureAdaptiveRuntimeTimers === 'function') ensureAdaptiveRuntimeTimers(true);
  else S.engInt=setInterval(engTick,5000);
}
window.addEventListener('unhandledrejection', function(event){
  var reason = event && event.reason;
  var msg = reason && reason.message ? reason.message : String(reason);
  console.error('❌ Unhandled promise rejection:', reason);
  try{ addLog('err', '❌ Unhandled promise rejection: ' + msg); }catch(_){}
});

async function safeAsync(tag, fn){
  try{ return await fn(); }
  catch(e){
    var msg = e && e.message ? e.message : String(e);
    console.error('❌ ' + tag + ':', e);
    try{ addLog('err', '❌ ' + tag + ': ' + msg); }catch(_){ }
    return null;
  }
}

function stopEng(){
  S.running=false;if(S.engInt)clearInterval(S.engInt);
  if(S.tickInt){ clearInterval(S.tickInt); S.tickInt = null; }
  S._runtimeProfileKey='';
  clearSideReject('CALL'); clearSideReject('PUT');
  if(S.heldQuoteInt){ clearInterval(S.heldQuoteInt); S.heldQuoteInt = null; }
  S._lastSig = null;  // Bug H: clear cached signal so next start is fresh
  S._entryConfirmState = null;
  S._familyConfirmCount = { CALL_CONT:0, PUT_CONT:0 };
  S._contV2State = null;
  
  // Clear opportunity lock when engine stops
  clearIdxOpportunityLock('engine stopped');
  
  // 4-PHASE WARMUP: Save candles and analyze blocked signals at end of day
  if(typeof FourPhaseWarmup !== 'undefined' && S.mode === 'fno'){
    FourPhaseWarmup.saveYesterdayCandles(S.candles, { symbol: S.index, timeframeMinutes: 5 });
    var analysis = (typeof FourPhaseWarmup.analyzeBlockedSignals === 'function') ? FourPhaseWarmup.analyzeBlockedSignals() : { totalBlocked: 0, byType: {} };
    addLog('fno','💾 Candles saved for tomorrow | Blocked signals: '+analysis.totalBlocked);
  }
  
  // ADAPTIVE RSI: Performance breakdown by mode
  if(typeof AdaptiveRsi !== 'undefined' && S.mode === 'fno'){
    var breakdown = AdaptiveRsi.getBreakdownReport();
    addLog('fno', breakdown);
  }
  
  document.getElementById('eb').textContent='START ALGO';
  document.getElementById('eb').className='eb '+(S.mode==='fno'?'fno-go':'go');
  t('ebadge','STOPPED');document.getElementById('ebadge').className='ib ihold';
  var eb2s=document.getElementById('ebadge2'); if(eb2s){eb2s.textContent='STOPPED';eb2s.className='ib ihold';}
  addLog('sys','■ Algo engine stopped');
}

async function engTick(){
  if(S.mode==='fno'){
    if(!S.running) return;
    if(typeof ensureAdaptiveRuntimeTimers === 'function') ensureAdaptiveRuntimeTimers(false);
    refreshSideRejects();

    // ── Market hours guard (PAPER + LIVE only, not true DEMO) ──────────────
    // True DEMO uses simulated prices and can run any time.
    // PAPER and LIVE use real Groww prices — after 15:30 IST the feed goes
    // stale (identical OHLC every candle) and signals are meaningless.
    // Allow a 5-minute buffer (15:35) so late exits can complete cleanly.
    var isTrueDemo = !S.token || S.token === 'DEMO';
    if(!isTrueDemo){
      var istM = getISTMins();
      var mktOpen  = 9 * 60 + 15;   // 9:15 AM
      var mktClose = 15 * 60 + 35;  // 15:35 IST (5-min buffer after 15:30)
      if(istM < mktOpen || istM >= mktClose){
        var isAfterClose = istM >= mktClose;
        if(isAfterClose){
          // Show closed status, auto-stop if position is flat
          updateFnoStatusBadge('MARKET CLOSED — 15:30 IST', 'ihold');
          if(!S.fnoPos && !S._mktClosedLogged){
            S._mktClosedLogged = true;
            addLog('sys', '⏹ Market closed (15:30 IST) — engine paused. No live prices after close.');
          }
        } else {
          updateFnoStatusBadge('PRE-MARKET — opens 9:15 AM IST', 'ihold');
        }
        return;
      }
      // Reset the logged flag when market re-opens next day
      S._mktClosedLogged = false;
    }

    var totalCandles = S.candles.length + (S.candleCur ? 1 : 0);
    var liveCandles  = S.candles.filter(function(c){return !c.historical;}).length + (S.candleCur&&!S.candleCur.historical?1:0);
    if(S._historyRequired && !S._historySeedReady){
      updateFnoStatusBadge('HISTORY REQUIRED — '+(S._historyBlockReason || ('have '+totalCandles+' candles')),'ihold');
      return;
    }
    if(totalCandles < FNO_MIN_TRADE_CANDLES){
      // Not enough data yet (historical preload may have failed or in demo)
      updateFnoStatusBadge('WARMING UP '+totalCandles+'/'+FNO_MIN_TRADE_CANDLES+' candles','ihold');
      return;
    }
    // If all candles are historical seed (no live data yet), show status but allow
    if(liveCandles === 0){
      updateFnoStatusBadge('HISTORY LOADED — Waiting for 9:15 AM','ibuy');
      // Don't block — allow engine to process signals when market opens
    }
  } else {
    if(!S.running || S.prices.length < 15) return;
  }
  // Auto square-off — IST only, skip in demo
  if(!S.isDemo && S.strats.sq){
    var istM = getISTMins();
    if(istM >= 910){
      if(S.mode==='cash'&&S.pos!==0){addLog('warn','⏰ Auto square-off (CASH)');await execCashOrd('SELL',Math.abs(S.pos),'SQ-OFF');return;}
      if(S.mode==='fno'&&S.fnoPos){
        if(S.exitPending){
          updateFnoStatusBadge('⏳ SQ-OFF — exit pending','ihold'); return;
        }
        addLog('warn','⏰ Auto square-off (F&O)');await exitFnoPosition('SQ-OFF');return;
      }
    }
  }
  if(S.mode==='cash') await safeAsync('cashTick', cashTick);
  else await safeAsync('fnoTick', fnoTick);
}

// ── CASH TICK ─────────────────────────────────────────────────
async function cashTick(){
  var cfg=getCfg();
  if(-S.realPnl>=cfg.loss){addLog('warn','⛔ Daily loss limit hit');stopEng();toast('err','Loss limit reached');return;}
  var x=computeCashSig();
  if(x.sig==='BUY'&&S.pos===0){var a=x.at||S.ltp*0.01;var q=Math.min(Math.floor(cfg.cap*cfg.risk/(1.5*a)),cfg.qty);if(q>0)await execCashOrd('BUY',q,'ALGO '+x.conf+'%');}
  else if(x.sig==='SELL'&&S.pos>0)await execCashOrd('SELL',S.pos,'ALGO '+x.conf+'%');
}

// ── F&O TICK ──────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════
// DAY-TYPE ENGINE — Dynamic regime detection + behavior switching
// Sits as a supervisory layer above all entry/exit logic.
// Does NOT replace any existing guard — only tightens parameters.
// ═══════════════════════════════════════════════════════════════

// ── Constants ────────────────────────────────────────────────
var DT_MIN_HOLD_MS    = 10 * 60 * 1000;  // 10 min minimum before mode can switch
var DT_CONF_THRESHOLD = 55;              // minimum confidence to adopt a new mode
var DT_SWITCH_MARGIN  = 10;             // new mode must beat current by this many points

// ── Score clamp helper ───────────────────────────────────────
function cl(v){ return Math.max(0, Math.min(100, v)); }

// ── computeDayTypeScores() ───────────────────────────────────
// Returns { trend, chop, volatility, fakeBreakout, gap } each 0–100
// Uses only live intraday candles and already-computed indicators
function computeDayTypeScores(){
  var allC    = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  // Count live candles — real today's candles first.
  // pseudoLive (yesterday's last 6 marked as warmup proxy) are only counted
  // when zero real live candles exist yet (pre-market warmup).
  // Once any real live candles exist, pseudoLive are excluded so yesterday's
  // character doesn't distort today's day-type scoring.
  var realLiveC = allC.filter(function(c){ return !c.historical; });
  var liveC = realLiveC.length > 0
    ? realLiveC                                                          // use only real candles
    : allC.filter(function(c){ return !c.historical || c.pseudoLive; }); // pre-market: use proxy
  var n       = liveC.length;
  if(n < 6) return {
    trend:0, chop:0, volatility:0, fakeBreakout:0, gap:0,
    _emaSep:0, _vwapX:0, _rsiStab:0, _atrExp:0,
    _bodyScore:0, _vwapPersist:0, _fbScore:0, _gapPct:'0.00',
    _warmup: true  // flag so detectDayType can show a clean message
  };

  var closes  = liveC.map(function(c){ return c.c; });
  var highs   = liveC.map(function(c){ return c.h; });
  var lows    = liveC.map(function(c){ return c.l; });
  var vols    = liveC.map(function(c){ return c.v; });

  // ── Indicator snapshots ─────────────────────────────────
  var r9      = rsi(closes, 9);
  var e9      = ema(closes, 9);
  var e20     = closes.length >= 20 ? ema(closes, 20) : null;
  var vw      = vwap(closes, vols);
  var curATR  = (trueAtr(liveC, Math.min(14, n-1)) || atr(closes, Math.min(14, n-1)));

  // ── EMA separation strength (0–100) ────────────────────
  // Strong separation = trend. Weak/crossing = chop.
  var emaSep  = 0;
  if(e9 && e20 && e20 > 0){
    var sepPct = Math.abs(e9 - e20) / e20 * 100;
    emaSep = Math.min(100, sepPct / 0.3 * 100);  // 0.3% separation = 100 score
  }

  // ── VWAP cross frequency ────────────────────────────────
  // Count how many of the last 12 candles crossed VWAP
  var vwapCrossScore = 0;
  if(vw && n >= 6){
    var crossesRecent = 0;
    var window12 = liveC.slice(-12);
    for(var ci=1; ci<window12.length; ci++){
      var prevAbove = window12[ci-1].c > vw;
      var curAbove  = window12[ci].c   > vw;
      if(prevAbove !== curAbove) crossesRecent++;
    }
    // 0 crosses = trend, 6+ crosses = very choppy
    vwapCrossScore = Math.min(100, crossesRecent / 6 * 100);
  }

  // ── RSI stability ───────────────────────────────────────
  // Measure how much RSI oscillates vs stays on one side
  var rsiStab = 0;
  if(n >= 8){
    var rsiVals = [];
    for(var ri=0; ri<liveC.length && ri<15; ri++){
      var rsiSlice = closes.slice(0, liveC.length - ri);
      var rv = rsi(rsiSlice, 9);
      if(rv !== null) rsiVals.unshift(rv);
    }
    if(rsiVals.length >= 4){
      var rsiAbove55 = rsiVals.filter(function(v){ return v > 55; }).length;
      var rsiBelow45 = rsiVals.filter(function(v){ return v < 45; }).length;
      var rsiNeutral = rsiVals.length - rsiAbove55 - rsiBelow45;
      // High neutral count = oscillating = chop
      rsiStab = rsiNeutral / rsiVals.length * 100;  // 0=stable, 100=all neutral
    }
  }

  // ── ATR expansion vs rolling average ────────────────────
  var atrExpansion = 0;
  if(curATR && S._atrHistory.length >= 3){
    var avgATR = S._atrHistory.reduce(function(a,b){return a+b;},0) / S._atrHistory.length;
    if(avgATR > 0){
      var ratio = curATR / avgATR;
      atrExpansion = Math.min(100, Math.max(0, (ratio - 1) * 200));
    }
  }

  // ── Candle quality (body vs wick ratio) ─────────────────
  // Wick-heavy = fake breakouts. Body-dominant = trend.
  var bodyScore = 0;
  if(n >= 4){
    var recentC = liveC.slice(-8);
    var totalBody=0, totalRange=0;
    recentC.forEach(function(c){
      var body  = Math.abs(c.c - c.o);
      var range = c.h - c.l;
      if(range > 0){ totalBody+=body; totalRange+=range; }
    });
    if(totalRange > 0) bodyScore = totalBody / totalRange * 100;
  }

  // ── VWAP persistence (price staying on one side) ────────
  var vwapPersist = 0;
  if(vw && n >= 6){
    var above = liveC.slice(-12).filter(function(c){ return c.c > vw; }).length;
    var below  = liveC.slice(-12).filter(function(c){ return c.c < vw; }).length;
    var total12 = Math.min(12, n);
    vwapPersist = Math.max(above, below) / total12 * 100;
  }

  // ── Failed breakout ratio ───────────────────────────────
  var fbScore = 0;
  var totalBreakouts = S._failedBreakouts + S._successBreakouts;
  if(totalBreakouts >= 2){
    fbScore = S._failedBreakouts / totalBreakouts * 100;
  }

  // ── Opening gap ────────────────────────────────────────
  var gapScore = Math.min(100, Math.abs(S._openGapPct) / 0.5 * 100);

  // ─────────────────────────────────────────────────────────
  // SCORE COMPUTATION
  // ─────────────────────────────────────────────────────────

  // TREND score: high EMA sep + high VWAP persist + low VWAP crosses + body-dominant candles
  var trendScore = Math.round(
    emaSep        * 0.30 +
    vwapPersist   * 0.30 +
    (100 - vwapCrossScore) * 0.20 +
    bodyScore     * 0.10 +
    (100 - rsiStab) * 0.10
  );

  // CHOP score: low EMA sep + high VWAP crosses + RSI near 50 + low body
  var chopScore = Math.round(
    (100 - emaSep)     * 0.25 +
    vwapCrossScore     * 0.30 +
    rsiStab            * 0.25 +
    (100 - bodyScore)  * 0.10 +
    Math.min(100, fbScore) * 0.10
  );

  // VOLATILITY score: high ATR expansion + high VWAP crosses
  var volScore = Math.round(
    atrExpansion       * 0.55 +
    vwapCrossScore     * 0.25 +
    (100 - bodyScore)  * 0.20
  );

  // FAKE BREAKOUT score: high failed breakout ratio + wick heavy candles
  var fbDayScore = Math.round(
    fbScore            * 0.50 +
    (100 - bodyScore)  * 0.30 +
    vwapCrossScore     * 0.20
  );

  // GAP score: large opening gap held + VWAP persistence
  var gapDayScore = Math.round(
    gapScore           * 0.60 +
    vwapPersist        * 0.40
  );

  // ── RSI crash penalty ───────────────────────────────────
  // When RSI is consistently pinned below 35 across the last 8 candles,
  // the session is a panic/crash — not a tradeable trend.
  // TREND_DAY classification is misleading in this context because
  // vwapPersist (price stuck below VWAP all session) scores high for trend,
  // but entering a PUT when RSI is already at 15 is bottom-chasing.
  //
  // Gate: at least 5 live candles AND RSI < 35 for >= 60% of last 8.
  // Effect: trendScore reduced by 30 (brings it below CHOP/VOLATILE),
  //         volScore boosted by 20 (crash = high volatility).
  // Both are capped at their 0–100 bounds.
  var crashMode = false;
  if(n >= 5){
    var last8C = liveC.slice(-8);
    var rsiBelowCrash = 0;
    last8C.forEach(function(c){
      var sliceCloses = closes.slice(0, liveC.indexOf(c) + 1);
      var rv = sliceCloses.length >= 5 ? rsi(sliceCloses, 9) : null;
      if(rv !== null && rv < 35) rsiBelowCrash++;
    });
    crashMode = (rsiBelowCrash / last8C.length) >= 0.60;
  }
  if(crashMode){
    trendScore = Math.max(0, trendScore - 30);
    volScore   = Math.min(100, volScore + 20);
  }

  // Clamp all 0–100
  return {
    trend:       cl(trendScore),
    chop:        cl(chopScore),
    volatility:  cl(volScore),
    fakeBreakout:cl(fbDayScore),
    gap:         cl(gapDayScore),
    // Pass through for reason building
    _emaSep:      Math.round(emaSep),
    _vwapX:       Math.round(vwapCrossScore),
    _rsiStab:     Math.round(rsiStab),
    _atrExp:      Math.round(atrExpansion),
    _bodyScore:   Math.round(bodyScore),
    _vwapPersist: Math.round(vwapPersist),
    _fbScore:     Math.round(fbScore),
    _gapPct:      S._openGapPct.toFixed(2)
  };
}

// ── detectDayType() ──────────────────────────────────────────
// Applies hysteresis and confidence threshold before switching.
// Updates S.dayType, S.dayConf, S.dayTypeReason.
function detectDayType(){
  var activeLabBehavior = (typeof getActiveTestingLabBehavior === 'function')
    ? getActiveTestingLabBehavior()
    : null;

  if(activeLabBehavior && activeLabBehavior !== 'COOLING'){
    S.dayType = activeLabBehavior;
    S.dayConf = 100;
    S.dayTypeReason = 'Trading Testing Lab forced behavior';
    return;
  }

  if(activeLabBehavior === 'COOLING'){
    S.dayType = 'UNKNOWN';
    S.dayConf = 0;
    S.dayTypeReason = 'Trading Testing Lab cooling phase';
    return;
  }
  
  var scores = computeDayTypeScores();
  S.dayScores = {
    trend:       scores.trend,
    chop:        scores.chop,
    volatility:  scores.volatility,
    fakeBreakout:scores.fakeBreakout,
    gap:         scores.gap
  };

  // Find best candidate
  var best     = 'UNKNOWN', bestConf = 0;
  var dayMap = [
    ['TREND_DAY',          scores.trend],
    ['SIDEWAYS_DAY',       scores.chop],
    ['VOLATILE_EXPIRY_DAY',scores.volatility],
    ['FAKE_BREAKOUT_DAY',  scores.fakeBreakout],
    ['GAP_TREND_DAY',      scores.gap],
  ];
  dayMap.forEach(function(pair){
    if(pair[1] > bestConf){ best=pair[0]; bestConf=pair[1]; }
  });

  // Build reason string — show clean waiting message during warmup
  var reason;
  if(scores._warmup){
    var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
    reason = 'Waiting for live data — '+liveCount+'/6 candles needed for day-type detection';
  } else {
    // Safe formatter: NaN or undefined → 0, to prevent "NaN%" or "undefined%" in UI
    function sf(v){ var n=+v; return isNaN(n)?0:n; }
    reason = 'EMAspread:'+sf(scores._emaSep)+'% | VWAPx:'+sf(scores._vwapX)+'% | '+
             'RSIosc:'+sf(scores._rsiStab)+'% | ATRexp:'+sf(scores._atrExp)+'% | '+
             'body:'+sf(scores._bodyScore)+'% | VWAPpersist:'+sf(scores._vwapPersist)+'%'+
             (Math.abs(+scores._gapPct)>0.3?' | gap:'+scores._gapPct+'%':'')+
             (S._failedBreakouts>0?' | failedBOs:'+S._failedBreakouts:'');
  }

  // ── Confidence decay: early re-evaluation on severe score drop ──────────
  //
  //   The hold time (DT_MIN_HOLD_MS = 10 min) prevents noise-driven flapping.
  //   But a genuine mid-session regime change (trend → sideways, gap fade) can
  //   cause the current type's score to collapse well before the hold expires.
  //
  //   Drop measurement uses S._adoptionScore — the raw type score recorded at the
  //   moment the current day-type was adopted. This is always from the same
  //   scoring call as curTypeScore, so the delta is framework-consistent even
  //   if component weights change in future patches.
  //
  //   Two-tick confirmation: the drop must be seen on 2 consecutive detectDayType()
  //   calls before decay fires. detectDayType() runs every engTick (5s), so 2
  //   consecutive = 10s minimum. This prevents a single vol spike, brief VWAP
  //   cross, or stale candle from accelerating re-evaluation.
  //
  //   Thresholds:
  //     drop ≥ 40 pts for 2 ticks → hold cleared (clear reversal confirmed)
  //     drop ≥ 25 pts for 2 ticks → hold halved to ~5 min
  //
  var curTypeScoreMap = {
    TREND_DAY:          scores.trend,
    SIDEWAYS_DAY:       scores.chop,
    VOLATILE_EXPIRY_DAY:scores.volatility,
    FAKE_BREAKOUT_DAY:  scores.fakeBreakout,
    GAP_TREND_DAY:      scores.gap,
    UNKNOWN:            0
  };
  var curTypeScore = curTypeScoreMap[S.dayType] || 0;
  // Compare against _adoptionScore (framework-consistent), not S.dayConf
  var refScore     = S._adoptionScore > 0 ? S._adoptionScore : S.dayConf;
  var scoreDrop    = refScore - curTypeScore;

  // Tick-level confirmation gate
  if(scoreDrop >= 25){
    S._dropConfirmCount = Math.min(S._dropConfirmCount + 1, 3);  // cap at 3
  } else {
    // Drop no longer present — reset counter but NOT the logged flags
    // Logged flags only reset when day type changes (in the adoption block above)
    // This prevents re-logging every time score briefly recovers above the threshold
    S._dropConfirmCount = 0;
  }

  // Only apply decay after 2 confirmed consecutive ticks above threshold
  var effectiveHold = DT_MIN_HOLD_MS;
  var decayConfirmed = S._dropConfirmCount >= 2;

  if(decayConfirmed && scoreDrop >= 40){
    effectiveHold = 0;
    if(!S._decayLogged40){
      S._decayLogged40 = true;
      addLog('fno','📉 DAY TYPE DECAY — '+S.dayType+' score collapsed '+scoreDrop+
             'pts (adopted:'+refScore+'→ now:'+curTypeScore+') for '+S._dropConfirmCount+
             ' ticks. Hold cleared — re-evaluating.');
      if(S.running) computeSmartDefaults('DECAY');
    }
  } else if(decayConfirmed && scoreDrop >= 25){
    effectiveHold = Math.round(DT_MIN_HOLD_MS / 2);
    if(!S._decayLogged25){
      S._decayLogged25 = true;
      addLog('fno','📉 DAY TYPE DECAY — '+S.dayType+' score dropped '+scoreDrop+
             'pts (adopted:'+refScore+'→ now:'+curTypeScore+') for '+S._dropConfirmCount+
             ' ticks. Hold halved to '+Math.round(effectiveHold/60000)+'min.');
      if(S.running) computeSmartDefaults('DECAY');
    }
  }

  // ── Hysteresis: only switch if 3 conditions met ──────────
  // 1. Minimum hold time elapsed since last mode was set (decay-adjusted)
  // 2. New mode confidence exceeds threshold
  // 3. New mode beats current mode confidence by margin (or current is UNKNOWN)
  var now        = Date.now();
  var holdElapsed= (now - S.dayTypeSince) >= effectiveHold;
  var confOk     = bestConf >= DT_CONF_THRESHOLD;
  var marginOk   = (best !== S.dayType) ? (bestConf >= S.dayConf + DT_SWITCH_MARGIN) : true;
  var isUnknown  = S.dayType === 'UNKNOWN';

  // When currently UNKNOWN, use a lower confidence threshold (30) so the engine
  // exits UNKNOWN as soon as any day type shows a meaningful signal.
  // The full 55% threshold only applies when switching between known day types.
  // This prevents getting stuck at UNKNOWN when live candles are still building.
  var adoptOk = isUnknown
    ? (best !== 'UNKNOWN' && bestConf >= 30)   // exit UNKNOWN with any score ≥ 30
    : (holdElapsed && confOk && marginOk);     // normal hysteresis for type switches

  if(adoptOk || (holdElapsed && confOk && marginOk)){
    if(best !== S.dayType){
      addLog('fno','📊 DAY TYPE → '+best+' ('+bestConf+'%) | was: '+S.dayType+
             ' | scores T:'+scores.trend+' C:'+scores.chop+
             ' V:'+scores.volatility+' F:'+scores.fakeBreakout+' G:'+scores.gap);
      S.dayTypePrev      = S.dayType;
      S.dayTypeConfPrev  = S.dayConf;
      S.dayTypeSince     = now;
      S._decayLogged25   = false;
      S._decayLogged40   = false;
      S._dropConfirmCount= 0;
      var adoptScoreMap = {
        TREND_DAY:          scores.trend,
        SIDEWAYS_DAY:       scores.chop,
        VOLATILE_EXPIRY_DAY:scores.volatility,
        FAKE_BREAKOUT_DAY:  scores.fakeBreakout,
        GAP_TREND_DAY:      scores.gap,
        UNKNOWN:            0
      };
      S._adoptionScore = adoptScoreMap[best] || bestConf;
    }
    S.dayType = best;
    S.dayConf = bestConf;
    // Reason always updated — prevents stale/undefined values persisting across ticks
    S.dayTypeReason = reason;
  } else if(!holdElapsed && best !== S.dayType){
    // Hold in progress — show current scores + remaining hold time
    S.dayTypeReason = reason + ' | [hold '+Math.round((DT_MIN_HOLD_MS-(now-S.dayTypeSince))/1000)+'s left]';
  } else {
    // Same type, no hold pressure — still update reason so scores stay current
    // This prevents stale values from a previous tick showing EMAspread:undefined%
    S.dayTypeReason = reason;
  }

  // Update ATR history for trend (use true OHLC range, not close-to-close)
  var allC  = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var liveC = allC.filter(function(c){ return !c.historical; });
  var cls   = liveC.map(function(c){ return c.c; });
  var atrNow = liveC.length >= 15 ? (trueAtr(liveC, 14) || atr(cls, 14)) : null;
  if(atrNow){
    S._atrHistory.push(atrNow);
    if(S._atrHistory.length > 30) S._atrHistory.shift();
  }

  // ── Gap-day CONT block — DIRECTIONAL ─────────────────────────────────────
  // Extreme opening candle (RSI ≥85 or ≤15, or range ≥3× seed ATR) means
  // CONT entries chasing the gap direction are noise against inflated IV.
  // The OPPOSITE direction is kept open — a PUT on a gap-up reversal is valid.
  // Block is set once after the first live candle closes, held all session.
  if(!S._gapDayChecked){
    var _closedLive = S.candles.filter(function(c){ return !c.historical; });
    if(_closedLive.length >= 1){
      S._gapDayChecked = true;
      var _fc = _closedLive[0];
      var _fcRange = _fc.h - _fc.l;
      var _seedCandles = S.candles.filter(function(c){ return c.historical; }).slice(-14);
      var _seedAtr = _seedCandles.length >= 3
        ? _seedCandles.reduce(function(s,c){ return s + (c.h-c.l); }, 0) / _seedCandles.length
        : 0;
      var _openRsi = rsi(S.candles.concat([_fc]).map(function(c){return c.c;}), 9) || 0;
      var _extremeRange = _seedAtr > 0 && _fcRange >= _seedAtr * 3;
      S._gapDayOpenRsi = Math.round(_openRsi);
      if(_openRsi >= 85 || (_extremeRange && _fc.c > _fc.o)){
        // Gap-UP: block CONT CALL only, allow CONT PUT (reversal)
        S._gapDayContBlockCall = true;
        addLog('warn', '⛔ GAP-UP day — CONT CALL blocked (chasing). CONT PUT open for reversal. RSI:'+Math.round(_openRsi)+' range:₹'+Math.round(_fcRange)+' seedATR:₹'+Math.round(_seedAtr));
      } else if(_openRsi <= 15 || (_extremeRange && _fc.c <= _fc.o)){
        // Gap-DOWN: block CONT PUT only, allow CONT CALL (reversal)
        S._gapDayContBlockPut = true;
        addLog('warn', '⛔ GAP-DOWN day — CONT PUT blocked (chasing). CONT CALL open for reversal. RSI:'+Math.round(_openRsi)+' range:₹'+Math.round(_fcRange)+' seedATR:₹'+Math.round(_seedAtr));
      }
    }
  }

  // Track VWAP side crosses
  var allCdls = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var liveCdls = allCdls.filter(function(c){ return !c.historical; });
  if(liveCdls.length >= 2){
    var vwNow = vwap(liveCdls.map(function(c){return c.c;}), liveCdls.map(function(c){return c.v;}));
    if(vwNow){
      var sideNow = S.ltp > vwNow;
      if(S._vwapSide !== null && sideNow !== S._vwapSide) S._vwapCrossCount++;
      S._vwapSide = sideNow;
    }
  }

  // Track open gap (once per session)
  if(!S._openGapCounted && S.open > 0 && S.prev > 0){
    S._openGapPct   = (S.open - S.prev) / S.prev * 100;
    S._openGapCounted = true;
  }

  // Track failed trades for FAKE_BREAKOUT escalation
  // (incremented by exitFnoPosition when result is a loss)

  return S.dayType;
}

// ── applyDynamicMode(dayType) ────────────────────────────────
// Sets dynamic override variables. Never loosens any hard guard.
function applyDynamicMode(dayType){
  ensureTestingLabState();
  var cfg = getFnoCfg();  // base settings from UI

  // Reset overrides first — start from UI values
  S._dynRiskPct        = null;
  S._dynMaxLots        = null;
  S._dynMinLots        = null;
  S._dynEntriesBlocked = false;
  S._dynStricter       = false;
  // Reset granular flags
  S._dynDisableP2  = false;
  S._dynBBSQOnly   = false;
  S._dynBlockNDH   = false;
  S._dynTrendBonus = false;
  S._dynTighterNP  = false;
  S._dynAllowContinuation = false;

  var changed  = [];

  switch(dayType){

    case 'TREND_DAY':
      // Best day to trade — use full configured risk, no cap.
      // TREND bonus: lower entry score by 1 for P1, earlier partial booking,
      // wider trailing activation. No risk reduction — trend days reward full size.
      S._dynTrendBonus = true;
      S._dynAllowContinuation = true;
      S._dynStricter   = false;
      changed.push('trendBonus ON: −1 score, earlier partial, wider trail', 'continuation ON');
      break;

    case 'SIDEWAYS_DAY':
      // Chop: reduce risk, disable P2 (false EMA crosses common), BB_SQ only (no normal BB),
      // tighter no-progress exit (theta costs more in chop), block near-high/low entries.
      S._dynRiskPct  = Math.min(cfg.riskPct, 0.5);
      S._dynMaxLots  = Math.min(cfg.lots, 2);
      S._dynMinLots  = 1;
      S._dynStricter = true;
      S._dynDisableP2 = true;   // P2 = early EMA cross = very prone to false signals in chop
      S._dynBBSQOnly  = true;   // only squeeze breakouts carry edge in sideways market
      S._dynBlockNDH  = true;   // near-high/low in sideways = mean-reversion trap
      S._dynTighterNP = true;   // tighten no-progress by 1 bar — theta more expensive in chop
      changed.push('risk→0.5%','maxLots→2','P2 DISABLED','BB_SQ ONLY','NDH BLOCKED','tighterNP ON');
      if(S.dayScores.chop >= 80){
        S._dynEntriesBlocked = true;
        changed.push('entries BLOCKED (chop ≥80)');
      }
      break;

    case 'VOLATILE_EXPIRY_DAY':
      // Volatile: tighter sizing, stricter filters. No structural changes to entry paths.
      S._dynRiskPct  = Math.min(cfg.riskPct, 0.75);
      S._dynMaxLots  = Math.min(cfg.lots, 2);
      S._dynMinLots  = 1;
      S._dynStricter = true;
      changed.push('risk→0.75%','maxLots→2','stricter filters ON');
      break;

    case 'GAP_TREND_DAY':
      // Gap day: treat like trend but reduce lots — gap can reverse fast.
      // Opening participation already gated by the adaptive opening block (vol+VWAP+spread).
      // Apply trend bonus for the post-gap follow-through window.
      S._dynRiskPct    = Math.min(cfg.riskPct, 1.0);
      S._dynMaxLots    = Math.min(cfg.lots, 3);
      S._dynStricter   = false;
      S._dynTrendBonus = true;   // same scaling/trail benefit as trend day
      S._dynAllowContinuation = true;
      changed.push('risk→1.0%','maxLots→3','trendBonus ON: earlier partial, wider trail','continuation ON');
      break;

    case 'FAKE_BREAKOUT_DAY':
      // Fake breakout: minimum risk, block near-day-high/low entries completely,
      // tighten no-progress exit (fake breakouts decay fast), max 1 lot, stop after 2 bad trades.
      // BB_NRM also blocked — only squeeze-release carries edge on fake breakout days.
      S._dynRiskPct  = Math.min(cfg.riskPct, 0.35);
      S._dynMaxLots  = 1;
      S._dynMinLots  = 1;
      S._dynStricter = true;
      S._dynBlockNDH  = true;   // near-high/low entries in fake-breakout day = highest risk
      S._dynBBSQOnly  = true;   // normal BB breakouts blocked — squeeze-release only
      S._dynTighterNP = true;   // fake moves reverse fast — exit sooner
      changed.push('risk→0.35%','maxLots→1','NDH BLOCKED','BB_SQ ONLY','tighterNP ON');
      if(S._failedTradesDay >= 2){
        S._dynEntriesBlocked = true;
        changed.push('entries BLOCKED ('+S._failedTradesDay+' failed trades)');
      }
      break;

    default: // UNKNOWN
      // Conservative defaults — don't change anything
      break;
  }

  // Update UI
  updateDayTypeUI(dayType, S.dayConf, changed);

  // Clear TREND_CONT decay block when day type re-establishes with sufficient confidence.
  // The block is set when a day type score collapses (DECAY trigger in computeSmartDefaults).
  // It lifts when the engine re-classifies the day type with conf >= 65% — meaning the regime
  // is now readable again and TREND_CONT entries can be trusted.
  if(S._smartDisableTrendCont && (S.dayConf || 0) >= 65){
    S._smartDisableTrendCont = false;
    addLog('fno','✅ TREND_CONT decay block lifted — day type re-established ('+dayType+' '+S.dayConf+'%)');
  }

  // Silent mid-session parameter tightening.
  // Only fires if engine is running (not at initial engine start — that uses 'START' trigger).
  // Never touches open positions (handled inside computeSmartDefaults).
  if(S.running){
    if(S._testingLab && S._testingLab.active){
      var dynKey = [
        String(dayType || ''),
        getDynamicConfBucket(S.dayConf || 0),
        String(getActiveTestingLabBehavior ? (getActiveTestingLabBehavior() || 'NATURAL') : 'NATURAL'),
        S._testingLab.phase || 'idle'
      ].join('|');
      if(S._testingLab.lastAppliedMode !== dynKey){
        S._testingLab.lastAppliedMode = dynKey;
        computeSmartDefaults('DAYTYPE_CHANGE');
      }
    } else {
      computeSmartDefaults('DAYTYPE_CHANGE');
    }
  }
}


// ── getEffectiveRiskSettings() ───────────────────────────────
// Called at entry time. Returns the effective cfg values after
// dynamic overrides. NEVER returns worse safety than UI hard limits.
function getEffectiveRiskSettings(){
  var cfg = getFnoCfg();
  // ── Day-type aware optAtrMult ─────────────────────────────────
  // On volatile/expiry days premium ATR is already inflated — use a tighter
  // multiplier so lot sizes don't shrink too aggressively.
  // On confirmed trend days premium moves are sustained — use the UI value as-is.
  // On chop/fake-breakout days widen the multiplier (more conservative sizing).
  var baseAtrMult = cfg.optAtrMult;
  var adjAtrMult  = baseAtrMult;
  switch(S.dayType){
    case 'VOLATILE_EXPIRY_DAY': adjAtrMult = Math.min(baseAtrMult, 1.3); break;
    case 'TREND_DAY':           adjAtrMult = baseAtrMult;                 break;
    case 'SIDEWAYS_DAY':        adjAtrMult = Math.max(baseAtrMult, 1.7); break;
    case 'FAKE_BREAKOUT_DAY':   adjAtrMult = Math.max(baseAtrMult, 1.8); break;
    case 'GAP_TREND_DAY':       adjAtrMult = baseAtrMult;                 break;
    default: break; // UNKNOWN — use UI value unchanged
  }
  return {
    cap:     cfg.cap,
    loss:    cfg.loss,
    premSL:  cfg.premSL,
    // Dynamic overrides (never worsen safety)
    riskPct: S._dynRiskPct  !== null ? Math.min(cfg.riskPct, S._dynRiskPct) : cfg.riskPct,
    lots:    S._dynMaxLots  !== null ? Math.min(cfg.lots,    S._dynMaxLots)  : cfg.lots,
    minLots: S._dynMinLots  !== null ? Math.max(cfg.minLots, S._dynMinLots)  : cfg.minLots,
    partial: cfg.partial,
    forceMinLot: cfg.forceMinLot,
    // Guard 5 pass-through
    maxSpreadPct:           cfg.maxSpreadPct,
    maxSpreadPts:           cfg.maxSpreadPts,
    maxSlipPct:             cfg.maxSlipPct,
    maxEntryPremiumJumpPct: cfg.maxEntryPremiumJumpPct,
    // Premium ATR mult (day-type adjusted)
    optAtrMult: adjAtrMult,
    // Entry quality score threshold (day-type AND phase-based adjusted)
    // Day-type logic: Trend day: lower threshold — don't over-filter momentum
    // Chop / fake breakout / unknown: higher threshold — only best setups
    // Volatile expiry: mid threshold — market is active but noisy
    // PLUS phase-based minimum quality gates (raised for Tier 1 economic filtering)
    minEntryScore: (function(){
      var base = cfg.minEntryScore;
      var score;
      switch(S.dayType){
        case 'TREND_DAY':         score = Math.min(base, 4); break;
        case 'GAP_TREND_DAY':     score = Math.min(base, 4); break;
        case 'VOLATILE_EXPIRY_DAY': score = Math.max(base, 5); break;
        case 'SIDEWAYS_DAY':      score = Math.max(base, 6); break;
        case 'FAKE_BREAKOUT_DAY': score = Math.max(base, 7); break;
        default:                  score = Math.max(base, 5); break;
      }
      // Trend bonus: additional −1 for P1 entries on trend/gap-trend days
      if(S._dynTrendBonus) score = Math.max(score - 1, 2);  // floor at 2, never below
      
      // ═══════════════════════════════════════════════════════════════
      // TIER 1 ECONOMIC FILTER: Apply phase-based minimum quality gates
      // These are HARD MINIMUMS that override day-type adjustments
      // Phase-based gates prevent weak early entries that fail broker cost test
      // ═══════════════════════════════════════════════════════════════
      var phaseMinScore;
      var phase = (typeof S.warmupPhase === 'number') ? S.warmupPhase : 0;
      
      if(phase <= 0){
        phaseMinScore = cfg.minQualityScorePhase0;
      } else if(phase === 1){
        phaseMinScore = cfg.minQualityScorePhase1;
      } else {
        phaseMinScore = cfg.minQualityScorePhase2;
      }
      
      // Take the HIGHER of day-type score and phase minimum
      // This ensures both filters are satisfied
      score = Math.max(score, phaseMinScore);
      // ═══════════════════════════════════════════════════════════════
      
      return score;
    })(),
    // Trend bonus pass-through for partial/trail adjustments in checkSLTG
    trendBonus:    S._dynTrendBonus,
    // Granular behaviour flags
    disableP2:     S._dynDisableP2,
    bbSQOnly:      S._dynBBSQOnly,
    blockNDH:      S._dynBlockNDH,
    tighterNP:     S._dynTighterNP,
    // Flags
    entriesBlocked: S._dynEntriesBlocked,
    stricter:       S._dynStricter,
  };
}

// ── trackBreakoutOutcome() ────────────────────────────────────
// Called from fnoTick after a signal fires.
// Checks if the prior breakout attempt followed through.
function trackBreakoutOutcome(sig, liveCandles){
  if(!sig || sig === 'HOLD') return;
  var n = liveCandles.length;
  if(n < 3) return;

  // Look at the previous breakout attempt: if price reversed within 2 candles = failed
  if(S._lastBreakoutDir && S._lastBreakoutCandle > 0){
    var candlesSince = n - S._lastBreakoutCandle;
    if(candlesSince >= 2 && candlesSince <= 4){
      var refPrice = S._lastBreakoutIdx;
      var curClose = liveCandles[n-1].c;
      var failed   = (S._lastBreakoutDir === 'up'  && curClose < refPrice - 15) ||
                     (S._lastBreakoutDir === 'dn'  && curClose > refPrice + 15);
      var success  = (S._lastBreakoutDir === 'up'  && curClose > refPrice + 30) ||
                     (S._lastBreakoutDir === 'dn'  && curClose < refPrice - 30);
      if(failed)  S._failedBreakouts++;
      if(success) S._successBreakouts++;
    }
  }
  // Record this new breakout attempt
  S._lastBreakoutCandle = n;
  S._lastBreakoutDir    = (sig === 'CALL') ? 'up' : 'dn';
  S._lastBreakoutIdx    = S.ltp;
}

// ══════════════════════════════════════════════════════════════════════
// INDEX OPPORTUNITY LOCK HELPERS
// ══════════════════════════════════════════════════════════════════════

function clearIdxOpportunityLock(reason){
  // Auto-index rotator disabled — no-op.
  return;
  if(!S.idxOpportunityLock) return;
  var wasActive = S.idxOpportunityLock.active;
  var prevSymbol = S.idxOpportunityLock.symbol;

  S.idxOpportunityLock.active = false;
  S.idxOpportunityLock.symbol = null;
  S.idxOpportunityLock.reason = '';
  S.idxOpportunityLock.startCandle = 0;
  S.idxOpportunityLock.expireCandle = 0;
  S.idxOpportunityLock.lockBias = null;

  if(wasActive){
    addLog('info', '🔓 Opportunity lock cleared' + (prevSymbol ? ' ['+prevSymbol+']' : '') + (reason ? ' — ' + reason : ''));
  }
}

function getIdxLockCandleCount(){
  return (S.candles && S.candles.length) ? S.candles.length : 0;
}

function isIdxOpportunityLockActive(){
  // Auto-index rotator disabled — always false.
  return false;
  if(!S.idxOpportunityLock || !S.idxOpportunityLock.active) return false;
  if(!S._autoIdxEnabled) return false;  // Check if auto-index is enabled
  if(S.fnoPos) return false;

  var nowCandle = getIdxLockCandleCount();
  if(nowCandle >= S.idxOpportunityLock.expireCandle){
    clearIdxOpportunityLock('timeout');
    return false;
  }
  return true;
}

function isOpportunityBuildingForIndex(idxCtx){
  // Auto-index rotator disabled — always false.
  return false;
  if(!idxCtx) return false;

  var trendDay = (idxCtx.dayType === 'TREND_DAY' || idxCtx.dayType === 'GAP_TREND_DAY');
  var goodConf = (idxCtx.dayConf || 0) >= 70;

  var bullishBuild =
    idxCtx.aboveVwap &&
    idxCtx.emaBull &&
    idxCtx.rsi >= 58 &&
    idxCtx.rsi <= 78;

  var bearishBuild =
    idxCtx.belowVwap &&
    idxCtx.emaBear &&
    idxCtx.rsi >= 22 &&
    idxCtx.rsi <= 42;

  var structureBuilding = bullishBuild || bearishBuild;

  // Store bias for invalidation check
  if(structureBuilding && S.idxOpportunityLock){
    S.idxOpportunityLock.lockBias = bullishBuild ? 'CALL' : 'PUT';
  }

  return trendDay && goodConf && structureBuilding;
}

function setIdxOpportunityLock(symbol, reason, candlesToHold){
  // Auto-index rotator disabled — no-op.
  return;
  var nowCandle = getIdxLockCandleCount();
  var hold = Math.max(3, Math.min(8, candlesToHold || 6));

  // Check if lock is already active for this symbol
  // If so, DON'T reset the expireCandle - just update reason
  if(S.idxOpportunityLock.active && S.idxOpportunityLock.symbol === symbol){
    // Lock already active - don't reset timer, just update reason
    S.idxOpportunityLock.reason = reason || '';
    return; // Don't log again or reset timer
  }

  // New lock - set it up
  S.idxOpportunityLock.active = true;
  S.idxOpportunityLock.symbol = symbol;
  S.idxOpportunityLock.reason = reason || '';
  S.idxOpportunityLock.startCandle = nowCandle;
  S.idxOpportunityLock.expireCandle = nowCandle + hold;

  addLog('info',
    '🔒 Opportunity lock: ' + symbol +
    ' for ' + hold + ' candles' +
    (reason ? ' — ' + reason : '')
  );
}

function shouldInvalidateIdxOpportunityLock(idxCtx){
  // Auto-index rotator disabled — always invalidate (safe default).
  return true;
  if(!idxCtx) return true;

  var stillBullish = idxCtx.aboveVwap && idxCtx.emaBull && idxCtx.rsi >= 52;
  var stillBearish = idxCtx.belowVwap && idxCtx.emaBear && idxCtx.rsi <= 48;

  return !(stillBullish || stillBearish);
}

// ══════════════════════════════════════════════════════════════════════
// END INDEX OPPORTUNITY LOCK HELPERS
// ══════════════════════════════════════════════════════════════════════

// ── updateDayTypeUI() ────────────────────────────────────────
// Updates the day-type indicator rows in the UI.
function updateDayTypeUI(dayType, conf, changed){
  var dtBadge  = document.getElementById('dt-badge');
  var dtConf   = document.getElementById('dt-conf');
  var dtReason = document.getElementById('dt-reason');
  var dtRisk   = document.getElementById('dt-risk');
  var dtRiskB  = document.getElementById('dt-risk-badge');
  var dtLots   = document.getElementById('dt-lots');
  var dtLotsB  = document.getElementById('dt-lots-badge');
  var dtEntry  = document.getElementById('dt-entry-status');
  // Mirror elements in the detailed indicators panel
  var dtBadge2  = document.getElementById('dt2-badge');
  var dtConf2   = document.getElementById('dt2-conf');
  var dtReason2 = document.getElementById('dt2-reason');
  var dtEntry2  = document.getElementById('dt2-entry-status');
  if(!dtBadge) return;

  var clsMap = {
    TREND_DAY:          'ibuy',
    SIDEWAYS_DAY:       'ihold',
    VOLATILE_EXPIRY_DAY:'isell',
    GAP_TREND_DAY:      'ibuy',
    FAKE_BREAKOUT_DAY:  'isell',
    UNKNOWN:            'ihold'
  };
  var labelMap = {
    TREND_DAY:          'TREND',
    SIDEWAYS_DAY:       'SIDEWAYS',
    VOLATILE_EXPIRY_DAY:'VOLATILE',
    GAP_TREND_DAY:      'GAP TREND',
    FAKE_BREAKOUT_DAY:  'FAKE BO',
    UNKNOWN:            'UNKNOWN'
  };

  var lbl = labelMap[dayType] || dayType;
  var cls = 'ib '+(clsMap[dayType]||'ihold');
  dtBadge.textContent  = lbl;   dtBadge.className  = cls;

  // Candle progress — show engine-synced warmup state for demo mode
  var rawLiveCount = Number.isFinite(S.liveCandleCount) ? S.liveCandleCount : 0;
  if(rawLiveCount <= 0){
    var allCdls   = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var liveCdls  = allCdls.filter(function(c){return !c.historical || c.pseudoLive;});
    rawLiveCount = liveCdls.length;
  }
  var liveCount = rawLiveCount;
  var totalCandles = (S.candles ? S.candles.length : 0) + (S.candleCur ? 1 : 0);
  var isDemo    = S.isDemo && (!S.token || S.token === 'DEMO');
  var closedAllCandles = (S.candles || []).slice();
  var closedPrices = closedAllCandles.map(function(c){ return c.c; });
  var e20Ready = closedPrices.length >= 20 ? ema(closedPrices, 20) : null;
  var e20PrevReady = closedPrices.length >= 21 ? ema(closedPrices.slice(0,-1), 20) : null;
  var bbReady = bollingerBands(closedPrices, 20, 2);
  var indicatorStackReady = !!(e20Ready !== null && e20PrevReady !== null && bbReady !== null);
  var engineWarmupReady = (totalCandles >= FNO_MIN_TRADE_CANDLES) && indicatorStackReady;
  var confText;
  if(isDemo && !engineWarmupReady){
    confText = conf+'% · WARMING '+Math.max(0,totalCandles)+'/'+FNO_MIN_TRADE_CANDLES+' total ('+liveCount+' live)';
  } else if(isDemo){
    confText = conf+'% · READY';
  } else {
    confText = conf+'% confidence';
  }
  dtConf.textContent = confText;
  var reasonDisplay = S.dayTypeReason ||
    (dayType === 'UNKNOWN' ? 'Waiting for live candles...' : 'Analysing...');
  dtReason.textContent = reasonDisplay;
  if(dtBadge2)  { dtBadge2.textContent = lbl; dtBadge2.className = cls; }
  if(dtConf2)   dtConf2.textContent  = conf+'%';
  if(dtReason2) dtReason2.textContent = reasonDisplay;

  var eff = getEffectiveRiskSettings();
  var cfg = getFnoCfg();
  if(dtRisk)  dtRisk.textContent   = eff.riskPct+'%';
  if(dtRiskB){ dtRiskB.textContent = (eff.riskPct < cfg.riskPct) ? 'REDUCED' : 'BASE';
               dtRiskB.className   = 'ib '+(eff.riskPct < cfg.riskPct ? 'isell' : 'ibuy'); }
  if(dtLots)  dtLots.textContent   = eff.lots+'L max / '+eff.minLots+'L min';
  if(dtLotsB){ dtLotsB.textContent = (eff.lots < cfg.lots) ? 'REDUCED' : 'BASE';
               dtLotsB.className   = 'ib '+(eff.lots < cfg.lots ? 'isell' : 'ibuy'); }
  var entryTxt = S._dynEntriesBlocked ? '🚫 BLOCKED — '+dayType : '✅ ALLOWED';
  var entryCol = S._dynEntriesBlocked ? 'var(--sell)' : 'var(--buy)';
  if(dtEntry)  { dtEntry.textContent  = entryTxt; dtEntry.style.color  = entryCol; }
  if(dtEntry2) { dtEntry2.textContent = entryTxt; dtEntry2.style.color = entryCol; }

  // Only log DAY MODE when something actually changed — not every tick
  if(changed && changed.length > 0){
    var modeSignature = dayType+'|'+changed.join('|');
    if(modeSignature !== S._lastDayModeLog){
      S._lastDayModeLog = modeSignature;
      addLog('fno','⚙ DAY MODE ['+labelMap[dayType]+']: '+changed.join(' | '));
    }
  }

  // Auto-select index: DISABLED — index is always manual.
  // autoSelectIndex();
}

async function fnoTick(){
  var HIGH_WR_MODE = isHighWinRateMode();
  var STABILITY_MODE = isStabilityMode();
  var cfg = getFnoCfg();
  var _tickPrices = S.candles.concat(S.candleCur ? [S.candleCur] : []).map(function(c){ return c.c; });
  var _tickR9 = _tickPrices.length >= 10 ? rsi(_tickPrices, 9) : null;
  var _tickE9 = ema(_tickPrices, 9);
  var _tickE20 = ema(_tickPrices, 20);
  var emaBull = !!(_tickE9 && _tickE20 && _tickE9 > _tickE20);
  var emaBear = !!(_tickE9 && _tickE20 && _tickE9 < _tickE20);
  var x = null;

  // Bug B: retry a previously failed exit order before doing anything else.
  // A network error on an SL/exit order sets _exitRetryReason so we don't
  // silently abandon an open position without protection.
  if(S._exitRetryReason && S.fnoPos){
    addLog('warn','↩ Retrying failed exit: '+S._exitRetryReason);
    var _retryReason = S._exitRetryReason;
    var _retryQty    = S._exitRetryQty || null;
    S._exitRetryReason = null;
    S._exitRetryQty    = null;
    await exitFnoPosition(_retryReason, _retryQty);
    return;
  }
  S._exitRetryReason = null; // clear stale flag if position already closed

  // ── Infra lock catchup — re-attempt entry when feed becomes ready ──────────
  // Triggered when a confirmed signal was blocked only because the option price
  // feed (CE/PE LTP) wasn't ready yet. Stores full signal state at lock time and
  // re-validates on every tick until infra is ready, trade executes, signal
  // contradicts, or the lock expires (10 min).
  if(S._infraLock && !S.fnoPos && !S.entryPending){
    var _lock = S._infraLock;
    var _lockAge = Date.now() - _lock.lockedAt;
    var _lockInfra = getFnoEntryInfraStatus(_lock.side);

    // Check expiry first
    if(_lockAge > _lock.maxAgeMs){
      addLog('fno', '🔓 Infra lock EXPIRED — '+_lock.side+' | waited '+Math.round(_lockAge/60000)+'min — signal abandoned');
      S._infraLock = null;
      S._infraPendingSide = null;
    }
    // Check if EMA direction has completely reversed — signal is structurally invalid
    else if(_lock.side === 'CALL' && emaBear && !emaBull){
      addLog('fno', '🔓 Infra lock CANCELLED — CALL signal invalidated (EMA turned bear)');
      S._infraLock = null;
      S._infraPendingSide = null;
    }
    else if(_lock.side === 'PUT' && emaBull && !emaBear){
      addLog('fno', '🔓 Infra lock CANCELLED — PUT signal invalidated (EMA turned bull)');
      S._infraLock = null;
      S._infraPendingSide = null;
    }
    // Check if RSI has moved completely against the signal
    else if(_lock.side === 'CALL' && _tickR9 !== null && _tickR9 < 40){
      addLog('fno', '🔓 Infra lock CANCELLED — CALL signal invalidated (RSI:'+_tickR9.toFixed(1)+' fell below 40)');
      S._infraLock = null;
      S._infraPendingSide = null;
    }
    else if(_lock.side === 'PUT' && _tickR9 !== null && _tickR9 > 60){
      addLog('fno', '🔓 Infra lock CANCELLED — PUT signal invalidated (RSI:'+_tickR9.toFixed(1)+' rose above 60)');
      S._infraLock = null;
      S._infraPendingSide = null;
    }
    // Infra is now ready — attempt execution
    else if(_lockInfra.ready){
      S._infraLock = null;
      S._infraPendingSide = null;
      var _lockR9 = _tickR9;  // use current RSI (most recent)
      var _validLock = _lock.side === 'CALL'
        ? (_lockR9 !== null && _lockR9 >= 50 && _lockR9 < 75)
        : (_lockR9 !== null && _lockR9 <= 50 && _lockR9 > 25);
      if(_validLock){
        var _lockSide = _lock.side;
        var _lockPremium = getEntryPremiumForSide(_lockSide);
        var _lockCfg = getFnoCfg();
        var _lockSetup = String(_lock.src || '').toUpperCase();
        var _lockGate = evaluateExecutionSetupGate(_lockSide, { h:(S.candleCur&&S.candleCur.h), l:(S.candleCur&&S.candleCur.l) }, _lockSetup, _lock.score || 0);
        var _lockEntry = _lockGate.pass ? evaluateEntryViability(_lockSide, {
          r9: _lockR9,
          e9: S.ema9,
          e20: S.ema20,
          vw: (typeof getIntradayVwap === 'function' ? getIntradayVwap() : 0),
          curCdl: S.candleCur,
          prevCdl: S.candlePrev,
          allCandles: S.candles
        }, _lockSetup, _lock.score || 0, _lockPremium, _lockCfg) : { pass:false, reason:_lockGate.reason, category:_lockGate.category };
        if(!_lockGate.pass || !_lockEntry.pass){
          var _lockBlockCategory = _lockGate.pass ? (_lockEntry.category || 'ECONOMIC') : _lockGate.category;
          var _lockBlockReason = _lockGate.pass ? _lockEntry.reason : _lockGate.reason;
          logSetupCandidate({side:_lockSide, source:_lockSetup||'', status:'BLOCKED', category:_lockBlockCategory, blockStage:'execution', reason:'⚠️ Entry viability BLOCKED ' + _lockSide + ' — ' + _lockBlockReason, score:_lock.score||0, r9:_lockR9, dayType:S.dayType||'--'});
          addLog('fno', '🔓⚠ Infra lock resolved but '+_lockSide+' no longer executable — '+_lockBlockReason);
          return;
        }
        addLog('fno', '🔓✅ Infra lock resolved — executing deferred '+_lock.side+' | RSI:'+(_lockR9?_lockR9.toFixed(1):'--')+' | feed ready after '+Math.round(_lockAge/1000)+'s');
        logTakenCandidate(_lockSide, _lockSetup||'', _lock.score||0, _lockR9, '◈ '+_lockSide+' BUY confirmed — infra lock catchup');
        if(_lock.side === 'CALL'){ soundSignalCall(); await execFnoOrd('CALL', _lockR9); }
        else                     { soundSignalPut();  await execFnoOrd('PUT',  _lockR9); }
        return;
      } else {
        addLog('fno', '🔓⚠ Infra lock resolved but RSI '+(_lockR9?_lockR9.toFixed(1):'--')+' no longer valid for '+_lock.side+' — signal expired');
      }
    }
    // Infra still not ready — log once per candle and keep waiting
    else {
      logSignalOncePerCandle('warn', 'INFRA_LOCK_WAIT_'+_lock.side,
        '🔒 Infra lock holding '+_lock.side+' | waiting '+Math.round(_lockAge/1000)+'s | '+_lockInfra.reason);
    }
  }
  // Clear stale pending side if a position was opened by other means
  if(S.fnoPos){ S._infraLock = null; S._infraPendingSide = null; }

  // Note: detectDayType() and applyDynamicMode() now run every price tick
  // inside updatePrice() so they update regardless of engine state.
  // fnoTick only handles entry/exit logic which requires the engine running.

  // Daily loss guard
  if(-S.realPnl >= cfg.loss){
    addLog('warn','⛔ F&O daily loss limit ₹'+cfg.loss+' hit — engine stopped');
    stopEng(); toast('err','Loss limit ₹'+cfg.loss+' reached'); return;
  }

  // Consecutive loss guard — pause entries after 2 straight SL hits
  // Allows exits and monitoring to continue but blocks new entries
  // Side lock check — show status and log when both sides or active side is locked
  if(!S.fnoPos){
    var slNow = Date.now();
    if(S._sideLockCall > 0 && slNow < S._sideLockCall){
      var slCallLeft = S._sideLockCall - slNow;
      var slCallLbl = formatLockTimeLeft(slCallLeft);
      updateFnoStatusBadge('CALL LOCKED '+slCallLbl+' — repeated reversal','isell');
      t('ctxt','🔒 CALL re-entries locked for '+slCallLbl+' more ('+(getTrueDemoTestProfile().enabled ? 'true demo fast-cycle' : 'SL_REVERSAL escalation')+')');
    }
    if(S._sideLockPut > 0 && slNow < S._sideLockPut){
      var slPutLeft = S._sideLockPut - slNow;
      var slPutLbl = formatLockTimeLeft(slPutLeft);
      updateFnoStatusBadge('PUT LOCKED '+slPutLbl+' — repeated reversal','isell');
      t('ctxt','🔒 PUT re-entries locked for '+slPutLbl+' more ('+(getTrueDemoTestProfile().enabled ? 'true demo fast-cycle' : 'SL_REVERSAL escalation')+')');
    }
  }

  if(!S.fnoPos && S.consecLosses >= 2){
    var _demoLossProfile = getTrueDemoTestProfile();
    var _nowLossPause = Date.now();
    updateFnoStatusBadge('PAUSED — '+S.consecLosses+' CONSEC LOSSES','isell');

    if(!S._consecLossPauseActive){
      var _pauseFloor = Math.max(0, _demoLossProfile.consecLossPauseMs || 0);
      S.cooldownUntil = Math.max(S.cooldownUntil || 0, _nowLossPause + _pauseFloor);
      S._consecLossPauseActive = true;
      addLog('fno','⏸ Consecutive loss pause armed — '+S.consecLosses+' SL hits in a row. Waiting '+_demoLossProfile.consecLossPauseLabel+'.');
    }

    if(_nowLossPause < (S.cooldownUntil || 0)){
      var _lossSecsLeft = Math.max(0, Math.ceil((S.cooldownUntil - _nowLossPause) / 1000));
      t('ctxt','⛔ '+S.consecLosses+' consecutive SL hits — pause active ('+_lossSecsLeft+'s left)');
      return;
    }

    addLog('fno','▶ Consecutive loss pause lifted — resuming scan' + (_demoLossProfile.enabled ? ' (true demo fast-cycle)' : ''));
    S.cooldownUntil = 0;
    S._cdSnap = null;
    S._consecLossPauseActive = false;
    S.consecLosses = _demoLossProfile.enabled ? 0 : 1;
    updateFnoStatusBadge('RUNNING','ibuy');
    t('ctxt','▶ Consecutive loss pause lifted — scanning for fresh setups');
  }

  // Time blocks — only in live mode (IST), never in demo
  if(!S.isDemo){
    var istM = getISTMins();

    // ── Opening window (9:15–9:45 AM, minutes 555–585) ────────────
    // Default: hard block. Exception: allow if market conditions meet ALL of:
    //   1. Day type is TREND_DAY or GAP_TREND_DAY (day-type engine has classified it)
    //   2. First two live candles close in the same direction (both up or both down)
    //   3. Price is on correct VWAP side for the forming signal direction
    //   4. Volume on the first candle is ≥ 1.5× the seed average (conviction, not noise)
    //   5. Spread filter passes (CE or PE spread within maxSpreadPct) — live fill quality
    //
    // Rationale: the strongest trend-day moves often start in the first 30 minutes.
    // A static block removes that edge completely. But most opening chop is still
    // dangerous — the exception gate is intentionally strict so only clean early
    // trend signals bypass the block. When blockOpen toggle is OFF, everything passes
    // regardless (user has explicitly disabled the block).
    if(S.strats.blockOpen && istM>=555 && istM<585){
      var openAllowed = false;
      var openBlockReason = 'whipsaw protection (default)';

      var isStrongTrend = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');

      if(isStrongTrend){
        // Need at least 2 live closed candles to evaluate direction
        var liveCdlsOpen = S.candles.filter(function(c){ return !c.historical; });

        if(liveCdlsOpen.length >= 2){
          var c1 = liveCdlsOpen[0];  // first candle after 9:15
          var c2 = liveCdlsOpen[1];  // second candle after 9:20

          // Both candles close in the same direction
          var bothUp   = c1.c > c1.o && c2.c > c2.o;  // both bullish bodies
          var bothDown = c1.c < c1.o && c2.c < c2.o;  // both bearish bodies
          var sameDir  = bothUp || bothDown;

          // VWAP aligned — compute live VWAP from the first two candles
          var openVwapArr = liveCdlsOpen.slice(0, 2);
          var openVwap    = vwap(
            openVwapArr.map(function(c){ return c.c; }),
            openVwapArr.map(function(c){ return c.v; })
          );
          var vwapAligned = openVwap && (
            (bothUp   && S.ltp > openVwap) ||
            (bothDown && S.ltp < openVwap)
          );

          // Volume on first candle vs average seed volume
          // Use average of yesterday's last 6 candles as reference if available
          var seedCandles = S.candles.filter(function(c){ return c.historical; });
          var seedVols    = seedCandles.slice(-6).map(function(c){ return c.v; });
          var avgSeedVol  = seedVols.length > 0
            ? seedVols.reduce(function(a,b){ return a+b; }, 0) / seedVols.length
            : 0;
          var openVolSpike = avgSeedVol > 0 && c1.v >= avgSeedVol * 1.5;

          // Spread filter — check CE spread for CALL direction, PE for PUT
          var openCfg = getFnoCfg();
          var openSpreadOk = true;
          if(bothUp){
            var ceB = S.fnoCeBid, ceA = S.fnoCeAsk;
            if(ceB > 0 && ceA > 0){
              var ceMid = (ceB + ceA) / 2;
              var ceSprd = (ceA - ceB) / ceMid * 100;
              openSpreadOk = ceSprd <= openCfg.maxSpreadPct;
            }
          } else if(bothDown){
            var peB = S.fnoPeBid, peA = S.fnoPeAsk;
            if(peB > 0 && peA > 0){
              var peMid = (peB + peA) / 2;
              var peSprd = (peA - peB) / peMid * 100;
              openSpreadOk = peSprd <= openCfg.maxSpreadPct;
            }
          }

          if(sameDir && vwapAligned && openVolSpike && openSpreadOk){
            openAllowed = true;
          } else {
            openBlockReason = isStrongTrend
              ? 'TREND DAY but: '+(sameDir?'✓dir':'✗2-candle direction')+
                ' '+(vwapAligned?'✓vwap':'✗VWAP side')+
                ' '+(openVolSpike?'✓vol':'✗vol spike (c1:'+Math.round(c1.v)+' avg:'+Math.round(avgSeedVol)+')')+
                ' '+(openSpreadOk?'✓spread':'✗spread too wide')
              : 'not a trend day ('+S.dayType+')';
          }
        } else {
          openBlockReason = 'TREND DAY but only '+liveCdlsOpen.length+'/2 live candles — waiting';
        }
      } else {
        openBlockReason = 'day type '+S.dayType+' (not TREND/GAP_TREND)';
      }

      if(!openAllowed){
        var minsLeft = 585 - istM;
        addLog('info','🕐 OPEN BLOCK ['+(585-istM)+'m] — '+openBlockReason);
        updateFnoStatusBadge('OPEN BLOCK — '+(isStrongTrend?openBlockReason.slice(0,30):'non-trend day')+' ('+(minsLeft)+'m)','isell');
        return;
      } else {
        // Only log the bypass once per minute to avoid flooding
        if(!S._openBypassLoggedMin || S._openBypassLoggedMin !== istM){
          S._openBypassLoggedMin = istM;
          addLog('fno','⚡ OPEN BLOCK BYPASSED — '+S.dayType+' | 2-candle dir+VWAP+vol+spread confirmed | '+(585-istM)+'m left');
        }
      }
    }

    if(S.strats.blockLunch && istM>=750 && istM<810){
      // Lunch window: block new entries only.
      // Do NOT return here — checkSLTG(), fast-failure exits, and trailing SL
      // must continue running for any open position. Returning early would leave
      // a held position without SL/trail evaluation for the entire lunch hour.
      updateFnoStatusBadge('LUNCH — no new entries ('+(810-istM)+'m left)','ihold');
      if(!S.fnoPos) return;   // no position open → nothing to manage, skip tick
      // Position is open → fall through to checkSLTG and fast-failure logic below
    }
  }

  // ── Smart Cooldown: 3 min elapsed AND market condition changed ──
  if(!HIGH_WR_MODE && !S.fnoPos && S.cooldownUntil > 0){
    var now = Date.now();
    var minElapsed = now >= S.cooldownUntil;  // 3 min passed?

    // SPREAD_REJECT cooldown — tick-counter based, not purely time-based.
    //
    // Problem with fixed timer: a 60s timer lifts regardless of whether the spread
    // has actually normalised. A wide spread could persist for several minutes on
    // thin instruments or near economic events. Equally, it could normalise in 5 ticks.
    //
    // Solution: require N consecutive ticks where the spread is within maxSpreadPct.
    // This ensures re-entry only happens when market conditions are actually good,
    // not when an arbitrary timer expires.
    //
    // The timer (cooldownUntil) acts as a floor — minimum wait even if spread
    // normalises instantly. The tick counter is the ceiling condition.
    //
    // N = 5 ticks (≈ 15 seconds at 3s tick rate) — enough to confirm the spread
    // has genuinely stabilised and is not just a single good tick between wides.
    //
    var SPREAD_OK_TICKS_REQUIRED = 5;
    if(S.lastExitQuality === 'SPREAD_REJECT'){
      var srBid = S.lastExitType === 'CALL' ? S.fnoCeBid : S.fnoPeBid;
      var srAsk = S.lastExitType === 'CALL' ? S.fnoCeAsk : S.fnoPeAsk;
      var srCfg = getFnoCfg();
      var srSpreadOk = false;
      if(srBid > 0 && srAsk > 0){
        var srMid  = (srBid + srAsk) / 2;
        var srSprd = (srAsk - srBid) / srMid * 100;
        srSpreadOk = srSprd <= srCfg.maxSpreadPct;
      }

      // Increment or reset the consecutive-ticks counter
      if(srSpreadOk){
        S._spreadOkTicks++;
      } else {
        if(S._spreadOkTicks > 0){
          addLog('info','⏳ SPREAD WATCH — spread widened again after '+S._spreadOkTicks+
                 ' good ticks | resetting counter');
        }
        S._spreadOkTicks = 0;
      }

      var timerElapsed  = now >= S.cooldownUntil;
      var ticksOk       = S._spreadOkTicks >= SPREAD_OK_TICKS_REQUIRED;
      var secsLeftSR    = Math.max(0, Math.ceil((S.cooldownUntil - now) / 1000));

      if(timerElapsed && ticksOk){
        addLog('fno','✓ SPREAD_REJECT lifted — '+S._spreadOkTicks+' consecutive ticks within spread limit'+
               ' | spread: ₹'+(srAsk-srBid>0?(srAsk-srBid).toFixed(2):'--')+
               ' ('+(srAsk>0&&srBid>0?((srAsk-srBid)/((srBid+srAsk)/2)*100).toFixed(2):'--')+'%)');
        S.cooldownUntil   = 0;
        S.lastExitQuality = '';
        S._spreadOkTicks  = 0;
      } else {
        var statusMsg = !timerElapsed
          ? 'SPREAD COOLDOWN '+secsLeftSR+'s | spread ticks: '+S._spreadOkTicks+'/'+SPREAD_OK_TICKS_REQUIRED
          : 'SPREAD WATCH — ticks: '+S._spreadOkTicks+'/'+SPREAD_OK_TICKS_REQUIRED+
            (srSpreadOk?' ✓':' ✗ still wide');
        updateFnoStatusBadge(statusMsg,'ihold');
        t('ctxt','⏳ '+statusMsg);
        return;
      }
    }

    // Check market condition change against exit snapshot
    var condMet = false, condDesc = '';
    if(S._cdSnap){
      var allCdlNow = S.candles.concat(S.candleCur ? [S.candleCur] : []);
      var pxNow     = allCdlNow.map(function(c){ return c.c; });
      var r9Now     = pxNow.length >= 10 ? rsi(pxNow, 9) : null;
      var e9Now     = ema(pxNow, 9);
      var e20Now    = ema(pxNow, 20);
      var liveCdls  = S.candles.filter(function(c){ return !c.historical; })
                               .concat(S.candleCur ? [S.candleCur] : []);
      var vwNow     = vwap(liveCdls.map(function(c){ return c.c; }),
                           liveCdls.map(function(c){ return c.v; }));
      var last3Now  = S.candles.slice(-3);
      var swHiNow   = last3Now.length > 0 ? Math.max.apply(null, last3Now.map(function(c){ return c.h; })) : S.ltp;
      var swLoNow   = last3Now.length > 0 ? Math.min.apply(null, last3Now.map(function(c){ return c.l; })) : S.ltp;
      var snap      = S._cdSnap;

      // Condition 1: RSI crossed through 50 (reset)
      if(r9Now !== null && ((snap.rsiAbove50 && r9Now <= 50) || (!snap.rsiAbove50 && r9Now >= 50))){
        condMet = true;
        condDesc = 'RSI crossed 50 ('+(snap.rsiAbove50?'above→below':'below→above')+', now '+r9Now.toFixed(1)+')';
      }
      // Condition 2: EMA cross flipped
      if(!condMet && e9Now && e20Now){
        var emaBullNow = e9Now > e20Now;
        if(emaBullNow !== snap.emaBull){
          condMet = true;
          condDesc = 'EMA cross flipped → '+(emaBullNow?'BULL':'BEAR');
        }
      }
      // Condition 3: VWAP side flipped OR pulled back to test VWAP (within 0.1%)
      if(!condMet && vwNow && snap.vwap){
        var aboveVwapNow = S.ltp > vwNow;
        var vwapTest = Math.abs(S.ltp - vwNow) / vwNow < 0.001; // within 0.1%
        if(aboveVwapNow !== snap.aboveVwap){
          condMet = true;
          condDesc = 'Price crossed VWAP → '+(aboveVwapNow?'ABOVE':'BELOW')+' ₹'+vwNow.toFixed(0);
        } else if(vwapTest){
          condMet = true;
          condDesc = 'Price testing VWAP ₹'+vwNow.toFixed(0)+' (within 0.1%)';
        }
      }
      // Condition 4: Structure change — new swing high or new swing low
      if(!condMet){
        if(swHiNow > snap.swingHigh + 5){  // new high above exit swing high (5pt buffer)
          condMet = true;
          condDesc = 'New swing HIGH ₹'+swHiNow.toFixed(0)+' > exit high ₹'+snap.swingHigh.toFixed(0);
        } else if(swLoNow < snap.swingLow - 5){  // new low below exit swing low
          condMet = true;
          condDesc = 'New swing LOW ₹'+swLoNow.toFixed(0)+' < exit low ₹'+snap.swingLow.toFixed(0);
        }
      }

      // Cache condition met state so we only log it once
      if(condMet && !snap.condMet){
        snap.condMet = true;
        snap.condDesc = condDesc;
        addLog('fno','✅ Condition changed: '+condDesc);
      }
    }

    if(!minElapsed){
      // 3 min not yet elapsed — show countdown + condition status
      var secsLeft = Math.ceil((S.cooldownUntil - now) / 1000);
      var condStr  = (S._cdSnap && S._cdSnap.condMet) ? '✅ cond met' : '⏳ cond pending';
      updateFnoStatusBadge('COOLDOWN '+secsLeft+'s','ihold');
      t('ctxt','⏳ Cooldown '+secsLeft+'s | '+condStr);
      return;
    }

    if(minElapsed && !(S._cdSnap && S._cdSnap.condMet)){
      // 3 min elapsed but condition not yet met — keep waiting
      updateFnoStatusBadge('WAITING — COND','iwarn');
      t('ctxt','⏳ 3min elapsed — waiting for market condition change');
      return;
    }

    // Both conditions met — lift cooldown
    S.cooldownUntil = 0;
    var reason = S._cdSnap ? S._cdSnap.condDesc : 'condition met';
    S._cdSnap = null;
    addLog('fno','✓ Cooldown lifted — 3min + condition: '+reason);
    updateFnoStatusBadge('RUNNING','ibuy');
  }

  // NOTE: Premium SL is handled exclusively inside checkSLTG() with time-gated
  // cooldown and index/structure confirmation. The raw premSL check that was
  // here has been removed — it bypassed all of checkSLTG's protection logic.

  // ── RSI_P1_EARLY add-lot check ────────────────────────────────────────────
  //
  //   After an early half-lot entry, check once per tick whether 1 full candle
  //   has closed since entry AND structure is still intact. If so, add the second
  //   half at market. If structure has already broken, skip — the fast-failure
  //   block will handle the exit on the next pass.
  //
  //   Conditions to add the second half:
  //     1. ≥ 1 full candle closed since entry (fnoBarsSinceEntry ≥ 1)
  //     2. EMA still aligned (e9 > e20 for CALL, < e20 for PUT)
  //     3. Price still on correct VWAP side
  //     4. Current premium ≥ entry premium (trade is not already red)
  //     5. No fast-failure or SL state triggered (position still open)
  //     6. Position hasn't already been partially exited (partialDone false)
  //     7. prevHigh/prevLow break — check again now that a new candle has formed
  //
  if(S.fnoPos && S.fnoPos.earlyEntry && !S.fnoPos.earlyAddDone && S.fnoBarsSinceEntry >= 1){
    var alC    = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var alPx   = alC.map(function(c){return c.c;});
    var alE9   = ema(alPx, 9);
    var alE20  = ema(alPx, 20);
    var alLive = alC.filter(function(c){return !c.historical;});
    var alVwap = alLive.length >= 2
      ? vwap(alLive.map(function(c){return c.c;}), alLive.map(function(c){return c.v;}))
      : null;

    var addPrem = getOpenPositionPremium();
    var emaOkAdd  = alE9 && alE20 && (
      S.fnoPos.type==='CALL' ? alE9 > alE20 : alE9 < alE20
    );
    var vwapOkAdd = alVwap && (
      S.fnoPos.type==='CALL' ? S.ltp > alVwap : S.ltp < alVwap
    );
    var premOkAdd = addPrem >= S.fnoPos.entryPrice;  // not red

    // Check confirmation — premium-based for RSI_P1_EARLY, index-structure for BB entries
    //
    // RSI_P1_EARLY confirmation logic:
    //   The original prev-high/low break dependency is replaced with a premium check.
    //   On a strong trend day the index candle may consolidate inside the prior high
    //   while the option premium is still making new post-entry highs — that's valid
    //   confirmation. Using premium tracks option-specific performance directly.
    //
    //   Condition: current premium > peak premium seen since entry (new post-entry HH/LL).
    //   This is measured against fnoPeakPremium which is updated on every tick in the
    //   fast-failure block. For CALL: premium > fnoPeakPremium at candle close.
    //   For PUT: premium < fnoPeakPremium (lower premium = PUT gaining).
    //
    //   Additionally require that at least 1 full bar has closed AFTER the entry bar,
    //   not just any bar. _p1EarlyEntryCandle records the bar count at entry.
    //
    var curCdlAdd   = S.candles.length >= 1 ? S.candles[S.candles.length-1] : null;
    var barsAfterEntry = S.candles.length - S._p1EarlyEntryCandle;

    var nowBreaksHH, nowBreaksLL;
    if(getOpenTradeSetupType(S.fnoPos) === 'BB_NRM_NDH'){
      nowBreaksHH = curCdlAdd && S._postEntryIndexHigh > 0 && curCdlAdd.h > S._postEntryIndexHigh;
      nowBreaksLL = false;
    } else if(getOpenTradeSetupType(S.fnoPos) === 'BB_NRM_NDL'){
      nowBreaksHH = false;
      nowBreaksLL = curCdlAdd && S._postEntryIndexLow > 0 && curCdlAdd.l < S._postEntryIndexLow;
    } else {
      // RSI_P1_EARLY: premium new post-entry high confirms add-lot for BOTH directions.
      // Both LONG CALL and LONG PUT win when the option premium rises to a new high.
      // fnoPeakPremium tracks the HIGHEST premium seen since entry for both types (v30 fix).
      // Confirmation = current premium exceeds that peak = trade gaining momentum.
      //
      // Bug fixed: premNewLL (< peak AND < entry) was mathematically impossible to satisfy
      // alongside premOkAdd (>= entry) — the PUT add-lot could never fire.
      // Old premNewLL was a remnant from when fnoPeakPremium tracked the lowest for PUT.
      var premNewHH = addPrem > S.fnoPeakPremium && addPrem > S.fnoPos.entryPrice;
      nowBreaksHH = barsAfterEntry >= 1 && S.fnoPos.type === 'CALL' && premNewHH;
      nowBreaksLL = barsAfterEntry >= 1 && S.fnoPos.type === 'PUT'  && premNewHH; // same as CALL — premium rising = winning for long PUT too
    }
    var structureBreak = S.fnoPos.type === 'CALL' ? nowBreaksHH : nowBreaksLL;

    S.fnoPos.earlyAddDone = true;  // mark regardless — only one chance to add
    S._p1EarlyScalePending = false; // clear regardless of outcome

    // RSI ceiling gate for TREND_CONT_CALL add-lot:
    // TREND_CONT_CALL entry ceiling is RSI 72. Adding more at RSI > 72
    // means scaling into overbought exhaustion — the same condition that
    // blocked the original entry. Skip add-lot; hold at half size instead.
    var _openSetupType = getOpenTradeSetupType(S.fnoPos);
    var _isTrendContCall = _openSetupType === 'TREND_CONT_CALL' ||
                           (_openSetupType && _openSetupType.indexOf('TREND_CONT_CALL') === 0);
    var _addLotRsiOk = !_isTrendContCall || (x.r9 === null || x.r9 <= 72);
    if(!_addLotRsiOk){
      S.fnoPos.earlyAddDone = true;
      S._p1EarlyScalePending = false;
      addLog('warn','⏭ EARLY ADD-LOT skipped — TREND_CONT_CALL RSI '+x.r9.toFixed(1)+
             ' > 72 ceiling (overbought exhaustion risk) | holding half-lot position');
    } else
    if(emaOkAdd && vwapOkAdd && premOkAdd && structureBreak && !S.fnoPos.partialDone){
      var _openSetupType2 = getOpenTradeSetupType(S.fnoPos);
      var isP1Early = (_openSetupType2 === 'RSI_P1_EARLY' || _openSetupType2 === 'RSI_PULLBACK_CALL_EARLY' || _openSetupType2 === 'RSI_BOUNCE_PUT_EARLY' || _openSetupType2 === 'TREND_CONT_PUT' ||
                       _openSetupType2 === 'TREND_CONT_CALL');
      var confirmDesc = isP1Early
        ? 'premium new post-entry high ₹'+addPrem.toFixed(2)+
          ' > peak ₹'+S.fnoPeakPremium.toFixed(2)+
          ' ('+S.fnoPos.type+')'  // both CALL and PUT confirm on premium rising to new high
        : 'index range extended';
      // Add the second half
      var addLot   = S.fnoLot || IDX[S.index].lot;
      // Fix #17: addQty must be exactly one lot (the second half of the half-lot entry).
      // Previous code used Math.max(addLot, S.fnoPos.qty) which would double the position
      // if the current qty was already larger than one lot (e.g. 2 lots → adds 2 more).
      var addQty   = addLot;  // always add exactly one lot
      var addSym   = S.fnoPos.entrySym;
      addLog('fno','➕ EARLY ADD-LOT: '+S.fnoPos.type+' confirmed — '+confirmDesc+
             ' | EMA ✓ VWAP ✓ | bars since entry: '+barsAfterEntry+
             ' | Adding '+addQty+' @ ₹'+addPrem.toFixed(2));
      toast('fno','➕ Add lot — '+confirmDesc.slice(0,30));
      var addOid = 'DEMO-FNO-ADD-'+Math.random().toString(36).slice(2,8).toUpperCase();
      var addSt  = 'COMPLETE';
      if(!S.isDemo){
        if(S.addLotPending){
          addLog('warn','⏳ Add-lot already pending — skipping duplicate scale-in');
          return;
        }
        S.addLotPending = true;
        try{
          var addR = await fetchWithTimeout('/api/v1/order/create',{method:'POST',
            headers:{'Authorization':'Bearer '+S.token,'Content-Type':'application/json',
                     'Accept':'application/json','X-API-VERSION':'1.0'},
            body:JSON.stringify({
              trading_symbol:addSym, quantity:addQty, price:0, validity:'DAY',
              exchange:(IDX[S.index]||IDX.NIFTY).exch, segment:'FNO', product:'MIS',
              order_type:'MARKET', transaction_type:'BUY',
              order_reference_id:'FNOADD'+Date.now()
            })}, 15000);
          var addD = await addR.json();
          if(addD&&addD.payload&&addD.payload.groww_order_id){
            addOid=addD.payload.groww_order_id; addSt=addD.payload.order_status||'OPEN';
          } else throw new Error((addD&&addD.error&&addD.error.message)||(addD&&addD.message)||'Add-lot failed');
        }catch(e){
          addLog('err','Add-lot order error: '+e.message);
          toast('err','Add-lot failed: '+e.message);
          S.addLotPending = false;
          return; // order was not placed — do not update qty, remainQty, or entry source
        }
        finally{ S.addLotPending = false; }
      }
      // Update position qty and remainQty, and re-average entry price
      var prevQty   = S.fnoPos.qty;
      var prevEntry = S.fnoPos.entryPrice;
      S.fnoPos.qty       += addQty;
      S.fnoPos.remainQty += addQty;
      // Weighted-average cost basis: (prevQty×prevEntry + addQty×addPrem) / newQty
      S.fnoPos.entryPrice = +((prevQty * prevEntry + addQty * addPrem) / S.fnoPos.qty).toFixed(2);
      addLog('fno','📐 ADD-LOT cost basis updated: '+prevQty+'L@₹'+prevEntry.toFixed(2)+
             ' + '+addQty+'L@₹'+addPrem.toFixed(2)+' = avg ₹'+S.fnoPos.entryPrice.toFixed(2));
      // Upgrade entry source: RSI_P1_EARLY → RSI_P1 (exits/partials use full-size logic).
      // ONLY for RSI_P1_EARLY — TREND_CONT_CALL and RSI_ROCKET must keep their own
      // source so the correct exit block fires. Overwriting with RSI_P1 was causing
      // TREND_CONT_CALL trades to use RSI_P1 exit thresholds (RSI>=72 AND emaBear)
      // instead of TREND_CONT exit logic (rsiWeakeningCont, vwapBlwCont) — the
      // correct exit never fired and only the FF 0.6R catch could stop the loss.
      if(getOpenTradeSetupType(S.fnoPos) === 'RSI_PULLBACK_CALL_EARLY'){
        updateOpenTradeSetupType('RSI_PULLBACK_CALL');
      } else if(getOpenTradeSetupType(S.fnoPos) === 'RSI_BOUNCE_PUT_EARLY'){
        updateOpenTradeSetupType('RSI_BOUNCE_PUT');
      } else if(getOpenTradeSetupType(S.fnoPos) === 'RSI_P1_EARLY'){
        updateOpenTradeSetupType('RSI_P1');
      }
      S.orders.unshift({time:ts(),sym:addSym,type:'ADD BUY',qty:addQty,price:addPrem,seg:'FNO',st:addSt,id:addOid,pnl:null});
      renderOrders(); renderPnl();

    } else {
      var _openSetupType3 = getOpenTradeSetupType(S.fnoPos);
      var isP1EarlySkip = (_openSetupType3 === 'RSI_P1_EARLY' || _openSetupType3 === 'RSI_PULLBACK_CALL_EARLY' || _openSetupType3 === 'RSI_BOUNCE_PUT_EARLY' ||
                           _openSetupType3 === 'TREND_CONT_PUT' ||
                           _openSetupType3 === 'TREND_CONT_CALL');
      var skipReason = !emaOkAdd    ? 'EMA reversed' :
                       !vwapOkAdd   ? 'VWAP lost' :
                       !premOkAdd   ? 'premium red (₹'+addPrem.toFixed(2)+' < entry ₹'+S.fnoPos.entryPrice.toFixed(2)+')' :
                       !structureBreak
                         ? (isP1EarlySkip
                             ? 'no premium new post-entry high'+ // both CALL and PUT confirm on premium rising
                               ' | prem ₹'+addPrem.toFixed(2)+' peak ₹'+S.fnoPeakPremium.toFixed(2)+
                               ' entry ₹'+S.fnoPos.entryPrice.toFixed(2)+
                               ' | bars after entry: '+barsAfterEntry
                             : 'index range not extended')
                         : S.fnoPos.partialDone ? 'partial already done' : 'conditions not met';
      addLog('info','⏭ EARLY ADD-LOT skipped — '+skipReason+
             ' | remaining as half-lot position | bars since entry: '+S.fnoBarsSinceEntry);
    }
  }

  // ── FAST FAILURE EXIT ─────────────────────────────────────────────────────
  //
  //   Runs every tick while a position is open. Detects trade setups that have
  //   immediately invalidated themselves — before the full SL is hit.
  //   This is the post-entry mirror of the pre-entry guard suite (Guards 1–5).
  //
  //   Three path-specific rule sets, plus one universal early-loss exit:
  //
  //   ① BB Breakout entries (BB_SQ / BB_NRM):
  //      a) Candle count — if 2 full bars close without making a new high (CALL)
  //         or new low (PUT) in trade direction, the breakout has stalled.
  //      b) Back inside bands — if current index price recrosses back inside the
  //         BB boundary that was broken, the breakout has failed structurally.
  //      c) Volume collapse + red premium — if the bar after entry closes with
  //         vol ratio < 1.0 AND premium is below entry, conviction was fake.
  //
  //   ② RSI / EMA path entries (RSI_P1 / RSI_P2):
  //      a) EMA reversal — if EMA9 crosses back below EMA20 (CALL) or above (PUT)
  //         within 1 candle of entry, the trend that triggered us has reversed.
  //      b) VWAP lost — if price crosses to the wrong side of VWAP within 1 bar.
  //
  //   ③ Universal — 0.6R fast loss, pre-excursion:
  //      Applies to ALL entry sources. If premium drops 0.6R before ANY +0.4R
  //      favourable excursion has been seen, the trade is dead weight — exit.
  //      Once +0.4R excursion is seen (fnoBreakoutExtended = true), this is
  //      disarmed so normal SL/trailing logic handles the rest.
  //
  //   All exits go through exitFnoPosition() — P&L, cooldown, and stats are
  //   recorded identically to any other exit. Tag prefix "FF:" in reason string
  //   makes fast-failure exits identifiable in the order log.
  //
  if(S.fnoPos && S.fnoEntryCandleTs >= 0){
    var ffPrem      = getOpenPositionPremium();
    var ffEntry     = S.fnoPos.entryPrice;
    var ffType      = S.fnoPos.type;          // 'CALL' or 'PUT'
    var ffSrc       = getOpenTradeSetupType(S.fnoPos);          // 'BB_SQ'|'BB_NRM'|'RSI_P1'|'RSI_P2'
    var ffRiskPts   = S.fnoPos.riskIndexPts || 0;  // 1R in index points (ATR×mult)

    // Update bars-since-entry counter
    S.fnoBarsSinceEntry = S.candles.length - S.fnoEntryCandleTs;

    // Update post-entry index high/low (used by BB structure exit in computeFnoSig)
    if(S.ltp > S._postEntryIndexHigh) S._postEntryIndexHigh = S.ltp;
    if(S.ltp < S._postEntryIndexLow || S._postEntryIndexLow === 0) S._postEntryIndexLow = S.ltp;

    // Track VWAP side confirmation post-entry.
    // TREND_CONT CALL: needs price to go above VWAP before the VWAP lost exit is valid.
    // TREND_CONT PUT:  needs price to go below VWAP before the VWAP reclaimed exit is valid.
    // Without this, a VWAP_SOFT entry (price on wrong side at entry) exits on first tick.
    var _curVwapTick = getIntradayVwap ? getIntradayVwap() : null;
    if(_curVwapTick && _curVwapTick > 0 && S.fnoPos){
      if(S.ltp > _curVwapTick) S.fnoPos._wentAboveVwap = true;
      if(S.ltp < _curVwapTick) S.fnoPos._wentBelowVwap = true;
    }

    // Track peak premium in the profitable direction.
    // For both long CALL and long PUT, the option premium RISES when the trade wins:
    //   CALL wins: index rises → CE premium rises
    //   PUT wins:  index falls → PE premium rises
    // So fnoPeakPremium always tracks the HIGHEST premium seen for both types.
    if(ffPrem > S.fnoPeakPremium) S.fnoPeakPremium = ffPrem;
    
    // ═══════════════════════════════════════════════════════════════
    // MFE/MAE TRACKING - Track best and worst premium excursions
    // ═══════════════════════════════════════════════════════════════
    if(S.fnoPos){
      // For both long CALL and long PUT: profit = premium rises above entry.
      // excursionPnL is positive when in profit, negative when in loss.
      var excursionPnL = (ffPrem - ffEntry) * S.fnoPos.remainQty;
      
      // Update MFE (Max Favorable Excursion) - best profit seen
      if(excursionPnL > S.fnoPos.mfe){
        S.fnoPos.mfe = excursionPnL;
      }
      
      // Update MAE (Max Adverse Excursion) - worst drawdown seen
      if(excursionPnL < S.fnoPos.mae){
        S.fnoPos.mae = excursionPnL;
      }
    }
    // ═══════════════════════════════════════════════════════════════

    // Mark +0.4R excursion reached — disarms fast-loss exit
    // Both CALL and PUT: excursion = how much premium has risen above entry
    if(!S.fnoBreakoutExtended && ffRiskPts > 0){
      var excursionNeeded = ffRiskPts * 0.4;   // 0.4R premium move
      var excursionSeen   = S.fnoPeakPremium - ffEntry; // peak above entry for both
      if(excursionSeen >= excursionNeeded){
        S.fnoBreakoutExtended = true;
        addLog('fno','✅ FF: +0.4R excursion reached ('+excursionSeen.toFixed(1)+
               'pts) — fast-loss guard disarmed');
      }
    }
    
    // ═══════════════════════════════════════════════════════════════
    // FIX #1: DYNAMIC SL EXPANSION (runs every tick after buffer expires)
    // ═══════════════════════════════════════════════════════════════
    if (!S.slBufferActive && S.fnoIndexSL > 0) {
      var newMultiplier = calculateDynamicSLMultiplier();
      
      if (newMultiplier > S.slDynamicMultiplier) {
        S.slDynamicMultiplier = newMultiplier;
        
        // Recalculate SL based on new multiplier
        var baseRisk = S.slBaseLevel ? Math.abs(S.indexAtEntry - S.slBaseLevel) : ffRiskPts;
        var expandedRisk = baseRisk * S.slDynamicMultiplier;
        
        // Update index SL
        if (ffType === 'CALL') {
          S.fnoIndexSL = S.indexAtEntry - expandedRisk; // Lower SL for CALL
        } else {
          S.fnoIndexSL = S.indexAtEntry + expandedRisk; // Higher SL for PUT
        }
        
        addLog('sl', '✅ SL Expanded Dynamically | New SL: ₹' + 
               S.fnoIndexSL.toFixed(2) + ' (×' + 
               S.slDynamicMultiplier.toFixed(2) + ' multiplier)');
      }
    }

    // ── Get current candle data for rule evaluation ───────────────
    var ffAllC   = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var ffPxArr  = ffAllC.map(function(c){ return c.c; });
    var ffBB     = (ffAllC.length >= 20) ? bollingerBands(ffPxArr, 20, 2) : null;

    // Current EMA state
    var ffE9     = ema(ffPxArr, 9);
    var ffE20    = ema(ffPxArr, 20);
    var ffEmaBull = ffE9 && ffE20 && ffE9 > ffE20;

    // Current VWAP
    var ffLive   = ffAllC.filter(function(c){ return !c.historical; });
    var ffVwap   = ffLive.length >= 2
      ? vwap(ffLive.map(function(c){return c.c;}), ffLive.map(function(c){return c.v;}))
      : null;

    // Volume ratio (current bar vs recent avg)
    var ffVolRatio = 1.0;
    if(ffAllC.length >= 6){
      var recentVols = ffAllC.slice(-6, -1).map(function(c){return c.v;});
      var avgVol = recentVols.reduce(function(a,b){return a+b;},0) / recentVols.length;
      var curVol = ffAllC[ffAllC.length-1] ? ffAllC[ffAllC.length-1].v : 0;
      if(avgVol > 0) ffVolRatio = curVol / avgVol;
    }

    // Highest/lowest index close in the 2 bars since entry
    var postEntryCandles = S.candles.slice(S.fnoEntryCandleTs);
    var postHigh = postEntryCandles.length > 0
      ? Math.max.apply(null, postEntryCandles.map(function(c){return c.h;}))
      : S.fnoEntryIndexPrice;
    var postLow  = postEntryCandles.length > 0
      ? Math.min.apply(null, postEntryCandles.map(function(c){return c.l;}))
      : S.fnoEntryIndexPrice;

    var ffExitReason = null;

    // ── ① BB Breakout paths (BB_SQ / BB_NRM) ─────────────────────
    if(ffSrc === 'BB_SQ' || ffSrc === 'BB_PRE' || ffSrc === 'BB_NRM' || ffSrc === 'RSI_ROCKET' || ffSrc === 'BB_NRM_NDH' || ffSrc === 'BB_NRM_NDL'){

      // ①a — No new high/low after 2 full bars
      if(S.fnoBarsSinceEntry >= 2 && postEntryCandles.length >= 2){
        if(ffType === 'CALL' && postHigh <= S.fnoEntryIndexPrice){
          ffExitReason = 'FF: BB breakout stalled — no new high after 2 bars'+
                         ' (entry ₹'+S.fnoEntryIndexPrice.toFixed(0)+
                         ', post-high ₹'+postHigh.toFixed(0)+')';
        }
        if(ffType === 'PUT' && postLow >= S.fnoEntryIndexPrice){
          ffExitReason = 'FF: BB breakout stalled — no new low after 2 bars'+
                         ' (entry ₹'+S.fnoEntryIndexPrice.toFixed(0)+
                         ', post-low ₹'+postLow.toFixed(0)+')';
        }
      }

      // ①b — Price recrossed back inside BB bands
      if(!ffExitReason && ffBB){
        var backInside = false;
        if(ffType === 'CALL' && S.fnoEntryBBUpper > 0 && S.ltp < S.fnoEntryBBUpper){
          backInside = true;
          ffExitReason = 'FF: BB breakout failed — price ₹'+S.ltp.toFixed(0)+
                         ' recrossed back below entry BB upper ₹'+S.fnoEntryBBUpper.toFixed(0);
        }
        if(ffType === 'PUT' && S.fnoEntryBBLower > 0 && S.ltp > S.fnoEntryBBLower){
          backInside = true;
          ffExitReason = 'FF: BB breakout failed — price ₹'+S.ltp.toFixed(0)+
                         ' recrossed back above entry BB lower ₹'+S.fnoEntryBBLower.toFixed(0);
        }
      }

      // ①c — Volume collapse on next bar AND premium already red
      if(!ffExitReason && S.fnoBarsSinceEntry >= 1 && postEntryCandles.length >= 1){
        var premRed = ffPrem < ffEntry;
        if(ffVolRatio < 1.0 && premRed){
          ffExitReason = 'FF: BB breakout conviction failed — vol ratio '+ffVolRatio.toFixed(2)+
                         '× (< 1.0) on bar '+S.fnoBarsSinceEntry+
                         ' AND premium red (₹'+ffPrem.toFixed(2)+' < entry ₹'+ffEntry.toFixed(2)+')';
        }
      }
    }

    // ── ② RSI/EMA paths (RSI_P1 / RSI_P2) ───────────────────────
    if(!ffExitReason && (ffSrc === 'RSI_P1' || ffSrc === 'RSI_P1_EARLY' || ffSrc === 'RSI_PULLBACK_CALL' || ffSrc === 'RSI_PULLBACK_CALL_EARLY' || ffSrc === 'RSI_BOUNCE_PUT' || ffSrc === 'RSI_BOUNCE_PUT_EARLY' || ffSrc === 'RSI_REVERSAL_CALL' || ffSrc === 'RSI_REVERSAL_PUT' || ffSrc === 'RSI_P2')){

      // ②a — EMA cross reversed within 1 candle
      if(S.fnoBarsSinceEntry <= 1){
        if(ffType === 'CALL' && !ffEmaBull && ffE9 && ffE20){
          ffExitReason = 'FF: EMA cross reversed — EMA9 ₹'+ffE9.toFixed(1)+
                         ' dropped back below EMA20 ₹'+ffE20.toFixed(1)+
                         ' within '+S.fnoBarsSinceEntry+' bar(s) of entry';
        }
        if(ffType === 'PUT' && ffEmaBull && ffE9 && ffE20){
          ffExitReason = 'FF: EMA cross reversed — EMA9 ₹'+ffE9.toFixed(1)+
                         ' rose back above EMA20 ₹'+ffE20.toFixed(1)+
                         ' within '+S.fnoBarsSinceEntry+' bar(s) of entry';
        }
      }

      // ②b — VWAP lost within 1 bar (requires 2 consecutive ticks to confirm)
      // A single tick crossing VWAP by a few points is noise — BANKNIFTY moves
      // 10-20pts every few seconds. Requiring 2 consecutive ticks (6 seconds)
      // confirms the recross is real before exiting at a loss.
      if(!ffExitReason && S.fnoBarsSinceEntry <= 1 && ffVwap){
        if(ffType === 'CALL' && S.ltp < ffVwap){
          S._ffVwapBreachCount = (S._ffVwapBreachCount || 0) + 1;
          if(S._ffVwapBreachCount >= 2){
            ffExitReason = 'FF: VWAP lost — price ₹'+S.ltp.toFixed(0)+
                           ' dropped below VWAP ₹'+ffVwap.toFixed(0)+
                           ' within '+S.fnoBarsSinceEntry+' bar(s) of CALL entry (confirmed 2 ticks)';
          }
        } else if(ffType === 'PUT' && S.ltp > ffVwap){
          S._ffVwapBreachCount = (S._ffVwapBreachCount || 0) + 1;
          if(S._ffVwapBreachCount >= 2){
            ffExitReason = 'FF: VWAP lost — price ₹'+S.ltp.toFixed(0)+
                           ' rose back above VWAP ₹'+ffVwap.toFixed(0)+
                           ' within '+S.fnoBarsSinceEntry+' bar(s) of PUT entry (confirmed 2 ticks)';
          }
        } else {
          S._ffVwapBreachCount = 0; // price came back — reset counter
        }
      } else if(S._ffVwapBreachCount) {
        S._ffVwapBreachCount = 0; // beyond 1 bar window — reset
      }
    }

    // ── ③ Universal — 0.6R fast loss, pre-excursion ──────────────
    // Only active before +0.4R excursion has been confirmed.
    // ffRiskPts is in index points — convert to approximate premium R via 0.4 delta
    if(!ffExitReason && !S.fnoBreakoutExtended && ffRiskPts > 0){
      var r06PremPts = ffRiskPts * 0.4 * 0.6;   // 0.6R in estimated premium pts
      // For BOTH CALL and PUT: premium rising = profit, premium falling = loss.
      // CE gains value when index rises; PE gains value when index falls.
      // In both cases the option premium you HOLD increases when the trade wins.
      // Bug A fix: removed inverted PUT branch — premLoss = ffEntry-ffPrem for both.
      var premLoss   = ffEntry - ffPrem;          // positive = premium dropped = loss for both
      if(premLoss >= r06PremPts){
        ffExitReason = 'FF: 0.6R fast loss (₹'+premLoss.toFixed(2)+
                       ' ≥ 0.6R ₹'+r06PremPts.toFixed(2)+') before any +0.4R excursion'+
                       ' | entry ₹'+ffEntry.toFixed(2)+' now ₹'+ffPrem.toFixed(2);
      }
    }

    // ── ④ Neutral churn killer ────────────────────────────────────
    //
    //   Problem: many losers are not sharp reversals — they are dead trades
    //   that bleed theta and decay slowly until they eventually hit the SL.
    //   The 0.6R fast-loss guard (③) catches the sharp end. This catches
    //   the slow drift: trades that sit flat or barely negative for 2 full
    //   bars AND show no structural support for the original thesis.
    //
    //   Conditions (ALL three must hold simultaneously):
    //
    //   A. Time — at least 2 full candles have closed since entry.
    //      One bar of no follow-through could just be a consolidation.
    //      Two bars with no progress = the market is not cooperating.
    //
    //   B. No +0.3R excursion seen — the trade has not proven itself at all.
    //      +0.3R is intentionally lower than the +0.4R that disarms ③,
    //      so this guard is independent and covers the "flat, never moved" case.
    //      0.3R in premium terms: ffRiskPts × 0.4 × 0.3 (same delta approx).
    //
    //   C. At least one structural support is gone — VWAP lost or EMA pushed
    //      against the trade. Premium must also be flat/below entry (< entry + 5%).
    //      This prevents exiting a slow-building valid setup that just hasn't run yet.
    //      A trade can be flat but still valid if VWAP and EMA hold — this guard
    //      only fires when the original thesis has structurally weakened.
    //
    //   Guard is disabled once +0.4R is seen (fnoBreakoutExtended) — at that
    //   point the trade has proven itself and normal SL/trail handles the rest.
    //
    if(!ffExitReason && !S.fnoBreakoutExtended && ffRiskPts > 0 && S.fnoBarsSinceEntry >= 2){
      var r03PremPts = ffRiskPts * 0.4 * 0.3;   // 0.3R in estimated premium pts

      // Check if +0.3R excursion has been seen
      // Bug B fix: both CALL and PUT use fnoPeakPremium-ffEntry.
      // fnoPeakPremium tracks the HIGHEST premium seen since entry for both types.
      // When a PUT trade is winning, premium rises above entry → peak-entry > 0.
      // The old PUT branch (ffEntry-fnoPeakPremium) gave a negative number on winning
      // trades, making noExcursion03 always true and triggering the churn exit.
      var excursion03 = S.fnoPeakPremium - ffEntry; // same for CALL and PUT
      var noExcursion03 = excursion03 < r03PremPts;

      if(noExcursion03){
        // Structural support check — is the original thesis still intact?
        var callThesisGone = ffType === 'CALL' && (
          (ffVwap && S.ltp < ffVwap) ||   // price below VWAP
          (!ffEmaBull && ffE9 && ffE20)    // EMA structure lost
        );
        var putThesisGone  = ffType === 'PUT' && (
          (ffVwap && S.ltp > ffVwap) ||   // price above VWAP
          (ffEmaBull && ffE9 && ffE20)     // EMA turned bull
        );
        var thesisGone = callThesisGone || putThesisGone;

        // Premium flat/below entry: current premium within 5% of entry or worse
        var premNearEntry = ffType === 'CALL'
          ? ffPrem <= ffEntry * 1.05   // CALL: premium no higher than entry + 5%
          : ffPrem >= ffEntry * 0.95;  // PUT:  premium no lower than entry - 5%

        // Warn at 1 bar if thesis already looks weak (not an exit yet, just awareness)
        if(S.fnoBarsSinceEntry === 2 && noExcursion03 && thesisGone && !S.fnoPos._churnWarn2){
          S.fnoPos._churnWarn2 = true;
          addLog('warn','⏳ CHURN WATCH [bar 2] — '+ffType+' no +0.3R excursion yet'+
                 ' | thesis '+(thesisGone?'WEAKENED':'intact')+
                 ' | peak excursion: '+excursion03.toFixed(1)+'pts / need '+r03PremPts.toFixed(1)+'pts'+
                 ' | prem: ₹'+ffPrem.toFixed(2)+' vs entry: ₹'+ffEntry.toFixed(2));
        }

        // Exit at 2+ bars if thesis gone AND premium flat/adverse
        if(thesisGone && premNearEntry){
          var vwapDesc = ffVwap ? ' VWAP:₹'+ffVwap.toFixed(0) : '';
          var emaDesc  = (ffE9 && ffE20) ? ' EMA9:₹'+ffE9.toFixed(1)+(ffEmaBull?'>':'<')+'EMA20:₹'+ffE20.toFixed(1) : '';
          ffExitReason = 'FF: Neutral churn exit — '+ffType+
                         ' | '+S.fnoBarsSinceEntry+' bars, no +0.3R ('+excursion03.toFixed(1)+'/'+r03PremPts.toFixed(1)+'pts)'+
                         ' | thesis gone:'+vwapDesc+emaDesc+
                         ' | prem ₹'+ffPrem.toFixed(2)+' vs entry ₹'+ffEntry.toFixed(2);
        }
      }
    }

    // ── ⑤ No-progress theta exit ─────────────────────────────────
    //
    //   The neutral churn killer (④) requires `thesisGone` — VWAP lost or EMA
    //   reversed. This rule catches the case where VWAP and EMA are still
    //   technically intact but the option is simply not moving: premium flat or
    //   falling, volume collapsed, no favourable excursion. This is the theta
    //   bleed pattern — the trade is not wrong structurally, but the option is
    //   decaying and the market is giving no confirmation.
    //
    //   Conditions (ALL must hold):
    //
    //   A. Bar count ≥ source-aware threshold:
    //      RSI_P2 / RSI_P1_EARLY: 2 bars (tighter — lower conviction entry)
    //      RSI_P1 / BB_NRM:       3 bars (more room — higher conviction)
    //      BB_SQ:                 4 bars (squeeze releases can take time to follow through)
    //
    //   B. Progress < 0.25R:
    //      rPts = entryPrem × premSL% (the actual configured SL in premium terms)
    //      progress = current premium − entry premium (CALL) or inverse (PUT)
    //      If progress < 0.25 × rPts, the trade hasn't even reached 1/4 of the
    //      SL distance in the right direction. It has proven nothing.
    //
    //   C. Current premium ≤ entry premium (flat or worse, not just slow).
    //      A trade that is up even slightly deserves more time.
    //
    //   D. Volume ratio < 1.1 — no fresh buying/selling pressure.
    //      Computed inline from recent candle volume (last 5 closed candles).
    //      Avoids exiting when a slow start is followed by a vol surge.
    //
    //   E. NOT already in an excursion (fnoBreakoutExtended) — once the trade
    //      has proven +0.4R, this rule is permanently disarmed.
    //
    //   Disarmed by: fnoBreakoutExtended, partial already done (partialDone),
    //   or any other fast-failure rule already firing in this tick (ffExitReason).
    //
    if(!ffExitReason && !S.fnoBreakoutExtended && !S.fnoPos.partialDone && ffRiskPts > 0){
      // Bar count threshold — source-aware
      // _dynTighterNP (SIDEWAYS/FAKE_BREAKOUT): reduce by 1 — theta costs more in chop,
      // fake moves reverse faster, so exit dead trades one bar earlier.
      var npBarThreshold = (ffSrc === 'BB_SQ') ? 4 :
                           (ffSrc === 'RSI_P1' || ffSrc === 'RSI_PULLBACK_CALL' || ffSrc === 'RSI_BOUNCE_PUT' || ffSrc === 'RSI_REVERSAL_CALL' || ffSrc === 'RSI_REVERSAL_PUT' || ffSrc === 'BB_PRE' || ffSrc === 'BB_NRM' || ffSrc === 'BB_NRM_NDH' || ffSrc === 'BB_NRM_NDL') ? 3 : 2;
      if(S._dynTighterNP) npBarThreshold = Math.max(1, npBarThreshold - 1);

      if(S.fnoBarsSinceEntry >= npBarThreshold){
        // rPts in premium terms: use the configured SL % of entry premium
        var npRPts    = ffEntry * (cfg.premSL / 100);  // e.g. ₹300 × 20% = ₹60
        // Bug C+D fix: npProgress and npFlat use same formula for both directions.
        // Premium rising above entry = profit for both CALL and PUT.
        // Old PUT branch (ffEntry-ffPrem) treated premium gain as no-progress.
        var npProgress = ffPrem - ffEntry;  // positive = premium rose = profit (both)

        var npNoProgress = npRPts > 0 && npProgress < (0.25 * npRPts);
        var npFlat       = ffPrem <= ffEntry;  // premium at/below entry = flat/loss (both)

        // Volume ratio — inline from last 5 closed candles
        var npVolArr  = S.candles.slice(-6, -1).map(function(c){ return c.v; });
        var npAvgVol  = npVolArr.length > 0
          ? npVolArr.reduce(function(a,b){ return a+b; }, 0) / npVolArr.length : 0;
        var npCurVol  = S.candles.length > 0
          ? S.candles[S.candles.length-1].v : 0;
        var npVolRatio = npAvgVol > 0 ? npCurVol / npAvgVol : 1.0;
        var npLowVol   = npVolRatio < 1.1;

        // Warn on the first bar this condition is detected (not just the threshold bar)
        if(npNoProgress && npFlat && npLowVol && !S.fnoPos._npWarn){
          S.fnoPos._npWarn = true;
          addLog('warn','⏳ NO-PROGRESS WATCH [bar '+S.fnoBarsSinceEntry+'] — '+ffType+
                 ' progress ₹'+npProgress.toFixed(2)+' / need ₹'+(0.25*npRPts).toFixed(2)+' (0.25R)'+
                 ' | vol ratio '+npVolRatio.toFixed(2)+
                 ' | prem ₹'+ffPrem.toFixed(2)+' vs entry ₹'+ffEntry.toFixed(2)+
                 ' | src:'+ffSrc+' threshold:'+npBarThreshold+'bars');
        }

        if(npNoProgress && npFlat && npLowVol){
          ffExitReason = 'FF: No-progress theta exit ['+ffSrc+'] — '+ffType+
                         ' | bar '+S.fnoBarsSinceEntry+'/'+npBarThreshold+
                         ' | progress ₹'+npProgress.toFixed(2)+' < 0.25R ₹'+(0.25*npRPts).toFixed(2)+
                         ' | vol '+npVolRatio.toFixed(2)+'× (< 1.1)'+
                         ' | prem ₹'+ffPrem.toFixed(2)+' entry ₹'+ffEntry.toFixed(2);
        }
      }
    }
    if(ffExitReason){
      // Bug E fix: ffPnl same formula for both directions.
      // (ffPrem - ffEntry) is positive when premium rose = profit for both CALL and PUT.
      var ffPnl = (ffPrem - ffEntry) * S.fnoPos.remainQty;
      addLog('warn','⚡ FAST FAILURE EXIT | '+ffExitReason+
             ' | P&L ₹'+ffPnl.toFixed(0)+' | src: '+ffSrc+' | bars: '+S.fnoBarsSinceEntry);
      toast('warn','⚡ Fast fail exit — '+ffSrc);
      await exitFnoPosition(ffExitReason); return;
    }
  }

  // RSI signal — single authoritative computeFnoSig() call per engTick.
  // renderSig() (which runs every 3s price tick) reads S._lastSig so it never
  // re-calls computeFnoSig() and never double-increments fnoSigCount.
  x = computeFnoSig();
  S._lastSig = x;  // Bug H: cache for renderSig reuse within this price tick
  if(x.reason && !S.fnoPos) updateFnoStatusBadge(x.reason,'ifno');

  if(!S.fnoPos && x && (x.sig === 'CALL' || x.sig === 'PUT')){
    if(S.sameSideProfitLockUntil[x.sig] && Date.now() < S.sameSideProfitLockUntil[x.sig]){
      addLog('fno','⛔ Anti-chase lock active for '+x.sig);
      updateFnoStatusBadge('⛔ Anti-chase lock '+x.sig,'ihold');
      return;
    }
    if(HIGH_WR_MODE && S.lastExitMeta){
      var _sameSideRecent = S.lastExitMeta.side === x.sig && (Date.now() - S.lastExitMeta.ts) < 90000 && S.lastExitMeta.pnl > 0;
      if(_sameSideRecent){
        addLog('fno','⛔ Same-side re-entry blocked after recent win');
        return;
      }
    }
  }

  // RSI_ROCKET leg reset: when RSI dips below 40 (genuine new pullback),
  // the previous trend leg is considered over and a new rocket entry is allowed.
  // Using 40 not 45 to ensure the reset is a real dip, not RSI noise.
  if(S._rocketFiredThisLeg && x.r9 !== undefined && x.r9 < 40){
    S._rocketFiredThisLeg = false;
    addLog('sys','🔄 Rocket leg reset — RSI dipped to '+x.r9+' (new trend leg eligible)');
  }

  // ── Entry-pending guard — prevents duplicate orders at high broker latency ──
  // If an entry order is still awaiting a broker response, skip the signal
  // dispatch entirely this tick. The signal will re-evaluate on the next tick.

  if(!S.fnoPos && S.entryPending){
    updateFnoStatusBadge('⏳ ORDER IN FLIGHT — awaiting broker','ihold');
    return;
  }

  if(!S.fnoPos && (x.sig === 'CALL' || x.sig === 'PUT') && S.sideCooldown && Date.now() < (S.sideCooldown[x.sig] || 0)) {
    var _scSecs = Math.max(0, Math.ceil(((S.sideCooldown[x.sig] || 0) - Date.now()) / 1000));
    updateFnoStatusBadge('⏳ '+x.sig+' side cooldown ('+_scSecs+'s)','ihold');
    return;
  }

  if(!S.fnoPos && (x.sig === 'CALL' || x.sig === 'PUT') && isSideRejectActive(x.sig)){
    var rejectReason = getSideRejectReason(x.sig);
    updateFnoStatusBadge(rejectReason,'iwarn');
    logSetupCandidate({side:x.sig, source:S.fnoEntrySrc||'', status:'BLOCKED', category:'ENTRY_REJECT', blockStage:'execution', reason:rejectReason, score:x.sig==='CALL'?(x.entryScoreCall||0):(x.entryScorePut||0), r9:x.r9, dayType:S.dayType||'--'});
    return;
  }

  // ── Day-type entries-blocked gate ────────────────────────
  // If dynamic mode has blocked entries, skip all new entry logic.
  // Exits are always allowed regardless of mode.
  if(!S.fnoPos && S._dynEntriesBlocked){
    var dynReason = '🚫 ENTRIES BLOCKED — '+S.dayType+' ('+S.dayConf+'%)';
    updateFnoStatusBadge(dynReason,'isell');
    t('ctxt','⛔ Day mode blocking entries: '+S.dayType);
    if(x.sig === 'CALL' || x.sig === 'PUT'){
      logSetupCandidate({side:x.sig, source:S.fnoEntrySrc||'', status:'BLOCKED', category:'DAY_MODE', blockStage:'strategy', reason:dynReason, score:x.sig==='CALL'?(x.entryScoreCall||0):(x.entryScorePut||0), r9:x.r9, dayType:S.dayType||'--'});
    }
    return;
  }

  // Track breakout outcome for fake-breakout scoring
  if(!S.fnoPos && (x.sig === 'CALL' || x.sig === 'PUT')){
    var allLive = S.candles.filter(function(c){ return !c.historical; })
                           .concat(S.candleCur ? [S.candleCur] : []);
    trackBreakoutOutcome(x.sig, allLive);
  }

  // Stuck position check — genuinely stuck: held > 15 min, no partial booked, and
  // actively losing (below -30% of per-trade hard stop). Avoids ejecting a slow
  // runner that is still flat or slightly red but building toward a valid move.
  if(S.fnoPos && S.fnoPos.entryTime && !S.fnoPos.partialDone){
    var heldMs   = Date.now() - S.fnoPos.entryTime;
    var heldMins = heldMs / 60000;
    var curPremSt = getOpenPositionPremium();
    var stuckPnl  = (curPremSt - S.fnoPos.entryPrice) * S.fnoPos.remainQty; // Fix #22
    var stuckHardStop = cfg.tradeHardStop || cfg.loss || 1500;
    var stuckLossThreshold = -(stuckHardStop * 0.30); // only exit if losing ≥ 30% of hard stop
    if(heldMins >= 15 && stuckPnl < stuckLossThreshold){
      addLog('warn','⏰ STUCK EXIT — held '+heldMins.toFixed(1)+' mins, P&L ₹'+stuckPnl.toFixed(0)+
             ' (threshold ₹'+stuckLossThreshold.toFixed(0)+') — genuinely stuck and losing');
      toast('warn','⏰ Stuck exit after 15 mins');
      await exitFnoPosition('STUCK EXIT >15min losing'); return;
    }
  }

  if(!S.fnoPos && x && (x.sig === 'CALL' || x.sig === 'PUT') && HIGH_WR_MODE && x.requiresPersistence){
    var waitMs = (S.strats && S.strats.persistenceMs) || 3500;
    if(!S.pendingEntry || S.pendingEntry.side !== x.sig || S.pendingEntry.setupType !== (x.setupType||'')) {
      armPendingEntryFromSignal(x);
      addLog('fno','⏳ Pending entry armed: '+(x.setupType||x.sig)+' '+x.sig);
      return;
    }
    if(Date.now() - S.pendingEntry.armedAt < waitMs) return;
    var x2 = computeFnoSig();
    S._lastSig = x2;
    if(!x2 || x2.sig !== x.sig || (x2.setupType||'') !== (x.setupType||'')) {
      addLog('fno','🚫 Pending entry cancelled: persistence failed');
      S.pendingEntry = null;
      return;
    }
    addLog('fno','✅ Persistence passed: '+(x2.setupType||x2.sig)+' '+x2.sig);
    x = x2;
    S.pendingEntry = null;
  } else if(!S.fnoPos && S.pendingEntry && Date.now() - S.pendingEntry.armedAt > 10000){
    S.pendingEntry = null;
  }

  if(STABILITY_MODE && !S.fnoPos && x && (x.sig === 'CALL' || x.sig === 'PUT')){
    var _stabSide = x.sig;
    if(S.flatMarketLockUntil && Date.now() < (S.flatMarketLockUntil[_stabSide] || 0)){
      addLog('fno','🧊 Stability block — '+_stabSide+' flat-market memory active');
      return;
    }
    if(S.postFailLockUntil && Date.now() < (S.postFailLockUntil[_stabSide] || 0)){
      addLog('fno','⛔ Stability block — '+_stabSide+' post-fast-fail cooldown active');
      return;
    }
  }

  if(x.sig==='CALL' && !S.fnoPos){
    S.pendingExecProfile = S.pendingExecProfile || ((x.sig==='CALL_SMALL') ? { size:0.35, label:'MICRO', action:'ENTER' } : null);
    var _entryConfCall = S.dayConf || 0;
    if(S.dayType === 'TREND_DAY' && _entryConfCall < 50){
      addLog('warn','⚠ CALL blocked — TREND_DAY confidence too low ('+_entryConfCall+'%)');
      return;
    }
    // Block entry if RSI already in overbought territory — but ONLY for RSI-cross entries.
    // BB breakout and squeeze-release signals are not RSI-level-driven: high RSI on
    // a genuine breakout is momentum confirmation, not a reason to skip the trade.
    // Detection: reason contains [RSI] or [RSI EARLY] but NOT [BB] or [BB SQUEEZE].
    var isRsiCrossCall = x.reason && (x.reason.indexOf('[RSI]') > -1 || x.reason.indexOf('[RSI EARLY]') > -1);
    var isBBCall       = x.reason && (x.reason.indexOf('[BB]') > -1 || x.reason.indexOf('[BB SQUEEZE') > -1);
    // Day-type-aware RSI overbought gate.
    // TREND_DAY / GAP_TREND_DAY: RSI 65-71 is momentum, not exhaustion — allow entry up to 72.
    // VOLATILE_EXPIRY_DAY: fast moves justify slightly higher tolerance — allow up to 68.
    // SIDEWAYS / FAKE_BREAKOUT / UNKNOWN: 65 is genuinely overbought — block immediately.
    var _rsiCallDayType = S.dayType || 'UNKNOWN';
    var _rsiCallBlock = (_rsiCallDayType === 'TREND_DAY' || _rsiCallDayType === 'GAP_TREND_DAY') ? 72
                      : (_rsiCallDayType === 'VOLATILE_EXPIRY_DAY') ? 68
                      : 65;
    var isTrendResumeCall = /^TREND_CONT_CALL_RESUME/.test(S.fnoEntrySrc||'');
    if(x.r9 && x.r9 >= _rsiCallBlock && isRsiCrossCall && !isBBCall && !isTrendResumeCall){
      var callExtremeReason = '⚠ CALL blocked — RSI '+x.r9.toFixed(1)+' ≥'+_rsiCallBlock+' on RSI-cross entry ['+_rsiCallDayType+']. Waiting for pullback below '+(Math.round(_rsiCallBlock)-10)+'.';
      addLog('warn',callExtremeReason);
      logSetupCandidate({side:'CALL', source:S.fnoEntrySrc||'', status:'BLOCKED', category:'RSI_EXTREME', blockStage:'strategy', reason:callExtremeReason, score:x.entryScoreCall||0, r9:x.r9, dayType:S.dayType||'--'});
      S.fnoSigCount.CALL = 0;
      S.fnoEntrySrc = ''; // CF-3 fix: clear stale entry source so wrong exit logic can't fire
    } else {
      var callSrc = isBBCall ? (x.reason.indexOf('SQUEEZE') > -1 ? 'BB SQUEEZE BREAKOUT' : 'BB BREAKOUT') : 'RSI(9): '+x.r9+' crossed above 55';
      var callSrcFamily = isBBCall ? 'BB_CALL' : 'RSI_CALL';  // stable key — no RSI value
      var callInfra = getFnoEntryInfraStatus('CALL');
      if(!callInfra.ready){
        var callInfraReason = '⏳ CALL setup pending — '+callSrc+' but '+callInfra.reason+'. Waiting for option feed.';
        logSignalOncePerCandle('warn','ENTRY_INFRA_'+callSrcFamily,callInfraReason);
        logSetupCandidate({side:'CALL', source:S.fnoEntrySrc||callSrcFamily, status:'BLOCKED', category:'INFRA', blockStage:'execution', reason:callInfraReason, score:x.entryScoreCall||0, r9:x.r9, dayType:S.dayType||'--'});
        // Infra lock: store full signal state so catchup can re-validate properly.
        // Locked until infra is ready, trade executes, or signal contradicts (EMA flips / RSI invalidates).
        if(!S._infraLock){
          S._infraLock = {
            side: 'CALL',
            lockedAt: Date.now(),
            r9: x.r9,
            emaBull: !!(x.e9 && x.e20 && x.e9 > x.e20),
            emaBear: !!(x.e9 && x.e20 && x.e9 < x.e20),
            score: x.entryScoreCall || 0,
            src: S.fnoEntrySrc || callSrcFamily,
            maxAgeMs: getInfraLockMaxAgeMs(S.fnoEntrySrc || callSrcFamily)
          };
          addLog('fno', '🔒 Infra lock SET — CALL | RSI:'+x.r9.toFixed(1)+' | waiting for PE/CE feed');
        }
        // Keep _infraPendingSide in sync for legacy code paths
        if(!S._infraPendingSide) S._infraPendingSide = 'CALL';
      } else {
        S._infraPendingSide = null; // infra ready — clear any pending side
        
        // ═══════════════════════════════════════════════════════════
        // ECONOMIC FILTER — Check trade viability before entry
        // ═══════════════════════════════════════════════════════════
        var cfg = getFnoCfg();
        var callPremium = S.fnoCeLtp || 0;
        var setupQuality = x.entryScoreCall || 0;
        var setupType = getCanonicalSetupType(x, callSrcFamily);
        var entryCheck = evaluateEntryViability('CALL', x, setupType, setupQuality, callPremium, cfg);

        if(!entryCheck.pass){
          logSetupCandidate({side:'CALL', source:S.fnoEntrySrc||callSrcFamily, status:'BLOCKED', category:entryCheck.category || 'ECONOMIC', blockStage:entryCheck.blockStage || 'strategy', reason:'⚠️ Entry viability BLOCKED CALL — ' + entryCheck.reason, score:setupQuality, r9:x.r9, dayType:S.dayType||'--'});
          var _entryCallKey = 'ENTRY_BLOCK_CALL_' + (S.candles.length||0) + '_' + (entryCheck.category || 'GEN');
          logSignalOncePerCandle('fno', _entryCallKey, '⚠️ Entry viability BLOCKED CALL — ' + entryCheck.reason + ' | Premium: ₹' + (S.fnoCeLtp||0).toFixed(0));
          S.fnoSigCount.CALL = 0;
          return;
        }
        var setupGate = evaluateExecutionSetupGate('CALL', x, setupType, setupQuality);
        if(!setupGate.pass){
          logSetupCandidate({side:'CALL', source:setupType||S.fnoEntrySrc||callSrcFamily, status:'BLOCKED', category:setupGate.category, blockStage:'strategy', reason:'⚠️ Entry policy BLOCKED CALL — ' + setupGate.reason, score:setupQuality, r9:x.r9, dayType:S.dayType||'--'});
          S.fnoSigCount.CALL = 0;
          return;
        }
        if(setupGate.advisory){
          addLog('fno','⚖ CALL execution softened — '+setupGate.reason+' | size x'+(setupGate.sizeMultiplier||1).toFixed(2));
        }
        // ═══════════════════════════════════════════════════════════
        
        if(HIGH_WR_MODE){
          var _callRangePct = (x.h && x.l && S.ltp) ? Math.abs((x.h - x.l) / S.ltp) * 100 : 0;
          if(_callRangePct >= 0.45 && (String(x.setupType||'').indexOf('TREND_CONT') === 0 || x.setupType === 'RSI_P1_EARLY')){
            addLog('fno','🚫 Entry blocked: impulse candle too large for chase');
            logSetupCandidate({side:'CALL', source:getCanonicalSetupType(x, callSrcFamily), status:'BLOCKED', category:'IMPULSE_CHASE', blockStage:'strategy', reason:'🚫 Entry blocked: impulse candle too large for chase', score:x.entryScoreCall||0, r9:x.r9, dayType:S.dayType||'--'});
            return;
          }
        }
        var _callBaseLots = S._dynMaxLots || cfg.lots || 1;
        if(setupGate.sizeMultiplier && setupGate.sizeMultiplier < 1){
          var _callReducedLots = Math.max(1, Math.floor(_callBaseLots * setupGate.sizeMultiplier));
          S._dynMaxLots = Math.min(_callBaseLots, _callReducedLots);
        }
        addLog('fno','◈ CALL BUY confirmed — '+callSrc+(x.r9 && x.r9 >= 65 && isBBCall?' [RSI:'+x.r9+' — OK for BB entry]':'')+(entryCheck.atrNote?' | ⚠ '+entryCheck.atrNote:'')+(setupGate.advisory?' | exec '+(setupGate.sizeMultiplier||1).toFixed(2)+'x':''));
        logTakenCandidate('CALL', setupType||S.fnoEntrySrc||callSrcFamily, x.entryScoreCall||0, x.r9, '◈ CALL BUY confirmed — '+callSrc+(setupGate.advisory?' | reduced-size execution':''));
        soundSignalCall();
        S._pendingEntryScore = x.entryScoreCall || 0;
        // Apply ATR-scaled lot count if economic filter reduced position size
        if(entryCheck.effLotsScaled && entryCheck.effLotsScaled < (S._dynMaxLots || cfg.lots || 1)){
          S._dynMaxLots = entryCheck.effLotsScaled;
        }
        clearSideReject('CALL');
        await execFnoOrd('CALL', x.r9);
      }
    }
  } else if(x.sig==='EXIT_CALL' && S.fnoPos && S.fnoPos.type==='CALL'){
    var callPnl = (getOpenPositionPremium() - S.fnoPos.entryPrice) * S.fnoPos.remainQty; // Fix #22
    // P2 FIX: On TREND_DAY/GAP_TREND_DAY, suppress pure RSI-retrace exits when the
    // index is still above VWAP and EMA is still bullish — RSI pulling back from 70+
    // is normal momentum breathing on a trend day, not a reversal signal.
    // Hard structural exits (BB SL, EMA cross, VWAP candle-close loss) always pass.
    var _exitHasStructure = x.reason && /(structure|VWAP lost|VWAP reclaimed|EMA|BB SL|BB Target|hard reversal)/i.test(x.reason);
    var _exitIsRsiOnly = x.reason && !_exitHasStructure && (
      x.reason.indexOf('RSI_P1 EXIT — RSI') === 0 ||
      x.reason.indexOf('RSI_P2 EXIT — RSI') === 0 ||
      x.reason.indexOf('TREND_CONT EXIT — RSI retrace') === 0 ||
      x.reason.indexOf('RSI≥65') === 0 ||
      x.reason.indexOf('Trailing 5pt') === 0
    );
    var _exitOnTrendDay = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY') && (S.dayConf || 0) >= 60;
    var _vwapVal = getIntradayVwap ? getIntradayVwap() : null;
    var _indexAboveVwap = _vwapVal && S.ltp > _vwapVal;
    var _suppressOkay = _exitIsRsiOnly && !S.fnoPos._provedTrade && !S.fnoPos._protectedTrade;
    if(_suppressOkay && _exitOnTrendDay && _indexAboveVwap && emaBull){
      addLog('warn','⚠ RSI EXIT suppressed [TREND_DAY '+S.dayConf+'%] — index ₹'+S.ltp.toFixed(0)+
             ' above VWAP ₹'+(_vwapVal||0).toFixed(0)+' + EMA bull. RSI retrace is momentum breathing, not reversal.'+
             ' | '+x.reason);
    } else {
      addLog('fno','◈ CALL EXIT — RSI: '+x.r9+' | P&L: ₹'+callPnl.toFixed(0)+' | '+x.reason);
      await exitFnoPosition(x.reason||'RSI EXIT');
    }
  } else if((x.sig==='PUT' || x.sig==='PUT_SMALL') && !S.fnoPos){
    S.pendingExecProfile = S.pendingExecProfile || ((x.sig==='PUT_SMALL') ? { size:0.35, label:'MICRO', action:'ENTER' } : null);
    var _entryConfPut = S.dayConf || 0;
    if(S.dayType === 'TREND_DAY' && _entryConfPut < 50){
      addLog('warn','⚠ PUT blocked — TREND_DAY confidence too low ('+_entryConfPut+'%)');
      return;
    }
    var isRsiCrossPut = x.reason && (x.reason.indexOf('[RSI]') > -1 || x.reason.indexOf('[RSI EARLY]') > -1);
    var isBBPut       = x.reason && (x.reason.indexOf('[BB]') > -1 || x.reason.indexOf('[BB SQUEEZE') > -1);
    // Day-type-aware RSI oversold gate — symmetric to CALL block above.
    var _rsiPutDayType = S.dayType || 'UNKNOWN';
    var _rsiPutBlock = (_rsiPutDayType === 'TREND_DAY' || _rsiPutDayType === 'GAP_TREND_DAY') ? 28
                     : (_rsiPutDayType === 'VOLATILE_EXPIRY_DAY') ? 32
                     : 35;
    var isTrendResumePut = /^TREND_CONT_PUT_RESUME/.test(S.fnoEntrySrc||'');
    if(x.r9 && x.r9 <= _rsiPutBlock && isRsiCrossPut && !isBBPut && !isTrendResumePut){
      var putExtremeReason = '⚠ PUT blocked — RSI '+x.r9.toFixed(1)+' ≤'+_rsiPutBlock+' on RSI-cross entry ['+_rsiPutDayType+']. Waiting for recovery above '+(Math.round(_rsiPutBlock)+10)+'.';
      addLog('warn',putExtremeReason);
      logSetupCandidate({side:'PUT', source:S.fnoEntrySrc||'', status:'BLOCKED', category:'RSI_EXTREME', blockStage:'strategy', reason:putExtremeReason, score:x.entryScorePut||0, r9:x.r9, dayType:S.dayType||'--'});
      S.fnoSigCount.PUT = 0;
      S.fnoEntrySrc = ''; // CF-3 fix: clear stale entry source
    } else {
      var putSrc = isBBPut ? (x.reason.indexOf('SQUEEZE') > -1 ? 'BB SQUEEZE BREAKOUT' : 'BB BREAKOUT') : 'RSI(9): '+x.r9+' dropped below 45';
      var putSrcFamily = isBBPut ? 'BB_PUT' : 'RSI_PUT';  // stable key — no RSI value
      var putInfra = getFnoEntryInfraStatus('PUT');
      if(!putInfra.ready){
        var putInfraReason = '⏳ PUT setup pending — '+putSrc+' but '+putInfra.reason+'. Waiting for option feed.';
        logSignalOncePerCandle('warn','ENTRY_INFRA_'+putSrcFamily,putInfraReason);
        logSetupCandidate({side:'PUT', source:S.fnoEntrySrc||putSrcFamily, status:'BLOCKED', category:'INFRA', blockStage:'execution', reason:putInfraReason, score:x.entryScorePut||0, r9:x.r9, dayType:S.dayType||'--'});
        if(!S._infraLock){
          S._infraLock = {
            side: 'PUT',
            lockedAt: Date.now(),
            r9: x.r9,
            emaBull: !!(x.e9 && x.e20 && x.e9 > x.e20),
            emaBear: !!(x.e9 && x.e20 && x.e9 < x.e20),
            score: x.entryScorePut || 0,
            src: S.fnoEntrySrc || putSrcFamily,
            maxAgeMs: 10 * 60 * 1000
          };
          addLog('fno', '🔒 Infra lock SET — PUT | RSI:'+x.r9.toFixed(1)+' | waiting for PE/CE feed');
        }
        if(!S._infraPendingSide) S._infraPendingSide = 'PUT';
      } else {
        S._infraPendingSide = null;
        
        // ═══════════════════════════════════════════════════════════
        // ECONOMIC FILTER — Check trade viability before entry
        // ═══════════════════════════════════════════════════════════
        var cfg = getFnoCfg();
        var putPremium = S.fnoPeLtp || 0;
        var setupQuality = x.entryScorePut || 0;
        var setupType = getCanonicalSetupType(x, putSrcFamily);
        var entryCheck = evaluateEntryViability('PUT', x, setupType, setupQuality, putPremium, cfg);

        if(!entryCheck.pass){
          logSetupCandidate({side:'PUT', source:S.fnoEntrySrc||putSrcFamily, status:'BLOCKED', category:entryCheck.category || 'ECONOMIC', blockStage:entryCheck.blockStage || 'strategy', reason:'⚠️ Entry viability BLOCKED PUT — ' + entryCheck.reason, score:setupQuality, r9:x.r9, dayType:S.dayType||'--'});
          var _entryPutKey = 'ENTRY_BLOCK_PUT_' + (S.candles.length||0) + '_' + (entryCheck.category || 'GEN');
          logSignalOncePerCandle('fno', _entryPutKey, '⚠️ Entry viability BLOCKED PUT — ' + entryCheck.reason + ' | Premium: ₹' + (S.fnoPeLtp||0).toFixed(0));
          S.fnoSigCount.PUT = 0;
          return;
        }
        var setupGate = evaluateExecutionSetupGate('PUT', x, setupType, setupQuality);
        if(!setupGate.pass){
          logSetupCandidate({side:'PUT', source:setupType||S.fnoEntrySrc||putSrcFamily, status:'BLOCKED', category:setupGate.category, blockStage:'strategy', reason:'⚠️ Entry policy BLOCKED PUT — ' + setupGate.reason, score:setupQuality, r9:x.r9, dayType:S.dayType||'--'});
          S.fnoSigCount.PUT = 0;
          return;
        }
        if(setupGate.advisory){
          addLog('fno','⚖ PUT execution softened — '+setupGate.reason+' | size x'+(setupGate.sizeMultiplier||1).toFixed(2));
        }
        // ═══════════════════════════════════════════════════════════
        
        if(HIGH_WR_MODE){
          var _putRangePct = (x.h && x.l && S.ltp) ? Math.abs((x.h - x.l) / S.ltp) * 100 : 0;
          if(_putRangePct >= 0.45 && (String(x.setupType||'').indexOf('TREND_CONT') === 0 || x.setupType === 'RSI_P1_EARLY')){
            addLog('fno','🚫 Entry blocked: impulse candle too large for chase');
            logSetupCandidate({side:'PUT', source:getCanonicalSetupType(x, putSrcFamily), status:'BLOCKED', category:'IMPULSE_CHASE', blockStage:'strategy', reason:'🚫 Entry blocked: impulse candle too large for chase', score:x.entryScorePut||0, r9:x.r9, dayType:S.dayType||'--'});
            return;
          }
        }
        var _putBaseLots = S._dynMaxLots || cfg.lots || 1;
        if(setupGate.sizeMultiplier && setupGate.sizeMultiplier < 1){
          var _putReducedLots = Math.max(1, Math.floor(_putBaseLots * setupGate.sizeMultiplier));
          S._dynMaxLots = Math.min(_putBaseLots, _putReducedLots);
        }
        addLog('fno','◈ PUT BUY confirmed — '+putSrc+(x.r9 && x.r9 <= 35 && isBBPut?' [RSI:'+x.r9+' — OK for BB entry]':'')+(entryCheck.atrNote?' | ⚠ '+entryCheck.atrNote:'')+(setupGate.advisory?' | exec '+(setupGate.sizeMultiplier||1).toFixed(2)+'x':''));
        logTakenCandidate('PUT', setupType||S.fnoEntrySrc||putSrcFamily, x.entryScorePut||0, x.r9, '◈ PUT BUY confirmed — '+putSrc+(setupGate.advisory?' | reduced-size execution':''));
        soundSignalPut();
        S._pendingEntryScore = x.entryScorePut || 0;
        // Apply ATR-scaled lot count if economic filter reduced position size
        if(entryCheck.effLotsScaled && entryCheck.effLotsScaled < (S._dynMaxLots || cfg.lots || 1)){
          S._dynMaxLots = entryCheck.effLotsScaled;
        }
        clearSideReject('PUT');
        await execFnoOrd('PUT', x.r9);
      }
    }
  } else if(x.sig==='EXIT_PUT' && S.fnoPos && S.fnoPos.type==='PUT'){
    var putPnl = (getOpenPositionPremium() - S.fnoPos.entryPrice) * S.fnoPos.remainQty; // Fix #22
    // P2 FIX (PUT mirror): On TREND_DAY/GAP_TREND_DAY where the trend is DOWN,
    // suppress pure RSI-recovery exits when index is still below VWAP and EMA
    // is still bearish — RSI bouncing from oversold is normal breathing on a bear
    // trend day, not a reversal. Hard structural exits always pass through.
    var _putExitHasStructure = x.reason && /(structure|VWAP lost|VWAP reclaimed|EMA|BB SL|BB Target|hard reversal)/i.test(x.reason);
    var _putExitIsRsiOnly = x.reason && !_putExitHasStructure && (
      x.reason.indexOf('RSI_P1 PUT EXIT — RSI') === 0 ||
      x.reason.indexOf('RSI_P2 PUT EXIT — RSI') === 0 ||
      x.reason.indexOf('TREND_CONT EXIT — RSI retrace') === 0 ||
      x.reason.indexOf('RSI>55') === 0 ||
      x.reason.indexOf('Trailing 5pt') === 0
    );
    var _putExitOnTrendDay = (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY') && (S.dayConf || 0) >= 60;
    var _putVwapVal = getIntradayVwap ? getIntradayVwap() : null;
    var _indexBelowVwap = _putVwapVal && S.ltp < _putVwapVal;
    var _putSuppressOkay = _putExitIsRsiOnly && !S.fnoPos._provedTrade && !S.fnoPos._protectedTrade;
    if(_putSuppressOkay && _putExitOnTrendDay && _indexBelowVwap && emaBear){
      addLog('warn','⚠ RSI PUT EXIT suppressed [TREND_DAY '+S.dayConf+'%] — index ₹'+S.ltp.toFixed(0)+
             ' below VWAP ₹'+(_putVwapVal||0).toFixed(0)+' + EMA bear. RSI bounce is momentum breathing, not reversal.'+
             ' | '+x.reason);
    } else {
      addLog('fno','◈ PUT EXIT — RSI: '+x.r9+' | P&L: ₹'+putPnl.toFixed(0)+' | '+x.reason);
      await exitFnoPosition(x.reason||'RSI EXIT >55');
    }
  }
}

function updateFnoStatusBadge(txt,cls){
  var el=document.getElementById('ebadge');
  if(S.running){el.textContent=txt;el.className='ib '+(cls||'ifno');}
}

// ═══════════════════════════════════════════════════════════════
// ORDER EXECUTION — CASH
// ═══════════════════════════════════════════════════════════════
async function execCashOrd(txn,qty,reason){
  var ltp=S.ltp,cfg=getCfg();
  addLog(txn.toLowerCase(),txn+' '+qty+' × '+S.sym+' @ ₹'+ltp.toFixed(2)+' ['+reason+']');
  var oid='DEMO-'+Math.random().toString(36).slice(2,10).toUpperCase(),st='COMPLETE';
  if(!S.isDemo){
    try{
      var r=await fetchWithTimeout('/api/v1/order/create',{method:'POST',headers:{'Authorization':'Bearer '+S.token,'Content-Type':'application/json','Accept':'application/json','X-API-VERSION':'1.0'},
        body:JSON.stringify({trading_symbol:S.sym,quantity:qty,price:0,validity:'DAY',exchange:S.exch,segment:'CASH',product:cfg.prod,order_type:'MARKET',transaction_type:txn,order_reference_id:'AG'+Date.now()})}, 15000);
      var d=await r.json();
      if(d&&d.payload&&d.payload.groww_order_id){oid=d.payload.groww_order_id;st=d.payload.order_status||'OPEN';}
      else throw new Error((d&&d.error&&d.error.message)||(d&&d.message)||'Order failed');
    }catch(e){addLog('err','CASH order error: '+e.message);toast('err','Order failed: '+e.message);return;}
  }
  var pnl=null;
  if(txn==='BUY'){S.pos=qty;S.entry=ltp;var av=atr(S.prices,14)||ltp*0.01;armSL(ltp,av);toast('buy','▲ BUY '+qty+' '+S.sym+' @ ₹'+ltp.toFixed(2)+(S.slPrice>0?' SL:₹'+S.slPrice.toFixed(2):''));}
  else{pnl=(ltp-S.entry)*S.pos;S.realPnl+=pnl;S.trades++;if(pnl>0)S.wins++;else S.losses++;toast('sell','▼ SELL ₹'+ltp.toFixed(2)+' P&L ₹'+pnl.toFixed(2));S.pos=0;S.entry=0;disarmSL();}
  S.orders.unshift({time:ts(),sym:S.sym,type:txn,qty:qty,price:ltp,seg:'CASH',st:st,id:oid,pnl:pnl});
  renderOrders();renderPnl();
}

// ═══════════════════════════════════════════════════════════════
// ORDER EXECUTION — F&O
// ═══════════════════════════════════════════════════════════════
function getSessionPerformanceProfile(){
  var j = Array.isArray(S.journal) ? S.journal : [];
  var net = 0, gross = 0, wins = 0, losses = 0, streak = 0, streakType = '', peak = 0, maxDD = 0;
  for(var i=0;i<j.length;i++){
    var t = j[i] || {};
    var pnl = Number.isFinite(+t.estNetPnL) ? +t.estNetPnL : (+t.pnl || 0);
    net += pnl;
    gross += (+t.pnl || 0);
    if(pnl > 0){
      wins++;
      streak = streakType === 'WIN' ? streak + 1 : 1;
      streakType = 'WIN';
    } else if(pnl < 0){
      losses++;
      streak = streakType === 'LOSS' ? streak + 1 : 1;
      streakType = 'LOSS';
    }
    if(net > peak) peak = net;
    var dd = peak - net;
    if(dd > maxDD) maxDD = dd;
  }
  return { net: net, gross: gross, wins: wins, losses: losses, streak: streak, streakType: streakType, maxDD: maxDD, trades: j.length };
}

function getSessionAggressionProfile(cfg){
  var p = getSessionPerformanceProfile();
  var riskBudget = ((cfg && cfg.cap) ? cfg.cap : 0) * (((cfg && cfg.riskPct) ? cfg.riskPct : 1) / 100);
  if(!riskBudget || riskBudget <= 0) riskBudget = 1;
  var mult = 1.0, label = 'NEUTRAL', why = 'flat';
  if(p.streakType === 'LOSS' && p.streak >= 3){
    mult = 0.65; label = 'DEFENSIVE'; why = '3L streak';
  } else if(p.net <= -1.5 * riskBudget || (p.streakType === 'LOSS' && p.streak >= 2)){
    mult = 0.75; label = 'DEFENSIVE'; why = 'drawdown';
  } else if(p.net <= -0.75 * riskBudget){
    mult = 0.85; label = 'CAUTIOUS'; why = 'soft drawdown';
  } else if(p.net >= 3.0 * riskBudget && p.streakType !== 'LOSS'){
    if((S.dayType || '') === 'STRONG_TREND'){
      mult = 1.25; label = 'AGGRESSIVE'; why = 'strong trend + strong session pnl';
    } else {
      mult = 1.15; label = 'AGGRESSIVE'; why = 'strong session pnl';
    }
  } else if(p.net >= 1.5 * riskBudget && p.streakType !== 'LOSS'){
    mult = 1.08; label = 'POSITIVE'; why = 'session pnl positive';
  }
  return { mult: mult, label: label, why: why, sessionNet: p.net, riskBudget: riskBudget, streak: p.streak, streakType: p.streakType, maxDD: p.maxDD, trades: p.trades };
}

function estimateEntryProbability(optType){
  var score = +S._pendingEntryScore || 0;
  var src = (getPendingEntryContext() && getPendingEntryContext().setupType) || getLiveSignalSource() || '';
  var dayType = S.dayType || '';
  var tier = S._entryTier || '';
  var p = 0.50;

  if(score >= 9) p += 0.16;
  else if(score >= 7) p += 0.11;
  else if(score >= 5) p += 0.07;
  else if(score >= 3) p += 0.03;
  else p -= 0.04;

  if(dayType === 'STRONG_TREND') p += 0.08;
  else if(dayType === 'GAP_TREND_DAY') p += 0.07;
  else if(dayType === 'TREND_DAY') p += 0.05;
  else if(dayType === 'CHOPPY_DAY' || dayType === 'SIDEWAYS_DAY' || dayType === 'RANGE_BOUND') p -= 0.08;
  else if(dayType === 'FAKE_BREAKOUT_DAY') p -= 0.10;

  if(tier === 'PREMIUM') p += 0.05;
  else if(tier === 'STANDARD') p += 0.02;
  else if(tier === 'AGGRESSIVE') p -= 0.01;
  else if(tier === 'BASE_REENTRY') p -= 0.02;
  else if(tier === 'BASE') p -= 0.04;

  if(src.indexOf('TREND_CONT') === 0){
    p += (dayType === 'TREND_DAY' || dayType === 'GAP_TREND_DAY' || dayType === 'STRONG_TREND') ? 0.03 : -0.03;
  } else if(src.indexOf('BB_SQ') === 0){
    p += 0.04;
  } else if(src.indexOf('RSI_P1') === 0){
    p += 0.03;
  } else if(src.indexOf('RSI_ROCKET') === 0){
    p += 0.01;
  }

  if(optType === 'CALL' && score < 3 && (dayType === 'CHOPPY_DAY' || dayType === 'SIDEWAYS_DAY')) p -= 0.03;
  if(optType === 'PUT'  && score < 3 && (dayType === 'CHOPPY_DAY' || dayType === 'SIDEWAYS_DAY')) p -= 0.03;

  p = Math.max(0.35, Math.min(0.78, p));
  return p;
}

function getEdgeLotMultiplier(prob){
  if(prob >= 0.68) return 1.25;
  if(prob >= 0.62) return 1.08;
  if(prob >= 0.56) return 0.97;
  if(prob >= 0.50) return 0.88;
  if(prob >= 0.45) return 0.78;
  return 0.68;
}



function getTimeOfDayAggressionProfile(){
  var h = 0, m = 0;
  try{
    var now = getIST();
    h = now.getUTCHours(); m = now.getUTCMinutes();
  }catch(_){
    var d = getIST(); h = d.getUTCHours(); m = d.getUTCMinutes();
  }
  var mins = h * 60 + m;
  var label = 'MID', mult = 1.00, rrBias = 1.00, why = 'regular';
  if(mins < 9*60 + 25){
    label = 'OPEN_GUARD'; mult = 0.70; rrBias = 1.10; why = 'open volatility guard';
  } else if(mins < 10*60 + 5){
    label = 'OPEN'; mult = 0.90; rrBias = 1.05; why = 'early session noise';
  } else if(mins < 12*60 + 30){
    label = 'MID'; mult = 1.00; rrBias = 1.00; why = 'best liquidity window';
  } else if(mins < 14*60 + 45){
    label = 'LUNCH'; mult = 0.86; rrBias = 1.08; why = 'midday drift';
  } else if(mins < 15*60 + 10){
    label = 'CLOSE'; mult = 0.96; rrBias = 0.98; why = 'closing momentum';
  } else {
    label = 'LATE'; mult = 0.78; rrBias = 0.95; why = 'late session';
  }
  return { label: label, mult: mult, rrBias: rrBias, why: why, minutes: mins };
}

function getRecentVolatilityProfile(){
  var arr = Array.isArray(S.candles) ? S.candles.concat(S.candleCur ? [S.candleCur] : []) : [];
  var n = Math.min(12, arr.length);
  if(!n) return { atrPct: 0, volState: 'UNKNOWN', stopMult: 1.00, rrBias: 1.00, rangePct: 0 };
  var trs = [], closes = [];
  for(var i = arr.length - n; i < arr.length; i++){
    var c = arr[i] || {};
    var hi = +c.h || +c.high || 0;
    var lo = +c.l || +c.low || 0;
    var cl = +c.c || +c.close || 0;
    var prev = i > 0 ? (+(arr[i-1].c || arr[i-1].close) || cl) : cl;
    var tr = Math.max(hi - lo, Math.abs(hi - prev), Math.abs(lo - prev));
    if(Number.isFinite(tr)) trs.push(tr);
    if(Number.isFinite(cl)) closes.push(cl);
  }
  var avgTr = trs.length ? (trs.reduce(function(a,b){return a+b;},0) / trs.length) : 0;
  var avgClose = closes.length ? (closes.reduce(function(a,b){return a+b;},0) / closes.length) : (S.ltp || 1);
  var atrPct = avgClose > 0 ? (avgTr / avgClose) * 100 : 0;
  var rangePct = atrPct;
  if(atrPct >= 0.95) return { atrPct: atrPct, volState: 'HIGH', stopMult: 1.15, rrBias: 1.08, rangePct: rangePct };
  if(atrPct <= 0.35) return { atrPct: atrPct, volState: 'LOW', stopMult: 0.92, rrBias: 0.96, rangePct: rangePct };
  return { atrPct: atrPct, volState: 'NORMAL', stopMult: 1.00, rrBias: 1.00, rangePct: rangePct };
}

function getDynamicTargetProfile(entryProb, todProfile, volProfile){
  var p = Number(entryProb || 0.50);
  var rrBias = (todProfile && todProfile.rrBias ? todProfile.rrBias : 1.0) * (volProfile && volProfile.rrBias ? volProfile.rrBias : 1.0);

  var be = 0.50, partial = 1.00, runner = 2.00;
  if(p >= 0.68){
    be = 0.60; partial = 1.20; runner = 2.30;
    if(todProfile && todProfile.label === 'MID') runner = 2.60;
  } else if(p >= 0.60){
    be = 0.55; partial = 1.10; runner = 2.15;
  } else if(p <= 0.45){
    be = 0.45; partial = 0.90; runner = 1.80;
  }

  be = +(be * rrBias).toFixed(2);
  partial = +(partial * rrBias).toFixed(2);
  runner = +(runner * rrBias).toFixed(2);

  // Guardrails
  be = Math.max(0.40, Math.min(0.70, be));
  partial = Math.max(0.85, Math.min(1.30, partial));
  runner = Math.max(1.70, Math.min(2.50, runner));

  return { beR: be, partialR: partial, runnerR: runner, rrBias: +rrBias.toFixed(2) };
}

function applySetupTargetProfile(dynTarget, entrySrc){
  var out = Object.assign({}, dynTarget || {});
  var src = String(entrySrc || '');

  if(src.indexOf('RANGE_REV_') === 0 || src.indexOf('RANGE_REVERSION') === 0){
    out.beR = 0.35;
    out.partialR = 0.70;
    out.runnerR = 1.00;
    out.rrBias = +(out.rrBias || 1.0).toFixed(2);
  }

  return out;
}

function getAdaptiveRunnerPlan(pos){
  pos = pos || S.fnoPos || {};
  var intel = pos.positionIntel || {};
  var dyn = pos._dynamicTarget || {};
  var vol = pos._volProfile || getRecentVolatilityProfile();
  var dayType = S.dayType || '';
  var dayConf = +(S.dayConf || intel.dayConf || 0);
  var setup = pos.setupType || '';
  var runnerR = +(dyn.runnerR || 2.0);
  var partialR = +(dyn.partialR || 1.0);
  var trailBaseR = Math.max(partialR + 0.08, +(runnerR * 0.72).toFixed(2));

  var activationMult = 1.00;
  var gapMult = 1.00;
  var reasons = [];
  function bump(label, a, g){
    if(a) activationMult += a;
    if(g) gapMult += g;
    reasons.push(label);
  }

  if(intel.profile === 'RANGE_SCALP'){
    bump('rangeScalp', -0.22, -0.24);
  } else if((dayType === 'TREND_DAY' || dayType === 'GAP_TREND_DAY') && dayConf >= 75){
    bump('trendStrong', 0.12, 0.12);
  } else if(dayType === 'SIDEWAYS_DAY'){
    bump('sideways', -0.08, -0.10);
  }

  if(intel.profile === 'RUNNER'){
    bump('profileRunner', 0.10, 0.10);
  } else if(intel.profile === 'DEFENSIVE'){
    bump('profileDef', -0.10, -0.12);
  }

  if(vol && vol.volState === 'HIGH'){
    bump('highVol', 0.08, 0.15);
  } else if(vol && vol.volState === 'LOW'){
    bump('lowVol', -0.05, -0.08);
  }

  if(pos._premExtended && intel.profile !== 'RANGE_SCALP'){
    bump('premExtended', 0.10, 0.06);
  }
  if((pos._protectedTrade || pos._runnerMode) && intel.profile !== 'RANGE_SCALP'){
    bump('protected', 0.04, 0.08);
  }

  if(setup.indexOf('BB_') === 0){
    bump('bbTight', -0.04, -0.05);
  } else if((setup.indexOf('TREND_CONT_') === 0 || setup.indexOf('RSI_P1') === 0) && intel.profile !== 'RANGE_SCALP'){
    bump('trendSetup', 0.04, 0.05);
  }

  activationMult = Math.max(0.72, Math.min(1.45, +activationMult.toFixed(2)));
  gapMult = Math.max(0.60, Math.min(1.40, +gapMult.toFixed(2)));

  return {
    partialR: partialR,
    trailBaseR: trailBaseR,
    activationMult: activationMult,
    gapMult: gapMult,
    trailTriggerR: +(trailBaseR * activationMult).toFixed(2),
    label: reasons.join('|') || 'base'
  };
}


function getMinExecutableLotCheck(ctx){
  ctx = ctx || {};
  var lotSize = +(ctx.lotSize || 0);
  var riskBudget = +(ctx.riskBudget || 0);
  var atrStopPts = +(ctx.atrStopPts || 0);
  var premStopPts = +(ctx.premStopPts || 0);

  var atrNeed = (lotSize > 0 && atrStopPts > 0) ? +(atrStopPts * lotSize).toFixed(0) : Infinity;
  var premNeed = (lotSize > 0 && premStopPts > 0) ? +(premStopPts * lotSize).toFixed(0) : Infinity;
  var minNeed = Math.min(atrNeed, premNeed);

  if(!(lotSize > 0) || !(riskBudget > 0) || !isFinite(minNeed)){
    return {
      ok: false,
      blocker: 'CAPITAL_CHECK_INVALID',
      minRiskNeeded: isFinite(minNeed) ? minNeed : 0,
      atrNeed: isFinite(atrNeed) ? atrNeed : 0,
      premNeed: isFinite(premNeed) ? premNeed : 0,
      riskBudget: +riskBudget.toFixed(0)
    };
  }

  return {
    ok: riskBudget >= minNeed,
    blocker: riskBudget >= minNeed ? '' : 'CAPITAL_INSUFFICIENT_MIN_LOT',
    minRiskNeeded: +minNeed.toFixed(0),
    atrNeed: isFinite(atrNeed) ? atrNeed : 0,
    premNeed: isFinite(premNeed) ? premNeed : 0,
    riskBudget: +riskBudget.toFixed(0)
  };
}

function logCapitalSkipCandidate(side, source, score, r9, detail){
  logSetupCandidate({
    side: side,
    source: source || '',
    status: 'BLOCKED',
    category: 'CAPITAL',
    blockStage: 'execution',
    reason: detail,
    score: score || 0,
    r9: r9,
    dayType: S.dayType || '--'
  });
}


async function execFnoOrd(optType, entryRsi){
  var entryCtx   = getExecutionEntryContext(optType, entryRsi);
  // optType: 'CALL' or 'PUT'
  if(S.fnoPos){addLog('warn','Already holding F&O position — max 1 allowed');return;}
  if(!S.fnoCeSym||!S.fnoPeSym){addLog('err','Option symbols not ready — wait for price feed');return;}

  // Expiry day guard: block live orders when index is in weekly expiry today.
  // Demo/paper trading (S.isDemo) is allowed for analysis — no real money at risk.
  var isLive = S.token && S.token !== 'DEMO' && !S.isDemo;
  if(S._expiryDayBlock && isLive){
    addLog('warn','⛔ LIVE ORDER BLOCKED — '+S.index+' expires today. Extreme gamma risk.');
    addLog('warn','   Switch to BANKNIFTY or wait until tomorrow to trade '+S.index+' options.');
    toast('warn','⛔ '+S.index+' expiry today — live order blocked');
    return;
  }

  var sym     = optType==='CALL'?S.fnoCeSym:S.fnoPeSym;
  var premium = optType==='CALL'?S.fnoCeLtp:S.fnoPeLtp;
  var cfg     = getEffectiveRiskSettings();  // day-type aware — may have reduced risk/lots
  var lot     = S.fnoLot||IDX[S.index].lot;

  // ── PREMIUM SANITY CHECKS ────────────────────────────────────
  // Guard 1 — Floor ₹20: below this the option is deep OTM.
  //   Bid-ask spread alone (₹2–5) is 10–25% of premium → slippage destroys edge.
  //   Delta near zero → index move barely affects premium.
  if(!premium || premium < 20){
    addLog('warn','⛔ ENTRY BLOCKED — premium ₹'+(premium||0).toFixed(0)+
           ' < ₹20 floor. Option too cheap / deep OTM — spread risk too high.');
    toast('warn','⛔ Premium ₹'+(premium||0).toFixed(0)+' < ₹20 — skipped');
    S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0}; // reset confirm count
    return;
  }

  // Guard 2 — Ratio ceiling 3% of index: above this IV is extreme.
  //   ATM premium > 3% of index means VIX is very high or expiry is weeks away.
  //   Lot sizing already handles cost, but entering with huge premium raises
  //   absolute loss risk beyond what the 20% SL percentage captures.
  //   Example: NIFTY 23,000 → ceiling = ₹690. NIFTY 25,000 → ceiling = ₹750.
  var premiumCeiling = S.ltp > 0 ? +(S.ltp * 0.03).toFixed(0) : 999;
  if(premium > premiumCeiling){
    addLog('warn','⛔ ENTRY BLOCKED — premium ₹'+premium.toFixed(0)+
           ' > '+premiumCeiling+' (3% of index ₹'+S.ltp.toFixed(0)+')'+
           ' — IV extreme or far expiry. Wait for IV to settle.');
    toast('warn','⛔ Premium ₹'+premium.toFixed(0)+' > 3% of index — skipped');
    S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
    return;
  }

  // Guard 3 — Strike drift: strategy-aware strike preference.
  //
  //   The locked strike (S.fnoStrike) was set when setupFno() last ran.
  //   If the index has moved since then, the locked strike may now be OTM.
  //
  //   RSI_P1 / BB_SQ / unknown → ATM ONLY (drift must be 0). Block on any drift.
  //
  //   RSI_P2 / BB_NRM → tiered drift tolerance:
  //     drift = 0            → full lots (ATM)
  //     drift = 1 interval   → full lots (ATM ± 1, already allowed)
  //     drift = 2 intervals  → ALLOW but reduce lots by 50% (OTM penalty)
  //     drift > 2 intervals  → BLOCK (too far, delta too low)
  //
  //   The 50% lot reduction at 2-interval drift compensates for:
  //     • Lower delta (~0.25 vs ~0.50 at ATM) → index move translates to less premium move
  //     • Wider effective spread at more OTM strikes
  //     • Higher chance of expiring worthless if move is modest
  //
  var driftLotPenalty = 0;  // 0 = no reduction, 0.5 = half lots — read by lot sizing below

  if(S.fnoStrike > 0 && S.ltp > 0){
    var idxCfgE   = IDX[S.index] || IDX.NIFTY;
    var interval  = idxCfgE.strike_interval;
    var trueATM   = Math.round(S.ltp / interval) * interval;
    var drift     = Math.abs(S.fnoStrike - trueATM);
    var driftIntervals = drift > 0 ? Math.round(drift / interval) : 0;

    var src       = entryCtx.setupType || getLiveSignalSource() || '';
    // isTrendITM: flag for ITM-1 drift eligibility on trend days.
    // RSI_P1_EARLY and RSI_P1 both qualify, but with different size/score tiers.
    // RSI_P1 requires tighter conditions than RSI_P1_EARLY (see tier logic below).
    var isTrendITM = (src === 'RSI_P1_EARLY' || src === 'RSI_P1' || src === 'RSI_PULLBACK_CALL_EARLY' || src === 'RSI_BOUNCE_PUT_EARLY' || src === 'RSI_PULLBACK_CALL' || src === 'RSI_BOUNCE_PUT') &&
                     (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
    var atmOnly   = (src === 'RSI_ROCKET' || src === 'RSI_P1' || src === 'RSI_P1_EARLY' || src === 'RSI_PULLBACK_CALL' || src === 'RSI_PULLBACK_CALL_EARLY' || src === 'RSI_BOUNCE_PUT' || src === 'RSI_BOUNCE_PUT_EARLY' || src === 'RSI_REVERSAL_CALL' || src === 'RSI_REVERSAL_PUT' || src === 'BB_SQ' || src === 'BB_PRE' || src === 'BB_NRM_NDH' || src === 'BB_NRM_NDL' || src === '')
                    && !isTrendITM;  // carve out RSI_P1 + RSI_P1_EARLY on trend days

    var isOTM = (optType === 'CALL') ? (S.fnoStrike > trueATM) : (S.fnoStrike < trueATM);
    var isITM = (optType === 'CALL') ? (S.fnoStrike < trueATM) : (S.fnoStrike > trueATM);

    var strikeBlocked = false;
    var strikeBlockReason = '';

    if(atmOnly && drift > 0){
      // RSI_P1 / BB_SQ / unknown — ATM only, any drift blocks
      strikeBlocked = true;
      strikeBlockReason = src+' entry requires ATM ₹'+trueATM+
                          ' — locked strike ₹'+S.fnoStrike+' (drift '+drift+'pts = '+
                          driftIntervals+' interval'+( driftIntervals!==1?'s':'')+')'+
                          ' — waiting for strike to refresh to ATM.';

    } else if(isTrendITM && driftIntervals === 1){
      // ITM-1 drift on TREND/GAP_TREND — applies to RSI_P1 and RSI_P1_EARLY.
      // OTM drift always blocked — lower delta, wrong direction for trend continuation.
      if(isOTM){
        strikeBlocked = true;
        strikeBlockReason = src+' trend drift — OTM drift not allowed'+
                            ' | Strike ₹'+S.fnoStrike+' is 1 interval OTM vs ATM ₹'+trueATM+
                            ' | ITM drift only on trend days (higher delta, tighter spread)';
      } else {
        // ITM-1 — tiered spread gate with tiered size reduction.
        //
        // ── Spread tiers ──────────────────────────────────────────────────────
        //   Tier 1 — Ideal   : spreadPct ≤ 0.5%
        //     RSI_P1_EARLY   → no extra penalty (already halved by isEarlyEntry)
        //     RSI_P1         → 75–80% of normal lots (driftLotPenalty = 0.22)
        //     Rationale: best fill quality, clean continuation, safe to enter
        //
        //   Tier 2 — Acceptable: 0.5% < spreadPct ≤ 0.8%
        //     RSI_P1_EARLY   → additional 30% reduction on top of early-entry halving
        //                      (net ≈ 35% of full size)
        //     RSI_P1         → 60–65% of normal lots (driftLotPenalty = 0.38)
        //     Rationale: usable but edge is thinner — size down, require stronger score
        //
        //   Tier 3 — Reject  : spreadPct > 0.8%
        //     Block entirely — fill cost destroys ITM-1 edge
        //
        // ── Premium jump gate ─────────────────────────────────────────────────
        //   If the premium has jumped abnormally since last seen (Guard 5d threshold),
        //   block the ITM-1 entry regardless of tier. Chasing a jumped premium into
        //   an already-drifted strike compounds execution risk.
        //
        var teBid = optType === 'CALL' ? S.fnoCeBid : S.fnoPeBid;
        var teAsk = optType === 'CALL' ? S.fnoCeAsk : S.fnoPeAsk;
        var teCfgI = getFnoCfg();

        // Premium jump check — inline, same method as Guard 5d
        var teLastSeen = optType === 'CALL' ? S._ceLastSeenPremium : S._peLastSeenPremium;
        var tePremNow  = optType === 'CALL' ? S.fnoCeLtp : S.fnoPeLtp;
        var tePremJump = (teLastSeen > 0 && tePremNow > 0)
          ? Math.abs(tePremNow - teLastSeen) / teLastSeen * 100
          : 0;
        var tePremJumpOk = tePremJump < teCfgI.maxEntryPremiumJumpPct;

        if(!tePremJumpOk){
          strikeBlocked = true;
          strikeBlockReason = src+' ITM-1 drift blocked — premium jumped '+tePremJump.toFixed(1)+
                              '% (limit '+teCfgI.maxEntryPremiumJumpPct+'%)'+
                              ' | Chasing jumped premium into drifted strike ['+S.dayType+']';

        } else if(teBid <= 0 || teAsk <= 0){
          // No bid/ask data — allow with warning, Guard 5 will catch at fill
          addLog('warn','⚠ '+src+' ITM-1 trend drift — spread data unavailable'+
                 ' | Strike ₹'+S.fnoStrike+' (ATM ₹'+trueATM+') | '+S.dayType);

        } else {
          var teMid   = (teBid + teAsk) / 2;
          var teSpPct = (teAsk - teBid) / teMid * 100;

          if(teSpPct <= 0.5){
            // ── Tier 1: Ideal — ≤ 0.5% spread ──────────────────────────────
            if(src === 'RSI_P1_EARLY'){
              driftLotPenalty = 0;   // half-lots already applied by isEarlyEntry
            } else {
              driftLotPenalty = 0.22;  // RSI_P1: ~78% of normal lots
            }
            addLog('fno','⚡ ITM-1 DRIFT [T1 IDEAL] '+src+' | spread '+teSpPct.toFixed(2)+
                   '% ≤ 0.5% | Strike ₹'+S.fnoStrike+' (ATM ₹'+trueATM+')'+
                   ' | '+S.dayType+' | penalty: '+(driftLotPenalty*100).toFixed(0)+'%');

          } else if(teSpPct <= 0.8){
            // ── Tier 2: Acceptable — 0.5–0.8% spread ────────────────────────
            if(src === 'RSI_P1_EARLY'){
              // RSI_P1_EARLY at T2 spread: block entirely.
              // ~17% effective size (halved + 65% penalty) is below any useful threshold —
              // noise dominates, commissions matter, position contributes nothing.
              // RSI_P1_EARLY is already the lowest-conviction path; T2 spread makes it
              // indefensible. Wait for spread to improve to T1 (≤ 0.5%) or use ATM.
              strikeBlocked = true;
              strikeBlockReason = src+' ITM-1 drift blocked at T2 spread '+teSpPct.toFixed(2)+
                                  '% (0.5–0.8%) — RSI_P1_EARLY + acceptable spread = too small'+
                                  ' to be useful after halving | Require T1 spread ≤ 0.5% or ATM'+
                                  ' | Strike ₹'+S.fnoStrike+' (ATM ₹'+trueATM+') ['+S.dayType+']';
            } else {
              // RSI_P1 at T2 spread: allow at 62% of normal
              driftLotPenalty = 0.38;  // RSI_P1: ~62% of normal lots
              addLog('warn','⚡ ITM-1 DRIFT [T2 ACCEPTABLE] '+src+' | spread '+teSpPct.toFixed(2)+
                     '% (0.5–0.8%) | Strike ₹'+S.fnoStrike+' (ATM ₹'+trueATM+')'+
                     ' | '+S.dayType+' | penalty: 38% → ~62% of normal');
            }

          } else {
            // ── Tier 3: Reject — > 0.8% spread ──────────────────────────────
            strikeBlocked = true;
            strikeBlockReason = src+' ITM-1 trend drift rejected — spread '+teSpPct.toFixed(2)+
                                '% > 0.8% Tier 3 limit'+
                                ' | Strike ₹'+S.fnoStrike+' (ATM ₹'+trueATM+')'+
                                ' | Fill cost destroys ITM-1 edge ['+S.dayType+']';
          }
        }
      }

    } else if(isTrendITM && driftIntervals > 1){
      strikeBlocked = true;
      strikeBlockReason = src+' trend entry: max 1-interval ITM drift allowed ('+
                          driftIntervals+' intervals = '+drift+'pts). ATM ₹'+trueATM+
                          ', locked ₹'+S.fnoStrike;

    } else if(!atmOnly){
      // RSI_P2 / BB_NRM — tiered drift tolerance
      if(driftIntervals === 0){
        // At ATM — full lots, no penalty
        driftLotPenalty = 0;
      } else if(driftIntervals === 1){
        // 1 interval — already allowed, full lots
        driftLotPenalty = 0;
        // Extra check: ITM deeper than 1 interval was blocked before — keep that
        if(isITM && drift > interval){
          strikeBlocked = true;
          strikeBlockReason = src+' entry: strike ₹'+S.fnoStrike+' is '+
                              driftIntervals+' intervals ITM (too deep).';
        }
      } else if(driftIntervals === 2){
        // 2 intervals — allow with 50% lot reduction
        driftLotPenalty = 0.5;
        addLog('warn','⚠ Strike drift 2 intervals ('+drift+'pts) — entering with 50% lots penalty.'+
               ' Strike ₹'+S.fnoStrike+' | ATM ₹'+trueATM+' | '+src);
        toast('warn','⚠ 2-interval drift — half lots');
      } else {
        // > 2 intervals — block
        strikeBlocked = true;
        strikeBlockReason = src+' entry: drift '+driftIntervals+' intervals ('+drift+'pts)'+
                            ' exceeds 2-interval limit. ATM ₹'+trueATM+
                            ', locked ₹'+S.fnoStrike+'.';
      }
    }

    if(strikeBlocked){
      addLog('warn','⛔ ENTRY BLOCKED — strike preference: '+strikeBlockReason);
      toast('warn','⛔ Strike ₹'+S.fnoStrike+' not suitable for '+src+' entry');
      S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
      return;
    }

    // Log strike mode for transparency
    var strikeModeLabel = driftIntervals === 0 ? 'ATM ₹'+trueATM :
                          (isTrendITM && driftIntervals === 1 && !isOTM) ? 'TREND ITM-1 ₹'+S.fnoStrike+' (ATM=₹'+trueATM+') ['+src+']' :
                          driftIntervals === 1 ? (isOTM ? '1 OTM' : '1 ITM')+' ₹'+S.fnoStrike+' (ATM=₹'+trueATM+')' :
                                                 '2 intervals OTM ₹'+S.fnoStrike+' (ATM=₹'+trueATM+') — half lots';
    addLog('fno','✅ Strike check ['+src+']: '+strikeModeLabel+(driftLotPenalty>0?' ⚠ lot penalty -50%':''));
  }

  // Guard 4 — Tick activity (liquidity proxy): option LTP must have changed
  //   at least 3 times in the last 10 price fetches (30 seconds).
  //   If the option price has been completely static while the index is moving,
  //   the option is illiquid — wide effective spread, stale quotes, price impact risk.
  //   Note: only enforced in LIVE mode (token is real). In demo, LTP is simulated
  //   and tick counts are unreliable.
  var hasRealTokenE = S.token && S.token !== 'DEMO';
  if(hasRealTokenE && !S.isDemo){
    var tickCount = optType === 'CALL' ? S._ceTicks : S._peTicks;
    var fetchCount= optType === 'CALL' ? S._ceFetchCount : S._peFetchCount;
    // Only check if we have a full 10-fetch window of data
    if(fetchCount >= 10 && tickCount < 3){
      addLog('warn','⛔ ENTRY BLOCKED — low tick activity on '+optType+
             ' option: only '+tickCount+' price changes in last '+fetchCount+' fetches ('+
             (fetchCount*3)+'s). Option appears illiquid — possible wide spread or stale quote.');
      toast('warn','⛔ '+optType+' option illiquid ('+tickCount+'/10 ticks) — skipped');
      S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
      return;
    }
  }

  // ── Guard 5 — Spread / slippage quality ─────────────────────────────────────
  //   Tick activity (Guard 4) tells us the option is moving, but it does NOT
  //   prevent entering at a terrible bid-ask spread or when the premium has
  //   already jumped since the signal fired.  This guard directly attacks that.
  //
  //   Three checks — all live-mode only, all configurable:
  //
  //   5a. Bid/ask present check — if the API returned bid/ask fields we MUST
  //       have them; missing in live mode = stale/broken quote → block.
  //
  //   5b. Spread % — (ask − bid) / mid × 100 > cfg.maxSpreadPct (default 1.2%)
  //       Catches wide-spread illiquid options even when LTP looks reasonable.
  //       Floor for maxSpreadPts prevents false positives on tiny deep-OTM premiums.
  //
  //   5c. Relative slippage — spread > premium × cfg.maxSlipPct (default 1.5%)
  //       Relative guard: scales with premium size so ₹5 and ₹200 options are
  //       held to the same proportional cost standard.
  //       Uses Math.max(cfg.maxSpreadPts, ...) as absolute floor so that
  //       deep-OTM options with premium < ₹20 don't always fail this check.
  //
  //   5d. Premium jump — |live premium − lastSeenPremium| / lastSeenPremium > 
  //       cfg.maxEntryPremiumJumpPct (default 2%)
  //       The signal may have fired 1–3 seconds ago. If the premium has moved
  //       >2% since then, the fill will be at a materially different price than
  //       what the signal logic saw — block and wait for next tick.
  //
  //   All three checks are LIVE mode only — in demo, bid/ask are not simulated
  //   and lastSeenPremium updates synchronously so the jump check is meaningless.
  if(hasRealTokenE && !S.isDemo){
    var bid  = optType === 'CALL' ? S.fnoCeBid : S.fnoPeBid;
    var ask  = optType === 'CALL' ? S.fnoCeAsk : S.fnoPeAsk;
    var lastSeen = S._entrySignalSnapshot[optType] || (optType === 'CALL' ? S._ceLastSeenPremium : S._peLastSeenPremium);

    // 5a — Bid/ask present: only enforce if the API has ever returned them for
    //      this session (bid > 0 means they were populated at least once).
    //      If the endpoint never returns bid/ask fields, skip this sub-check
    //      gracefully so the guard doesn't block all live entries permanently.
    var bidAskAvailable = (S.fnoCeBid > 0 || S.fnoPeBid > 0);  // any bid seen this session?
    if(bidAskAvailable && (bid <= 0 || ask <= 0)){
      addLog('warn','⛔ ENTRY BLOCKED [Guard 5a] — bid/ask missing for '+optType+
             ' in live mode. Quote may be stale. Will retry on next tick.');
      toast('warn','⛔ '+optType+' bid/ask missing — skipped');
      S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
      return;
    }

    // 5b + 5c — Spread checks (only when bid/ask are available)
    if(bid > 0 && ask > 0 && ask > bid){
      var mid       = (bid + ask) / 2;
      var spread    = ask - bid;
      var spreadPct = (spread / mid) * 100;

      // 5b — Percentage spread
      if(spreadPct > cfg.maxSpreadPct){
        addLog('warn','⛔ ENTRY BLOCKED [Guard 5b] — spread too wide on '+optType+
               ': bid=₹'+bid.toFixed(2)+' ask=₹'+ask.toFixed(2)+
               ' spread=₹'+spread.toFixed(2)+' ('+spreadPct.toFixed(2)+'% > '+cfg.maxSpreadPct+'% limit).'+
               ' Slippage would destroy edge on entry.');
        toast('warn','⛔ '+optType+' spread '+spreadPct.toFixed(1)+'% > '+cfg.maxSpreadPct+'% — skipped');
        S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
        registerSideReject(optType, 'SPREAD_REJECT', { spreadPct: spreadPct, premium: premium, bid: bid, ask: ask });
        return;
      }

      // 5c — Relative spread vs premium (floor at cfg.maxSpreadPts to avoid
      //      false positives on very cheap options where tick-size ≈ spread)
      var relSlipLimit = Math.max(cfg.maxSpreadPts, premium * cfg.maxSlipPct);
      if(spread > relSlipLimit){
        addLog('warn','⛔ ENTRY BLOCKED [Guard 5c] — relative slippage too high on '+optType+
               ': spread=₹'+spread.toFixed(2)+' > max(₹'+cfg.maxSpreadPts+', '+
               (cfg.maxSlipPct*100).toFixed(1)+'% of ₹'+premium.toFixed(0)+
               ')=₹'+relSlipLimit.toFixed(2)+'. Fill cost is disproportionate to premium.');
        toast('warn','⛔ '+optType+' slippage ₹'+spread.toFixed(1)+' too high — skipped');
        S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
        registerSideReject(optType, 'SPREAD_REJECT', { spreadPct: spreadPct, premium: premium, bid: bid, ask: ask });
        return;
      }
    }

    // 5d — Premium jump since signal fired
    if(lastSeen > 0){
      var premJumpPct = Math.abs(premium - lastSeen) / lastSeen * 100;
      if(premJumpPct > cfg.maxEntryPremiumJumpPct){
        addLog('warn','⛔ ENTRY BLOCKED [Guard 5d] — premium jumped '+premJumpPct.toFixed(1)+
               '% since signal: was ₹'+lastSeen.toFixed(2)+' now ₹'+premium.toFixed(2)+
               ' (limit '+cfg.maxEntryPremiumJumpPct+'%). Signal price no longer valid — waiting for next tick.');
        toast('warn','⛔ '+optType+' premium jumped '+premJumpPct.toFixed(1)+'% — skipped');
        S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
        registerSideReject(optType, 'PREMIUM_JUMP_REJECT', { jumpPct: premJumpPct, premium: premium, lastSeen: lastSeen });
        return;
      }
    }

    // Log spread quality if bid/ask available (helps with tuning thresholds)
    if(bid > 0 && ask > 0){
      var mid2      = (bid + ask) / 2;
      var spread2   = ask - bid;
      var spPct2    = (spread2 / mid2 * 100).toFixed(2);
      addLog('fno','✅ Guard 5 PASS ['+optType+']: bid=₹'+bid.toFixed(2)+
             ' ask=₹'+ask.toFixed(2)+' spread=₹'+spread2.toFixed(2)+
             ' ('+spPct2+'%) — within limits');
    }
  }
  // ── LOT SIZING — Premium ATR method ─────────────────────────────────────────
  //
  //   Three estimates are computed and the STRICTEST (largest SL → fewest lots) wins:
  //
  //   1. Premium SL %   — premium × premSL%
  //      (e.g. ₹300 × 20% = ₹60/contract)
  //      Simple, always available. Lower bound only — doesn't adapt to vol.
  //
  //   2. Option premium ATR (PRIMARY — replaces fixed 0.4-delta approximation)
  //      — optAtr = ATR(14) computed on rolling premium samples (_cePremSamples / _pePremSamples)
  //      — slOptAtr = optAtr × cfg.optAtrMult  (default 1.5, day-type adjusted)
  //      Directly measures HOW MUCH this option premium moves per 3-sec tick in
  //      today's conditions. Adapts to IV, theta, expiry day volatility automatically.
  //      Requires ≥ 15 samples (~45 seconds). Below that: FALLBACK to method 3.
  //
  //   3. Index ATR → premium fallback (SECONDARY — used only during warmup)
  //      — indexATR(14) × 1.5 × 0.4 (fixed delta approximation)
  //      Same as the old method. Used only when premium samples < 15.
  //      Logged explicitly as FALLBACK so you can see when it's active.
  //
  //   Whichever gives the LARGER SL → FEWER lots → more conservative → correct.
  //   Hard clamped between minLots (floor) and lots (ceiling) from UI.
  //
  var riskAmount   = +(cfg.cap * cfg.riskPct / 100).toFixed(2);  // e.g. ₹5000 × 2% = ₹100

  // SL estimate 1 — premium percentage (always computed, acts as floor)
  var slPremium    = +(premium * cfg.premSL / 100).toFixed(2);   // e.g. ₹300 × 20% = ₹60

  // SL estimate 2 — option premium ATR (primary method)
  var premSamples  = optType === 'CALL' ? S._cePremSamples : S._pePremSamples;
  var optAtr       = (premSamples.length >= 15) ? atr(premSamples, 14) : null;
  var slOptAtr     = optAtr ? +(optAtr * cfg.optAtrMult).toFixed(2) : null;

  // SL estimate 3 — index ATR → premium fallback (used only when premium ATR not ready)
  var allC2        = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var cClose2      = allC2.map(function(c){return c.c;});
  // trueAtr uses OHLC — correctly captures intrabar range, not just close-to-close.
  var indexATR2    = trueAtr(allC2, 14) || atr(cClose2, 14) || S.ltp * 0.003;
  var slIndexFallback = +(indexATR2 * 1.5 * 0.4).toFixed(2);    // old delta approx — fallback only

  // Select SL for sizing: prefer premium ATR; fall back to index-delta if warming up
  var slForSizing, slMethod;
  if(slOptAtr !== null){
    // Primary path: premium ATR available — use strictest of premium% and optATR
    slForSizing = Math.max(slPremium, slOptAtr, 1);
    slMethod    = 'optATR('+premSamples.length+'s)×'+cfg.optAtrMult+
                  ' [dayType:'+S.dayType+']'+
                  ' — prem%=₹'+slPremium.toFixed(0)+
                  ' optATR=₹'+slOptAtr.toFixed(0)+
                  ' → using ₹'+slForSizing.toFixed(0);
  } else {
    // Fallback path: < 15 premium samples — use index ATR delta approximation
    slForSizing = Math.max(slPremium, slIndexFallback, 1);
    slMethod    = '⚠ FALLBACK (only '+premSamples.length+'/15 prem samples)'+
                  ' — indexATR×0.4=₹'+slIndexFallback.toFixed(0)+
                  ' prem%=₹'+slPremium.toFixed(0)+
                  ' → using ₹'+slForSizing.toFixed(0);
  }

  // Core formula — raw computed lots, NO floor applied yet
  var rawLots = Math.floor(riskAmount / (slForSizing * lot));

  // Apply drift lot penalty BEFORE any floor/ceiling — 2-interval drift = 50% reduction
  if(driftLotPenalty > 0){
    rawLots = Math.floor(rawLots * (1 - driftLotPenalty));
  }

  // RSI_P1_EARLY: half-lot sizing — second half added after 1 candle if structure holds.
  // BB_NRM_NDH / BB_NRM_NDL: same half-lot logic for near-day-high/low BB entries.
  // Applied after drift penalty, before the zero/minLot guards.
  var isEarlyEntry = (entryCtx.setupType === 'RSI_ROCKET' ||
                      entryCtx.setupType === 'RSI_P1_EARLY' || entryCtx.setupType === 'RSI_PULLBACK_CALL_EARLY' || entryCtx.setupType === 'RSI_BOUNCE_PUT_EARLY' ||
                      entryCtx.setupType === 'TREND_CONT_PUT' ||
                      entryCtx.setupType === 'TREND_CONT_CALL' ||
                      entryCtx.setupType === 'BB_NRM_NDH'   ||
                      entryCtx.setupType === 'BB_NRM_NDL'   ||
                      entryCtx.setupType === 'BB_PRE');
  if(isEarlyEntry && rawLots > 1){
    rawLots = Math.max(1, Math.floor(rawLots / 2));
    addLog('fno','📐 EARLY/NDH ENTRY — halved to '+rawLots+' lots (add-lot pending after 1 candle)');
  }

  // ── Session-PnL aggression + edge-based dynamic lot scaling ─────────────────
  var sessionAgg = getSessionAggressionProfile(cfg);
  var todAgg = getTimeOfDayAggressionProfile();
  var volProfile = getRecentVolatilityProfile();

  // Volatility-based stop sizing: widen slightly in high-volatility sessions,
  // tighten modestly in low-volatility sessions.
  var slBeforeVol = slForSizing;
  slForSizing = +(slForSizing * volProfile.stopMult).toFixed(2);
  if(slForSizing < 1) slForSizing = 1;

  var entryProb = estimateEntryProbability(optType);
  var edgeLotMult = getEdgeLotMultiplier(entryProb);

  // Probability-weighted entry gate: only block the lowest-quality tail.
  var isContinuationSrc = (entryCtx.setupType === 'TREND_CONT_CALL' || entryCtx.setupType === 'TREND_CONT_PUT');
  if(entryProb < (S._entryTier === 'AGGRESSIVE' ? 0.48 : 0.43) && isContinuationSrc && !(S._entryTier === 'PREMIUM')){
    addLog('warn','⛔ ENTRY BLOCKED — probability-weighted filter: '+Math.round(entryProb*100)+'% edge too low for '+(entryCtx.setupType||'--')+' in '+(S.dayType||'--'));
    toast('warn','⛔ Edge '+Math.round(entryProb*100)+'% too low — skipped');
    S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
    return;
  }

  var rawLotsPreAdaptive = rawLots;
  var entryTierLotMult = (S._entryTier === 'PREMIUM') ? 1.00 : (S._entryTier === 'STANDARD' ? 0.70 : (S._entryTier === 'AGGRESSIVE' ? 0.35 : 0.55));
  rawLots = Math.floor(rawLots * sessionAgg.mult * todAgg.mult * edgeLotMult * entryTierLotMult);
  if(rawLotsPreAdaptive >= 1 && rawLots < 1) rawLots = 1;

  var dynTarget = getDynamicTargetProfile(entryProb, todAgg, volProfile);
  dynTarget = applySetupTargetProfile(dynTarget, entryCtx.setupType || '');

  S._lastEntryProb = entryProb;
  S._lastEdgeLotMult = edgeLotMult;
  S._lastSessionAggression = sessionAgg;
  S._lastTimeAggression = todAgg;
  S._lastVolProfile = volProfile;
  S._lastDynamicTarget = dynTarget;
  S._lastSlForSizing = slForSizing;
  S._lastSlBeforeVol = slBeforeVol;

  addLog('fno','🧠 EDGE ENGINE: prob='+(entryProb*100).toFixed(0)+'% | edgeLot×'+edgeLotMult.toFixed(2)+
         ' | session '+sessionAgg.label+' ×'+sessionAgg.mult.toFixed(2)+
         ' | time '+todAgg.label+' ×'+todAgg.mult.toFixed(2)+
         ' | vol '+volProfile.volState+' stop×'+volProfile.stopMult.toFixed(2)+
         ' | rawLots '+rawLotsPreAdaptive+'→'+rawLots);
  addLog('fno','🎯 RR PROFILE: BE '+dynTarget.beR+'R | Partial '+dynTarget.partialR+'R | Runner '+dynTarget.runnerR+'R | rrBias×'+dynTarget.rrBias+' | tod '+todAgg.label+' | vol '+volProfile.volState);

  // ── Zero-lot / below-minLot skip guard ──────────────────────────────────────
  //
  //   Old behaviour: always clamped to max(minLots, 1) → silently oversized marginal trades.
  //
  //   New behaviour:
  //     rawLots < 1            → ALWAYS reject. Risk budget literally cannot cover 1 lot.
  //     rawLots < cfg.minLots  → reject UNLESS forceMinLot is explicitly enabled.
  //     rawLots ≥ cfg.minLots  → proceed, clamp upward to cfg.lots ceiling as before.
  //
  //   forceMinLot = true overrides the minLots skip (but never overrides the < 1 reject).
  //   This makes the minimum-lot setting a genuine safety floor, not a silent override.
  //
  if(rawLots < 1){
    var minLotCheck = getMinExecutableLotCheck({
      lotSize: lot,
      riskBudget: riskAmount,
      atrStopPts: slForSizing,
      premStopPts: slPremium
    });

    // Fallback: retry sizing using premium SL% only (ignoring ATR which may be inflated
    // on high-volatility days or during warmup with few premium samples).
    // Premium SL is simpler but always available and often more realistic on calm days.
    var rawLotsFallback = Math.floor(riskAmount / (slPremium * lot));
    if(rawLotsFallback >= 1){
      rawLots = rawLotsFallback;
      addLog('fno','⚠ ATR SL (₹'+slForSizing.toFixed(0)+') too large for risk budget ₹'+riskAmount.toFixed(0)+
             ' — falling back to premium SL (₹'+slPremium.toFixed(0)+'×lot '+lot+
             '). Fallback lots: '+rawLots+'. Wider SL: monitor closely.');
    } else {
      // Near-miss tolerance: if budget covers ≥90% of 1-lot cost, allow the trade.
      // Prevents ₹25 shortfalls on ₹1,800 budgets from blocking high-confidence setups.
      var _oneLotCost = Math.min(slForSizing, slPremium) * lot;
      if(riskAmount >= _oneLotCost * 0.90){
        rawLots = 1;
        addLog('fno','⚠ Risk budget ₹'+riskAmount.toFixed(0)+' is within 10% of 1-lot cost ₹'+_oneLotCost.toFixed(0)+
               ' — allowing 1 lot (near-miss tolerance). Monitor SL closely.');
      } else {
        var capitalMsg = '⛔ ENTRY BLOCKED — min lot not fundable. Risk budget ₹'+minLotCheck.riskBudget+
          ' cannot cover 1 lot ('+lot+') | need ₹'+minLotCheck.minRiskNeeded+
          ' minimum | ATR path ₹'+minLotCheck.atrNeed+' | premium path ₹'+minLotCheck.premNeed+'.';
        addLog('warn', capitalMsg);
        logCapitalSkipCandidate(optType, entryCtx.setupType || '', S._pendingEntryScore || 0, entryCtx.r9, capitalMsg);
        toast('warn','⛔ Min lot not fundable — trade skipped');
        S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
        // Cooldown: don't re-confirm same signal for 30s after a lot-size block
        S.cooldownUntil = Date.now() + 30 * 1000;
        return false;
      }
    }
  }

  if(rawLots < cfg.minLots && !cfg.forceMinLot){
    var capitalFloorMsg = '⛔ ENTRY BLOCKED — safe size '+rawLots+' lot(s) < minLots floor ('+cfg.minLots+').'+
      ' Risk budget ₹'+riskAmount.toFixed(0)+
      ' | SL ₹'+slForSizing.toFixed(0)+'×lot '+lot+
      ' | Need ₹'+(slForSizing*lot*cfg.minLots).toFixed(0)+' for '+cfg.minLots+' lot(s).'+
      ' Enable Force Min Lot to override, or increase capital / reduce SL %.';
    addLog('warn', capitalFloorMsg);
    logCapitalSkipCandidate(optType, entryCtx.setupType || '', S._pendingEntryScore || 0, entryCtx.r9, capitalFloorMsg);
    toast('warn','⛔ Safe size '+rawLots+' < min '+cfg.minLots+' lots — skipped');
    S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};
    S.cooldownUntil = Date.now() + 30 * 1000;
    return false;
  }

  // ── Index-specific lot cap ────────────────────────────────────────────────
  //
  //   The UI "MAX LOTS" setting is a global ceiling the user configures.
  //   But different indices have very different intraday ATR profiles:
  //   BANKNIFTY can move 2× faster than NIFTY on the same day type.
  //   A lot ceiling calibrated for NIFTY would be too aggressive for BANKNIFTY.
  //
  //   Each IDX entry carries a `maxLotCap` — a hard per-index ceiling.
  //   The effective ceiling is the LOWER of: cfg.lots (UI) and idxCap.
  //   This means:
  //     - NIFTY max 6 lots (UI up to 6, never exceeds unless user sets lower)
  //     - BANKNIFTY max 4 lots regardless of what the UI shows
  //     - The rupee risk formula (riskAmount ÷ slForSizing × lot) still runs first
  //       and often produces fewer lots than the cap — the cap is just a backstop
  //
  var idxCfgL    = IDX[S.index] || IDX.NIFTY;
  var idxLotCap  = idxCfgL.maxLotCap || cfg.lots;  // per-index hard ceiling
  var effLotCeil = Math.min(cfg.lots, idxLotCap);   // lower of UI setting and index cap

  // Log only if index cap is the binding constraint
  if(idxLotCap < cfg.lots){
    addLog('fno','📐 INDEX CAP: '+S.index+' maxLotCap='+idxLotCap+
           ' (UI ceiling='+cfg.lots+') → effective ceiling='+effLotCeil+' lots'+
           ' | '+S.index+' nominal ₹'+idxCfgL.nominalExpPerLot+'/lot'+
           ' — BANKNIFTY capped lower to normalise rupee exposure across indices');
  }

  // Clamp: floor to minLots only when forceMinLot is on, ceiling = index-aware effLotCeil
  var lots = Math.min(effLotCeil, rawLots < cfg.minLots ? cfg.minLots : rawLots);
  var execScale = (S.pendingExecProfile && S.pendingExecProfile.size) ? +S.pendingExecProfile.size : 1.0;
  if(execScale > 0 && execScale < 0.999){
    var scaledLots = Math.max(1, Math.floor(lots * execScale));
    if(scaledLots < lots){
      addLog('fno','⚖ EXEC PROFILE: '+((S.pendingExecProfile && S.pendingExecProfile.label) || 'REDUCED')+' size x'+execScale.toFixed(2)+' → lots '+lots+'→'+scaledLots);
      lots = scaledLots;
    }
  }
  var qty  = lot * lots;

  var lotNote = rawLots < cfg.minLots
    ? ' [⚠ forceMinLot: bumped '+rawLots+'→'+lots+' lots]'
    : (driftLotPenalty > 0 ? ' [×'+(1-driftLotPenalty)+' drift penalty]' : '')
    + (idxLotCap < cfg.lots ? ' [idx cap '+idxLotCap+'L]' : '');

  addLog('fno','📐 LOT SIZING: Risk ₹'+riskAmount+
         ' ÷ (SL ₹'+slForSizing.toFixed(0)+'×lot '+lot+')'+
         ' = '+rawLots+' raw lots'+lotNote+
         ' → clamped to '+lots+' lots (min '+cfg.minLots+' / ceil '+effLotCeil+') → qty '+qty);
  addLog('fno','   SL method: '+slMethod);
  addLog('fno','◈ F&O ORDER: BUY '+qty+' × '+sym+' @ ₹'+premium.toFixed(2)+' ('+optType+')');
  soundEntryConfirmed();
  var oid='DEMO-FNO-'+Math.random().toString(36).slice(2,8).toUpperCase(),st='COMPLETE';

  if(!S.isDemo){
    S.entryPending = true;
    try{
      var r=await fetchWithTimeout('/api/v1/order/create',{method:'POST',
        headers:{'Authorization':'Bearer '+S.token,'Content-Type':'application/json','Accept':'application/json','X-API-VERSION':'1.0'},
        body:JSON.stringify({
          trading_symbol:sym, quantity:qty, price:0, validity:'DAY',
          exchange:(IDX[S.index]||IDX.NIFTY).exch, segment:'FNO', product:'MIS',
          order_type:'MARKET', transaction_type:'BUY',
          order_reference_id:'FNO'+Date.now()
        })}, 15000);
      var d=await r.json();
      if(d&&d.payload&&d.payload.groww_order_id){
        oid=d.payload.groww_order_id;
        st=d.payload.order_status||'OPEN';
        // Bug 2: poll /v1/order/detail until COMPLETE or REJECTED (up to 5 × 600ms = 3s)
        if(st!=='COMPLETE'){
          for(var _p=0;_p<5;_p++){
            await new Promise(function(res){setTimeout(res,600);});
            try{
              var dr=await fetchWithTimeout('/api/v1/order/detail?groww_order_id='+oid,{
                headers:{'Authorization':'Bearer '+S.token,'Accept':'application/json','X-API-VERSION':'1.0'}}, 5000);
              var dd=await dr.json();
              var ps=dd&&dd.payload&&(dd.payload.order_status||dd.payload.status);
              if(ps) st=ps;
            }catch(pe){ addLog('warn','Order poll error: '+pe.message); }
            if(st==='COMPLETE'||st==='REJECTED'||st==='CANCELLED') break;
          }
        }
        if(st==='REJECTED'||st==='CANCELLED'){
          addLog('err','F&O order '+st+' by broker — position NOT opened');
          toast('err','Order '+st+' — no position opened');
          return;
        }
      } else throw new Error((d&&d.error&&d.error.message)||(d&&d.message)||'F&O order failed');
    }catch(e){addLog('err','F&O order error: '+e.message);toast('err','F&O failed: '+e.message);return;}
    finally{ if(!S.fnoPos) S._pendingOrderAudit = null; S.entryPending = false; }
  }

  // Clear warning state on new trade open
  if(S._warnOnce){
    delete S._warnOnce.VWAP_UNAVAILABLE;
    delete S._warnOnce.EMA_UNAVAILABLE;
  }

  var _entryIntel = buildPositionIntelligence(S._entryIntelMeta || {
    source:entryCtx.setupType||'', tier:S._entryTier||'', dayConf:S.dayConf||0,
    earlyEntry:isEarlyEntry, qualityTotal:0, chaseRisk:false
  });
  S.fnoPos={type:optType, qty:qty, entryPrice:premium, entrySym:sym,
            lastKnownPremium:premium,
            entryIndex:S.ltp, entryTime:Date.now(),
            entryTimestamp:Date.now(), // track exact timestamp for age-based logic
            entryRsi: (entryCtx.r9 !== null && entryCtx.r9 !== undefined) ? +entryCtx.r9.toFixed(2) : null, // RSI at entry — used for proportional retrace exit
            lockedStrike:S.fnoStrike,
            bbEntry:(S.bbSL>0||S.bbTarget>0),
            // ═══════════════════════════════════════════════════════════
            // SETUP-LEVEL ANALYSIS: Track setup type and excursions
            // ═══════════════════════════════════════════════════════════
            setupType: entryCtx.setupType || 'UNKNOWN', // frozen at fill
            setupFamily: entryCtx.setupFamily || getSetupFamilyName(entryCtx.setupType || ''),
            entryReason: entryCtx.reason || '',
            entryConfidence: entryCtx.confidence || 0,
            entrySignalSnapshot: entryCtx.signalSnapshot || null,
            lots: lots || 1,                        // Number of lots for cost calculation
            mfe: 0,                                 // Max Favorable Excursion
            mae: 0,                                 // Max Adverse Excursion
            // ═══════════════════════════════════════════════════════════
            // Partial booking fields
            remainQty:   qty,
            partialDone: false,
            _partialPnl: 0,        // cumulative P&L from all partial exits — included in final win/loss
            trailingActive: false,
            trailRefIndex: 0,
            trailSL: 0,
            beSLShifted: false,
            _provedTrade:false,      // stage 1: trade showed real edge (premium +0.5R OR index +0.4R)
            _provedBy:'',
            _provedAt:0,             // timestamp when trade first proved itself
            _protectedTrade:false,   // stage 2: proof held with structure confirmation / managed lock
            _protectedBy:'',
            _protectedAt:0,
            _runnerMode:false,       // stage 3: runner / post-partial stronger protection
            _adaptiveRunner:{        // adaptive runner telemetry / current plan snapshot
              activationMult:1.00,
              gapMult:1.00,
              trailTriggerR:0,
              label:'base'
            },
            _monetizedAfterProof:false, // one-shot post-proof monetization action fired
            _proofPeakPremium:0,     // highest premium seen after trade proved
            _proofPeakIndex:0,       // best index seen after trade proved
            _proofStallTicks:0,      // counts stagnation after proof for fade exit
            _slBreakPending:false,   // confirmed-SL logic: first touch only arms pending state
            _slBreakPendingAt:0,
            _slBreakHits:0,
            _slBreakLastLevel:0,
            positionIntel: _entryIntel,
            // Early entry add-lot fields
            earlyEntry:  isEarlyEntry,
            earlyAddDone:false,
            // Premium candle tracking — for premium-behavior post-entry logic
            // Updated in checkSLTG every candle close that forms after entry.
            _premCandles: [],      // [{h, l, c, bar}] — peak/trough per closed candle since entry
            _premLastBar: -1,      // S.candles.length at last premium candle snapshot
            _premHHcount: 0,       // consecutive candles failing to make higher premium high
            _premExtended:false,   // true once premium makes 3 consecutive higher highs (clean run)
            _spreadWarnFired:false,// spread+momentum partial already fired
            _postProofFadeFired:false, // one-shot post-proof fade exit
            _bbRsiWarn75:false,    // BB CALL RSI>75 warning fired
            _bbRsiWarn80:false,    // BB CALL RSI>80 warning fired
            _bbRsiWarn25:false,    // BB PUT RSI<25 warning fired
            _bbRsiWarn20:false,    // BB PUT RSI<20 warning fired
            _churnWarn2:false,     // 2-bar churn warning fired
            _npWarn:false,         // no-progress warning fired
            // Emergency premium-failure exit flags — one-shot, cleared by fnoPos=null on exit
            _ep1Fired:false,       // Rule 1: early collapse (9% in 2min)
            _ep2Fired:false,       // Rule 2: peak drawdown (13% from peak after excursion)
            _ep3Fired:false,       // Rule 3: spread spike (3× max) + losing position
            // VWAP side tracking — prevents VWAP exit firing when entry was via VWAP_SOFT
            // (price already on wrong side of VWAP at entry — exit only valid after confirmed cross)
            _entryAboveVwap: false, // true if price was above VWAP at entry (CALL ideal, PUT soft)
            _entryBelowVwap: false, // true if price was below VWAP at entry (PUT ideal, CALL soft)
            _wentAboveVwap:  false, // true once price confirmed above VWAP post-entry (for CALL exit)
            _wentBelowVwap:  false, // true once price confirmed below VWAP post-entry (for PUT exit)
           };
  addLog('profit','🧠 Position Intel | '+describePositionIntelligence(S.fnoPos.positionIntel)+
                 ' | open:'+getQtyLots(S.fnoPos.remainQty)+'L');
  if(S._pendingOrderAudit){
    logOrderFilledCandidate(
      S._pendingOrderAudit.side || optType,
      S._pendingOrderAudit.source || entryCtx.sourceForLogs,
      S._pendingOrderAudit.score || 0,
      S._pendingOrderAudit.r9,
      (S._pendingOrderAudit.reason || ('◈ '+optType+' BUY filled')) + ' | premium ₹' + premium.toFixed(2)
    );
    S._pendingOrderAudit = null;
  }
  S.fnoLockedLtp = premium;
  // Snapshot VWAP side at entry — used to guard VWAP exit conditions.
  // TREND_CONT CALL/PUT may enter via VWAP_SOFT when price is marginally on
  // the wrong side of VWAP. Without this guard, vwapBlwCont/vwapAbvCont
  // fires immediately on the next tick instead of waiting for a real VWAP cross.
  var _entryVwap = getIntradayVwap ? getIntradayVwap() : null;
  if(_entryVwap && _entryVwap > 0){
    S.fnoPos._entryAboveVwap = (S.ltp > _entryVwap);
    S.fnoPos._entryBelowVwap = (S.ltp < _entryVwap);
    // If entry is already above VWAP (ideal for CALL), pre-set the flag so exit can fire normally
    if(S.fnoPos._entryAboveVwap) S.fnoPos._wentAboveVwap = true;
    if(S.fnoPos._entryBelowVwap) S.fnoPos._wentBelowVwap = true;
  }
  if((S.fnoPos.setupType || '').indexOf('TREND_CONT_CALL') === 0 || (S.fnoPos.setupType || '').indexOf('TREND_CONT_PUT') === 0){
    updateOpenTradeSetupType((S.fnoPos.setupType || '') + '_' + (S._entryTier || 'STANDARD'));
  }

  if((S.fnoPos.setupType || '').indexOf('RANGE_REV_') === 0){
    markSidewaysRangeTrade(S.fnoPos.type, (S._entryIntelMeta && S._entryIntelMeta.rangeId) || '');
  }

  // B8 fix: capture ATR at entry time so calculateDynamicSLMultiplier()
  // can compare current ATR vs entry ATR to detect volatility expansion.
  // trueAtr() uses OHLC candles (Wilder method) — same as the SL sizing path.
  if(typeof trueAtr === 'function' && S.candles && S.candles.length >= 15){
    S.fnoPos.entryATR = trueAtr(S.candles, 14) || 0;
  } else {
    S.fnoPos.entryATR = 0;
  }

  S.fnoLockedBid = optType==='CALL' ? (S.fnoCeBid||0) : (S.fnoPeBid||0);
  S.fnoLockedAsk = optType==='CALL' ? (S.fnoCeAsk||0) : (S.fnoPeAsk||0);
  S._entrySignalSnapshot[optType] = 0;
  S.fnoPos._entryScore = S._pendingEntryScore || 0;  // Bug T: store entry score captured in fnoTick
  S.fnoPos._entryProb = S._lastEntryProb || null;
  S.fnoPos._edgeLotMult = S._lastEdgeLotMult || null;
  S.fnoPos._sessionAggression = S._lastSessionAggression || null;
  S.fnoPos._timeAggression = S._lastTimeAggression || null;
  S.fnoPos._volProfile = S._lastVolProfile || null;
  S.fnoPos._dynamicTarget = S._lastDynamicTarget || null;
  S.fnoPos._slForSizing = S._lastSlForSizing || null;
  S.fnoPos._adaptiveRunner = getAdaptiveRunnerPlan(S.fnoPos);
  S._pendingEntryScore = 0;
  S.pendingEntry = null;
  clearLiveSignalSource();
  
  // Capture trading mode at entry time for journal tracking
  S._tradeMode = getTradingMode();
  
  // Store entry-time volume ratio for smart ATR calculation
  var entryVolRatio = null;
  if(S.candles.length > 0){
    var allC = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var cVols = allC.map(function(c){return c.v||0;});
    var vAvg = volAvg(cVols, 20);
    var curVol = S.candleCur ? S.candleCur.v : 0;
    entryVolRatio = vAvg > 0 ? curVol / vAvg : null;
  }
  S.fnoPos._entryVolRatio = entryVolRatio;


  // ── Snapshot fast-failure entry context ──────────────────────
  // These are read every tick by the Fast Failure Exit block in fnoTick.
  // Cleared in exitFnoPosition (full exit) so they don't bleed into next trade.
  S.fnoEntryCandleTs    = S.candles.length;   // candle count at entry — bars since = current - this
  S.fnoEntryIndexPrice  = S.ltp;              // index at entry (same as fnoPos.entryIndex — fast access)
  S.fnoBarsSinceEntry   = 0;                  // reset bar counter
  S.fnoPeakPremium      = premium;            // initialise peak to entry premium
  S.fnoBreakoutExtended = false;              // no +0.4R excursion seen yet
  S._postEntryIndexHigh = S.ltp;             // initialise post-entry high/low to entry price
  S._postEntryIndexLow  = S.ltp;
  S._rsi2FollowChecked  = false;             // RSI_P2 follow-through not yet evaluated
  S._ffVwapBreachCount  = 0;                 // ff VWAP consecutive breach counter — reset on entry
  // Snapshot BB bands at entry for re-entry-inside-band check
  var entryAllC = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var entryBB   = bollingerBands(entryAllC.map(function(c){return c.c;}), 20, 2);
  S.fnoEntryBBUpper = entryBB ? entryBB.upper : 0;
  S.fnoEntryBBLower = entryBB ? entryBB.lower : 0;

  // ── AUTO INDEX SL — ATR×1.5 on 5-min candle closes ──────────
  // Computed on INDEX price (S.ltp), not option premium
  // This eliminates theta/IV noise from the SL decision
  // BB entries already have their own index SL (S.bbSL) — skip
  if(!S.fnoPos.bbEntry){
    var allC = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var cClose = allC.map(function(c){return c.c;});
    // Use trueAtr (OHLC true range) for SL distance — close-to-close ATR understates
    // intrabar volatility by 2-3× on 5-min candles, causing SL to be far too tight.
    var baseATR = trueAtr(allC, 14) || atr(cClose, 14) || S.ltp * 0.003;
    
    // ── OPENING Mode ATR Adjustment ───────────────────────────────
    // Add +0.15 to base ATR during OPENING mode (9:15-10:00) for wider SLs
    // Rationale: Opening period has higher volatility and noise, requires extra breathing room
    var currentMode = getTradingMode();
    var modeAdjustment = (currentMode === 'OPENING') ? 0.15 : 0;
    var indexATR = baseATR + modeAdjustment;
    
    if(modeAdjustment > 0){
      addLog('fno','🚀 OPENING MODE ATR BOOST: Base '+baseATR.toFixed(2)+' + 0.15 = '+indexATR.toFixed(2)+' pts (wider SL for opening volatility)');
    }

    // ── Adaptive ATR multiplier ───────────────────────────────
    // Legacy: ×2.5 when ADX < 20 (choppy), ×1.5 when ADX ≥ 20 (trending)
    // Smart ATR: 3-layer context-aware multiplier (regime + source + quality)
    var allCdlsE  = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var liveE     = allCdlsE.filter(function(c){ return !c.historical; });
    var adxAtEntry= adx(liveE.length >= 16 ? liveE : allCdlsE, 14);
    var adxWeakE  = adxAtEntry !== null && adxAtEntry < 20;
    var legacyMult = adxWeakE ? 2.5 : 1.5; // Legacy calculation
    
    var smartResult = null;
    var finalMult = legacyMult;
    var atrLogData = null;
    
    if(USE_SMART_ATR){
      // Build context for smart ATR calculation
      var context = {
        adxVal: adxAtEntry,
        dayType: S.dayType,
        entrySource: getOpenTradeSetupType(S.fnoPos),
        entryScore: S.fnoPos._entryScore || null,
        volRatio: S.fnoPos._entryVolRatio || null,
        isPaper: S.isDemo
      };
      
      smartResult = getSmartATRMultiplier(context, legacyMult);
      finalMult = smartResult.multiplier;
      atrLogData = smartResult.logData;
      
      // Calculate risk points for comparison
      var legacyRisk = +(indexATR * legacyMult).toFixed(2);
      var smartRisk = +(indexATR * finalMult).toFixed(2);
      var deltaPts = +(smartRisk - legacyRisk).toFixed(2);
      var deltaPct = legacyRisk > 0 ? +((deltaPts / legacyRisk) * 100).toFixed(1) : 0;
      
      // Log comparison for analysis
      addLog('debug','📊 ATR COMPARISON:'+
        ' Legacy:'+legacyMult.toFixed(2)+'× ('+legacyRisk+'pts)'+
        ' | Smart:'+finalMult.toFixed(2)+'× ('+smartRisk+'pts)'+
        ' | Δ:'+deltaPts+'pts ('+deltaPct+'%)'+
        ' | ['+atrLogData.regime_bucket+
        ' src:'+atrLogData.entry_source+
        ' scr:'+atrLogData.entry_score+
        ' adx:'+atrLogData.adx_val+']');
    }
    
    var atrMult   = finalMult;
    var riskPts   = +(indexATR * atrMult).toFixed(2); // points of risk
    
    // Store ATR breakdown in position for journal analysis
    S.fnoPos._atrMult = atrMult;
    S.fnoPos._atrLogData = atrLogData;


    if(optType === 'CALL'){
      // CALL: SL below entry index — exit if index falls this far
      S.fnoIndexSL = +(S.ltp - riskPts).toFixed(2);
    } else {
      // PUT: SL above entry index — exit if index rises this far
      S.fnoIndexSL = +(S.ltp + riskPts).toFixed(2);
    }
    S.fnoIndexSLType = 'RSI_EMA';
    
    // STEP 2: Split risk into TWO separate variables
    S.fnoPos.riskIndexPts = riskPts;        // Index risk in points (ATR-based)
    S.fnoPos.riskPremiumPts = slPremium;    // Premium risk in ₹ (from cfg.premSL)

    addLog('fno','🛡 AUTO INDEX SL SET: '+optType+
           ' entry index ₹'+S.ltp.toFixed(0)+
           ' | ATR(14)='+indexATR.toFixed(1)+'pts × '+atrMult.toFixed(2)+
           (USE_SMART_ATR ? ' [SMART]' : (adxWeakE?' [ADX<20 → wider SL]':''))+
           ' = ±'+riskPts+'pts | SL @ ₹'+S.fnoIndexSL.toFixed(0));
  } else {
    // BB entry — use the BB-computed SL already in S.bbSL
    S.fnoIndexSL    = S.bbSL;
    S.fnoIndexSLType = 'BB';
    
    // STEP 2: Split risk into TWO separate variables (BB path)
    S.fnoPos.riskIndexPts = Math.abs(S.fnoPos.entryIndex - S.bbSL); // Index risk
    S.fnoPos.riskPremiumPts = slPremium;                            // Premium risk
    addLog('fno','🛡 BB INDEX SL SET: ₹'+S.bbSL.toFixed(0)+
           ' | Target: ₹'+S.bbTarget.toFixed(0)+' (1:2 R:R)');
  }

  // Arm SL on premium price (for SL panel display only)
  armSL(premium, premium*0.01);
  // Update position badge
  var pb=document.getElementById('pb');
  pb.textContent=(optType==='CALL'?'LONG CALL':'LONG PUT')+' '+S.index;
  pb.className='pbadge '+(optType==='CALL'?'plong':'pput');
  t('sp',(optType==='CALL'?'LONG CALL ':'LONG PUT ')+qty);
  t('se','₹'+premium.toFixed(2)+' (premium)');
  toast('fno','◈ '+(optType==='CALL'?'CALL':'PUT')+' BUY '+qty+' × '+sym+' @ ₹'+premium.toFixed(2));
  S.orders.unshift({time:ts(),sym:sym,type:'BUY',qty:qty,price:premium,seg:'FNO',st:st,id:oid,pnl:null});
  S.pendingExecProfile = null;
  renderOrders();renderPnl();
  
  // ═══════════════════════════════════════════════════════════════
  // 5 CRITICAL FIXES - ENTRY ACTIVATION
  // ═══════════════════════════════════════════════════════════════
  
  // ───────────────────────────────────────────────────────────────
  // FIX #1: ACTIVATE SL BUFFER (30-second protection window)
  // ───────────────────────────────────────────────────────────────
  S.slBufferActive = true;
  S.slBufferUntil = Date.now() + 30000; // 30 seconds from now
  S.slBaseLevel = S.fnoIndexSL;         // Store initial SL level
  S.indexAtEntry = S.ltp;               // Capture index price at entry
  S.slDynamicMultiplier = 1.0;          // Start at base multiplier
  
  addLog('sl', '🛡️ SL Buffer: 30s protection active | Base SL: ₹' + 
         S.fnoIndexSL.toFixed(2));
  
  // ───────────────────────────────────────────────────────────────
  // FIX #3: CALCULATE PROFIT TARGETS (R-based structure)
  // ───────────────────────────────────────────────────────────────
  var entryPrice = S.fnoPos.entryPrice;
  
  // STEP 1: Premium-based targets - ALWAYS ADD for profit (both CALL and PUT)
  // Profit target = entry premium + (premium risk × multiple)
  var premiumRisk = S.fnoPos.riskPremiumPts;
  
  var rrProf = (S.fnoPos && S.fnoPos._dynamicTarget) ? S.fnoPos._dynamicTarget : { beR: 0.50, partialR: 1.00, runnerR: 2.00 };

  S.profitTarget_05R = entryPrice + (premiumRisk * rrProf.beR);      // dynamic BE target
  S.profitTarget_10R = entryPrice + (premiumRisk * rrProf.partialR); // dynamic partial target
  S.profitTarget_20R = entryPrice + (premiumRisk * rrProf.runnerR);  // dynamic runner target
  
  // S.initialRisk removed — was riskPremiumPts (rupees) incorrectly used
  // as index points in protected SL formula. Now uses S.fnoPos.riskIndexPts directly.
  
  S.slMovedToBE = false;
  S.partialExitDone = false;
  S.remainingQty = S.fnoPos.qty;
  
  addLog('profit', '🎯 Targets Set | BE: ₹' + S.profitTarget_05R.toFixed(2) + 
         ' (+'+rrProf.beR+'R) | Partial: ₹' + S.profitTarget_10R.toFixed(2) + ' (+'+rrProf.partialR+'R)' +
         ' | Runner: ₹' + S.profitTarget_20R.toFixed(2) + ' (+'+rrProf.runnerR+'R)');

  if(typeof initializeExitEngineState === 'function'){
    initializeExitEngineState(S.fnoPos);
  }
  if(typeof initializeProfitConversionState === 'function'){
    initializeProfitConversionState(S.fnoPos);
  }
  
  // ───────────────────────────────────────────────────────────────
  // FIX #4: TAG ENTRY WITH CURRENT PHASE
  // ───────────────────────────────────────────────────────────────
  S.phaseAtEntry = S.warmupPhase;
  addLog('phase', '📍 Entry in Phase ' + S.warmupPhase + ' (' + 
         S.liveCandleCount + ' live candles)');
}

async function exitFnoPosition(reason, exitQty){
  var HIGH_WR_MODE = isHighWinRateMode();
  var STABILITY_MODE = isStabilityMode();
  if(!S.fnoPos){return;}
  if(S.exitPending){addLog('warn','⏳ Exit already pending — skipping duplicate exit request');return;}
  var sym     = S.fnoPos.entrySym;   // always the symbol we BOUGHT
  var qty     = exitQty || S.fnoPos.remainQty; // partial or full exit
  var optType = S.fnoPos.type;
  var exitedSide = optType;
  var isPartial = exitQty && exitQty < S.fnoPos.remainQty;

  // Use current premium from the LOCKED symbol (CE or PE we bought).
  // fnoCeLtp/fnoPeLtp may have drifted to new strike — use entryPrice as fallback.
  // In live mode: always use the symbol we bought (sym is locked)
  // In demo: CE/PE ltp tracks current ATM which may have shifted — warn user
  var exitPremium = getOpenPositionPremium();
  if(S.fnoPos.lockedStrike && S.fnoStrike !== S.fnoPos.lockedStrike){
    addLog('warn','⚠ Strike drifted: entry was '+S.fnoPos.lockedStrike+
           ', current ATM is '+S.fnoStrike+'. Using last known price for '+sym);
  }
  if(!exitPremium||exitPremium<=0) exitPremium=S.fnoPos.entryPrice;

  addLog('fno','◈ F&O EXIT: SELL '+qty+' × '+sym+' @ ₹'+exitPremium.toFixed(2)+' ['+reason+']');
  var oid='DEMO-FNO-'+Math.random().toString(36).slice(2,8).toUpperCase(),st='COMPLETE';

  if(!S.isDemo){
    S.exitPending = true;
    try{
      var r=await fetchWithTimeout('/api/v1/order/create',{method:'POST',
        headers:{'Authorization':'Bearer '+S.token,'Content-Type':'application/json','Accept':'application/json','X-API-VERSION':'1.0'},
        body:JSON.stringify({
          trading_symbol:sym, quantity:qty, price:0, validity:'DAY',
          exchange:(IDX[S.index]||IDX.NIFTY).exch, segment:'FNO', product:'MIS',
          order_type:'MARKET', transaction_type:'SELL',
          order_reference_id:'FNO'+Date.now()
        })}, 15000);
      var d=await r.json();
      if(d&&d.payload&&d.payload.groww_order_id){
        oid=d.payload.groww_order_id;
        st=d.payload.order_status||'OPEN';
        // Bug 2: poll until COMPLETE or REJECTED before recording P&L
        if(st!=='COMPLETE'){
          for(var _px=0;_px<5;_px++){
            await new Promise(function(res){setTimeout(res,600);});
            try{
              var drx=await fetchWithTimeout('/api/v1/order/detail?groww_order_id='+oid,{
                headers:{'Authorization':'Bearer '+S.token,'Accept':'application/json','X-API-VERSION':'1.0'}}, 5000);
              var ddx=await drx.json();
              var psx=ddx&&ddx.payload&&(ddx.payload.order_status||ddx.payload.status);
              if(psx) st=psx;
            }catch(pex){ addLog('warn','Exit poll error: '+pex.message); }
            if(st==='COMPLETE'||st==='REJECTED'||st==='CANCELLED') break;
          }
        }
        if(st==='REJECTED'||st==='CANCELLED'){
          addLog('err','Exit order '+st+' — position still open, will retry');
          S._exitRetryReason = reason || 'EXIT RETRY';
          S._exitRetryQty    = exitQty || null;
          return;
        }
      } else throw new Error((d&&d.error&&d.error.message)||(d&&d.message)||'F&O exit failed');
    }catch(e){
      addLog('err','F&O exit error: '+e.message);
      toast('err','F&O exit failed: '+e.message);
      // Bug B: schedule a retry on the next fnoTick rather than abandoning silently.
      S._exitRetryReason = reason || 'EXIT RETRY';
      S._exitRetryQty    = exitQty || null;
      return;
    }
    finally{ S.exitPending = false; }
  }

  var pnl=(exitPremium-S.fnoPos.entryPrice)*qty;
  S.realPnl+=pnl;
  toast('fno','◈ '+optType+(isPartial?' PARTIAL':'')+' EXIT @ ₹'+exitPremium.toFixed(2)+' | P&L ₹'+pnl.toFixed(2));

  if(isPartial){
    // Partial exit — reduce remainQty, accumulate partial P&L, keep position open
    S.fnoPos.remainQty -= qty;
    S.fnoPos.partialDone = true;
    S.fnoPos._partialPnl = (S.fnoPos._partialPnl || 0) + pnl;
    S.fnoPos.lastKnownPremium = exitPremium;
    addLog('fno','📦 PARTIAL EXIT: Sold '+getQtyLots(qty)+'L ('+qty+' qty) | Remaining: '+getQtyLots(S.fnoPos.remainQty)+'L | P&L: ₹'+pnl.toFixed(2)+' | Booked so far: ₹'+(S.fnoPos._partialPnl).toFixed(2));
    S.orders.unshift({time:ts(),sym:sym,type:'PARTIAL SELL',qty:qty,price:exitPremium,seg:'FNO',st:st,id:oid,pnl:pnl});
    postRuntimeEvent('PARTIAL_EXIT',{ side:optType||'', symbol:sym||'', reason:reason||'', payload:{ qty:qty, exitPremium:exitPremium, pnl:pnl } });
    renderOrders();renderPnl();
    return; // keep position open with remainQty
  }

  // Full exit — classify win/loss using COMBINED P&L (partials + final leg)
  var combinedPnl = pnl + (S.fnoPos._partialPnl || 0);
  S.trades++;
  if(combinedPnl>0){
    S.wins++;
    S.consecLosses = 0;
    S._consecLossPauseActive = false;
  } else {
    S.losses++;
    S.consecLosses++;
    S._failedTradesDay++;
  }

  // Fix #16: capture all fnoPos fields we need BEFORE nulling it.
  // Journal and EMA cooldown code below read these — after S.fnoPos=null they'd all return '--'/0.
  var _journalEntryTime  = S.fnoPos.entryTime;
  var _journalEntryPrem  = S.fnoPos.entryPrice;
  var _journalEntryIndex = S.fnoPos.entryIndex || 0;
  var _journalEntryScore = S.fnoPos._entryScore || 0;
  var _journalEntrySrc   = getOpenTradeSetupType(S.fnoPos) || '--';
  var _journalPartialPnl = S.fnoPos._partialPnl || 0;  // Bug 7: accumulated partial exits P&L
  var _journalTradeMode  = S._tradeMode || '--';  // Trading mode at entry (OPENING/TRANSITION/STRUCTURED)

  // Capture ATR multiplier data for journal analysis
  var _journalAtrMult    = S.fnoPos._atrMult || null;
  var _journalAtrLogData = S.fnoPos._atrLogData || null;

  // Capture edge/aggression/target fields before fnoPos is nulled — crash fix
  var _journalEntryProb       = (S.fnoPos._entryProb !== null && S.fnoPos._entryProb !== undefined) ? +(S.fnoPos._entryProb * 100).toFixed(0) : '--';
  var _journalEdgeLotMult     = (S.fnoPos._edgeLotMult !== null && S.fnoPos._edgeLotMult !== undefined) ? +S.fnoPos._edgeLotMult.toFixed(2) : '--';
  var _journalAggressionMode  = (S.fnoPos._sessionAggression && S.fnoPos._sessionAggression.label) ? S.fnoPos._sessionAggression.label : '--';
  var _journalTimeAggression  = (S.fnoPos._timeAggression && S.fnoPos._timeAggression.label) ? S.fnoPos._timeAggression.label : '--';
  var _journalVolState        = (S.fnoPos._volProfile && S.fnoPos._volProfile.volState) ? S.fnoPos._volProfile.volState : '--';
  var _journalDynBeR          = (S.fnoPos._dynamicTarget && Number.isFinite(S.fnoPos._dynamicTarget.beR)) ? +S.fnoPos._dynamicTarget.beR.toFixed(2) : '--';
  var _journalDynPartialR     = (S.fnoPos._dynamicTarget && Number.isFinite(S.fnoPos._dynamicTarget.partialR)) ? +S.fnoPos._dynamicTarget.partialR.toFixed(2) : '--';
  var _journalDynRunnerR      = (S.fnoPos._dynamicTarget && Number.isFinite(S.fnoPos._dynamicTarget.runnerR)) ? +S.fnoPos._dynamicTarget.runnerR.toFixed(2) : '--';
  var _journalSessionNet      = (S.fnoPos._sessionAggression && Number.isFinite(S.fnoPos._sessionAggression.sessionNet)) ? +S.fnoPos._sessionAggression.sessionNet.toFixed(0) : '--';
  var _journalVolRatio   = S.fnoPos._entryVolRatio || null;
  
  // ═══════════════════════════════════════════════════════════════
  // REALISTIC COST MODEL — Calculate actual entry and exit costs
  // ═══════════════════════════════════════════════════════════════
  var cfg = getFnoCfg();
  var lotSize = (IDX[S.index] || IDX.NIFTY).lot; // use config — was hardcoded 50 for NIFTY (correct is 25)
  
  // Entry cost estimation (from entry premium)
  var entryBid = (optType === 'CALL') ? S.fnoPos._entryBid : S.fnoPos._entryBid; // Fallback if not saved
  var entryAsk = (optType === 'CALL') ? S.fnoPos._entryAsk : S.fnoPos._entryAsk;
  var entrySpreadPct = getSpreadPct(entryBid, entryAsk, _journalEntryPrem) || 0;
  var entrySlippagePct = estimateSlippagePct(entrySpreadPct, _journalEntryPrem, _journalVolRatio, cfg);
  
  var entryCostEst = estimateTradeCost({
    premium: _journalEntryPrem,
    lots: qty,
    lotSize: lotSize,
    spreadPct: entrySpreadPct,
    slippagePct: entrySlippagePct
  }, cfg);
  
  // Exit cost estimation (from exit premium)
  var exitBid = (optType === 'CALL') ? S.fnoCeBid : S.fnoPeBid;
  var exitAsk = (optType === 'CALL') ? S.fnoCeAsk : S.fnoPeAsk;
  var exitSpreadPct = getSpreadPct(exitBid, exitAsk, exitPremium) || 0;
  var exitVolRatio = (S._rsiSnapshot && S._rsiSnapshot.volRatio != null) ? S._rsiSnapshot.volRatio : null;
  var exitSlippagePct = estimateSlippagePct(exitSpreadPct, exitPremium, exitVolRatio, cfg);
  
  var exitCostEst = estimateTradeCost({
    premium: exitPremium,
    lots: qty,
    lotSize: lotSize,
    spreadPct: exitSpreadPct,
    slippagePct: exitSlippagePct
  }, cfg);
  
  // Calculate estimated net P&L
  // Fix: Combine actual entry + exit costs (each calculated at their respective premiums)
  var estRoundTripCost = +(entryCostEst.entryCost + exitCostEst.exitCost).toFixed(2);
  var estNetPnL = estimateNetPnL(combinedPnl, {roundTripCost: estRoundTripCost});
  
  var _journalEntryCost = entryCostEst.entryCost;
  var _journalExitCost = exitCostEst.exitCost;
  var _journalRoundTripCost = estRoundTripCost;
  var _journalNetPnL = estNetPnL;
  
  // ═══════════════════════════════════════════════════════════════
  // SETUP-LEVEL ANALYSIS CAPTURE
  // ═══════════════════════════════════════════════════════════════
  var _journalSetupType = S.fnoPos.setupType || _journalEntrySrc || 'UNKNOWN';
  var _journalLots = S.fnoPos.lots || qty || 1;
  var _journalMFE = S.fnoPos.mfe || 0;
  var _journalMAE = S.fnoPos.mae || 0;
  var _journalHoldTime = ((Date.now() - _journalEntryTime) / 1000).toFixed(0); // seconds
  
  // Calculate profit leak ratio
  var _journalProfitLeakRatio = 0;
  if(Math.abs(combinedPnl) > 0){
    _journalProfitLeakRatio = ((combinedPnl - estNetPnL) / Math.abs(combinedPnl)) * 100;
  }
  // ═══════════════════════════════════════════════════════════════
  // ═══════════════════════════════════════════════════════════════

  S.fnoPos=null; S.bbSL=0; S.bbTarget=0; S.fnoIndexSL=0; S.fnoIndexSLType=''; S.fnoLockedLtp=0; S.fnoLockedBid=0; S.fnoLockedAsk=0; S._heldQuotePending=false; S._heldQuoteErrLogged=false; S._exitRetryReason=null; S._exitRetryQty=null; S._infraPendingSide=null; S._infraLock=null; disarmSL();
  
  // Clear warning state on trade close
  if(S._warnOnce){
    delete S._warnOnce.VWAP_UNAVAILABLE;
    delete S._warnOnce.EMA_UNAVAILABLE;
  }
  
  // Track exit time for scenario rotation cooldown
  S._lastExitTime = Date.now();
  
  // Clear opportunity lock - trade completed, setup no longer building
  clearIdxOpportunityLock('position closed');
  
  // STEP 5: Reset exit check state for next position
  S._exitCheckState = {};
  
  // Clear fast-failure entry context
  S.fnoEntryCandleTs=0; S.fnoEntryIndexPrice=0;
  S.fnoEntryBBUpper=0;  S.fnoEntryBBLower=0;
  S.fnoBarsSinceEntry=0; S.fnoPeakPremium=0; S.fnoBreakoutExtended=false;
  S._postEntryIndexHigh=0; S._postEntryIndexLow=0; S._rsi2FollowChecked=false;
  S._p1EarlyScalePending=false; S._p1EarlyEntryCandle=0;
  // Note: _churnWarn2, _bbRsiWarn75/80/25/20 live on fnoPos object — cleared by fnoPos=null above
  // before allowing same-direction re-entry (prevents entering a bounce/retracement)
  S.lastExitType    = optType;   // 'CALL' or 'PUT'
  S.lastExitIndex   = S.ltp;     // index price at moment of exit
  S.lastExitPremium = exitPremium; // option premium at moment of exit — for SL_FAIL re-entry gate

  // ── Exit quality classification ───────────────────────────────
  // Used by the re-entry guard in computeFnoSig to apply exit-type-aware rules.
  // Five values with distinct re-entry behaviours — checked in priority order.
  // Fix #24: exitReasonLow is already lowercased. All internal exit reason strings
  // passed to exitFnoPosition() must use lowercase keywords that match these patterns.
  // A mapping table is maintained below for reference — any new exit reason added
  // elsewhere in the codebase MUST include one of these trigger substrings.
  //
  //   SL_CHURN keywords  : 'churn', 'no-progress', 'stuck', '0.6r', 'fast loss',
  //                        'prem hh', 'spread widen', 'spread spike'
  //   SL_FAST_FAIL       : 'early collapse'
  //   SL_REVERSAL        : 'peak drawdown'
  //   SL_FAIL keywords   : 'sl', 'stop', 'ff:', 'breakout stalled', 'back in bands'
  //   PROFIT             : pnl > 0 (takes priority over reason string)
  var exitReasonLow = (reason || '').toLowerCase();
  // D2 Fix: PARTIAL exits mean the trade was working — classify as PROFIT so
  // re-entry uses the tight ATR×0.25 buffer, not the punishing SL_CHURN profile.
  var isPartialExit  = exitReasonLow.indexOf('partial') > -1;
  var isExitProfit   = combinedPnl > 0 || isPartialExit;  // partial = trade working
  var isExitChurn    = !isExitProfit && (
    exitReasonLow.indexOf('churn')        > -1 ||   // neutral churn killer
    exitReasonLow.indexOf('no-progress')  > -1 ||   // no-progress theta exit
    exitReasonLow.indexOf('stuck')        > -1 ||   // stuck trade (10-min timeout)
    exitReasonLow.indexOf('0.6r')         > -1 ||   // fast-loss guard
    exitReasonLow.indexOf('fast loss')    > -1 ||   // fast-loss guard alt label
    exitReasonLow.indexOf('prem hh')      > -1 ||   // premium HH failure (IV drag)
    exitReasonLow.indexOf('spread widen') > -1 ||   // spread+momentum deterioration
    exitReasonLow.indexOf('spread spike') > -1      // emergency Rule 3 — microstructure
  );
  var isExitFastFail = !isExitProfit && !isExitChurn && (
    exitReasonLow.indexOf('early collapse') > -1    // emergency Rule 1 — directional rejection
  );
  var isExitReversal = !isExitProfit && !isExitChurn && !isExitFastFail && (
    exitReasonLow.indexOf('peak drawdown') > -1     // emergency Rule 2 — momentum exhaustion
  );
  var isExitSLFail   = !isExitProfit && !isExitChurn && !isExitFastFail && !isExitReversal && (
    exitReasonLow.indexOf('sl')     > -1 ||         // any SL hit (premium, index, BB)
    exitReasonLow.indexOf('stop')   > -1 ||         // hard stop
    exitReasonLow.indexOf('ff:')    > -1 ||         // fast-failure exits
    exitReasonLow.indexOf('breakout stalled') > -1 ||
    exitReasonLow.indexOf('back in bands') > -1
  );
  S.lastExitQuality = isExitProfit   ? 'PROFIT'       :
                      isExitChurn    ? 'SL_CHURN'     :
                      isExitFastFail ? 'SL_FAST_FAIL' :
                      isExitReversal ? 'SL_REVERSAL'  :
                      isExitSLFail   ? 'SL_FAIL'      :
                                       'SL_CHURN';    // unknown: conservative default
  // Alert sound on exit
  if(isExitProfit) soundExitProfit(); else soundExitSL();

  // ── Trade Journal recording ───────────────────────────────────
  if(!isPartial){
    S.journal.push({
      date:      new Date().toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'}),
      // Fix #16: use pre-captured locals — S.fnoPos is null by this point
      entryTime: new Date(_journalEntryTime).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}),
      exitTime:  ts(),
      type:      optType,
      src:       _journalEntrySrc,
      entryPrem: _journalEntryPrem,
      exitPrem:  exitPremium,
      lots:      qty,
      pnl:       combinedPnl,        // Bug 7: combined P&L including all partial exits
      partialPnl:_journalPartialPnl, // Bug 7: partial-leg subtotal for reference
      result:    combinedPnl>0?'WIN':'LOSS',
      exitReason:reason||'',
      exitQuality:S.lastExitQuality,
      dayType:   S.dayType||'--',
      labBehavior: (typeof getActiveTestingLabBehavior === 'function' ? (getActiveTestingLabBehavior() || 'NATURAL_DEMO') : 'NATURAL_DEMO'),
      tradeMode: _journalTradeMode,  // Trading mode at entry (OPENING/TRANSITION/STRUCTURED)
      entrySrc:  _journalEntrySrc,
      indexEntry:_journalEntryIndex,
      indexExit: S.ltp,
      score:     _journalEntryScore,
      usedPremSL: getFnoCfg().premSL,
      entryProb: _journalEntryProb,
      edgeLotMult: _journalEdgeLotMult,
      aggressionMode: _journalAggressionMode,
      timeAggression: _journalTimeAggression,
      volState: _journalVolState,
      dynBeR: _journalDynBeR,
      dynPartialR: _journalDynPartialR,
      dynRunnerR: _journalDynRunnerR,
      sessionNetAtEntry: _journalSessionNet,
      // Smart ATR data - full context + breakdown for analysis
      atr_mult:   _journalAtrMult !== null ? _journalAtrMult.toFixed(2) : '--',
      atr_regime: _journalAtrLogData ? _journalAtrLogData.regime_bucket : '--',
      atr_regime_base: _journalAtrLogData ? _journalAtrLogData.regime_base : '--',
      atr_source_mod: _journalAtrLogData ? _journalAtrLogData.source_mod : '--',
      atr_score_mod: _journalAtrLogData ? _journalAtrLogData.score_mod : '--',
      atr_volume_mod: _journalAtrLogData ? _journalAtrLogData.volume_mod : '--',
      atr_adx_val: _journalAtrLogData ? _journalAtrLogData.adx_val : '--',
      entry_vol_ratio: _journalVolRatio !== null ? _journalVolRatio.toFixed(2) : '--',
      // ═══════════════════════════════════════════════════════════════
      // FIX #4: PHASE TRACKING DATA
      // ═══════════════════════════════════════════════════════════════
      phase: S.phaseAtEntry !== null ? S.phaseAtEntry : S.warmupPhase,
      liveCandles: S.liveCandleCount || 0,
      phaseAtExit: S.warmupPhase,
      // ═══════════════════════════════════════════════════════════════
      // REALISTIC COST MODEL — Estimated costs and net P&L
      // ═══════════════════════════════════════════════════════════════
      estEntryCost: _journalEntryCost,
      estExitCost: _journalExitCost,
      estRoundTripCost: _journalRoundTripCost,
      grossPnL: combinedPnl,
      estNetPnL: _journalNetPnL,
      economicResult: (_journalNetPnL > 0) ? 'NET_PROFIT' : 'NET_LOSS',
      // ═══════════════════════════════════════════════════════════════
      // SETUP-LEVEL ECONOMIC ANALYSIS
      // ═══════════════════════════════════════════════════════════════
      setupType: _journalSetupType,
      lotsTraded: _journalLots,
      holdTimeSeconds: +_journalHoldTime,
      mfe: +(_journalMFE.toFixed(2)),
      mae: +(_journalMAE.toFixed(2)),
      profitLeakPct: +(_journalProfitLeakRatio.toFixed(1))
    });
    var _closedTrade = S.journal[S.journal.length-1];
    recordEquityTrade(_closedTrade);
    renderJournal();
    // Auto-refresh perf stats / equity if those tabs are open
    if(_curBTab === 'perf') renderPerfStats();
    if(_curBTab === 'equity') renderEquityTab();
  }

  // ── Same-side escalation tracking ────────────────────────────
  // Record timestamps of loss exits per side for Step 7 escalation logic.
  // Only loss exits feed escalation — profit exits reset nothing (handled in computeFnoSig).
  var escalNow = Date.now();
  // Prune stale escalation timestamps (>30 min) to prevent unbounded growth
  var ESCAL_MAX_AGE = 30 * 60 * 1000;
  S._escalCallChurn    = S._escalCallChurn.filter(function(ts){ return escalNow - ts < ESCAL_MAX_AGE; });
  S._escalPutChurn     = S._escalPutChurn.filter(function(ts){ return escalNow - ts < ESCAL_MAX_AGE; });
  S._escalCallFastFail = S._escalCallFastFail.filter(function(ts){ return escalNow - ts < ESCAL_MAX_AGE; });
  S._escalPutFastFail  = S._escalPutFastFail.filter(function(ts){ return escalNow - ts < ESCAL_MAX_AGE; });
  if(!isExitProfit && !isPartial){
    var churnArr    = optType==='CALL' ? S._escalCallChurn    : S._escalPutChurn;
    var fastFailArr = optType==='CALL' ? S._escalCallFastFail : S._escalPutFastFail;

    if(S.lastExitQuality === 'SL_CHURN'){
      churnArr.push(escalNow);
      if(optType==='CALL') S._escalCallChurn    = churnArr;
      else                 S._escalPutChurn     = churnArr;
    } else if(S.lastExitQuality === 'SL_FAST_FAIL'){
      fastFailArr.push(escalNow);
      if(optType==='CALL') S._escalCallFastFail = fastFailArr;
      else                 S._escalPutFastFail  = fastFailArr;
      // Fix #21: also check if this SL_FAST_FAIL follows a recent SL_REVERSAL → side lock.
      // Previously this check only ran in the SL_FAIL branch below, making SL_FAST_FAIL
      // unable to trigger the lock even though the comment said it should. Now both paths check.
      var revTsFF = optType==='CALL' ? S._escalCallReversal : S._escalPutReversal;
      if(revTsFF > 0 && (escalNow - revTsFF) < 30 * 60 * 1000){
        var _demoLockProfFF = getTrueDemoTestProfile();
        var lockUntilFF = escalNow + _demoLockProfFF.sideLockMs;
        if(optType==='CALL'){ S._sideLockCall = lockUntilFF; }
        else                { S._sideLockPut  = lockUntilFF; }
        addLog('warn','🔒 SIDE LOCK ['+optType+'] — SL_REVERSAL followed by SL_FAST_FAIL within 30min'+
               ' | Locking '+optType+' re-entries for '+_demoLockProf.sideLockLabel+
               ' | Unlock at '+new Date(lockUntilFF).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})+' IST');
        toast('warn','🔒 '+optType+' side locked '+_demoLockProf.sideLockLabel+' — reversal + fast-fail');
      }
    } else if(S.lastExitQuality === 'SL_REVERSAL'){
      // Rule 7c: record the reversal timestamp for the side
      if(optType==='CALL') S._escalCallReversal = escalNow;
      else                 S._escalPutReversal  = escalNow;
    } else if(S.lastExitQuality === 'SL_FAIL'){
      // Fix #21: removed '|| SL_FAST_FAIL' — SL_FAST_FAIL is handled in its own branch above.
      // SL_FAIL after a recent SL_REVERSAL → trigger side lock (Rule 7c)
      var revTs = optType==='CALL' ? S._escalCallReversal : S._escalPutReversal;
      if(revTs > 0 && (escalNow - revTs) < 30 * 60 * 1000){
        var _demoLockProf = getTrueDemoTestProfile();
        var lockUntil = escalNow + _demoLockProf.sideLockMs;
        if(optType==='CALL'){ S._sideLockCall = lockUntil; }
        else                { S._sideLockPut  = lockUntil; }
        addLog('warn','🔒 SIDE LOCK ['+optType+'] — SL_REVERSAL followed by SL_FAIL within 30min'+
               ' | Locking '+optType+' re-entries for '+_demoLockProf.sideLockLabel+
               ' | Unlock at '+new Date(lockUntil).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})+' IST');
        toast('warn','🔒 '+optType+' side locked '+_demoLockProf.sideLockLabel+' — repeated reversal loss');
      }
    }
  }
  // Reset ALL signal counters on exit — prevents stale confirmed signal from
  // immediately re-triggering on the next engine tick after cooldown
  S.fnoSigCount = {CALL:0, PUT:0, EXIT_CALL:0, EXIT_PUT:0};

  // ── Smart Cooldown: duration varies by exit type ─────────────
  //
  //   STUCK EXIT (time-based, not directional):
  //     → 2 min — not a directional loss, market just went nowhere
  //
  //   PROFIT EXIT (RSI/BB target reached, won the trade):
  //     → 90 sec base — trend ran its course, wait for next setup
  //     → 60 sec if EMA strongly separated (gap > 0.20% of price)
  //         strong trend likely continuing, allow quicker re-entry on pullback
  //
  //   All other exits (SL hits handled by consecLosses separately):
  //     → 3 min (unchanged default)
  //
  //   All timers still require market condition change before lifting.
  //
  var profitExitReasons = ['RSI_OB','RSI TRAIL','TRAIL SL','RSI_BULL','BB_MID',
                           'BB_TARG','BREAK-EVEN','RSI EXIT','SQ-OFF','INDEX SL','TARGET',
                           'RSI≥','RSI_P1 EXIT','RSI_P2 EXIT',
                           'EMA bull structure','EMA bear structure',
                           'TREND_CONT EXIT','VWAP lost','VWAP reclaimed',
                           'RSI_P1 PUT EXIT','RSI_P2 PUT EXIT'];
  var isStuckExit   = reason && reason.indexOf('STUCK') > -1;
  var isProfitExit  = pnl > 0 && profitExitReasons.some(function(r){
                        return reason && reason.indexOf(r) > -1;
                      });
  // Dynamic cooldown based on outcome and consecutive loss streak:
  // WIN  (clean profit exit)     → 10 seconds — re-enter quickly on momentum
  // WIN  (profit + strong trend) → 10 seconds — trend still intact
  // WIN  (profit, weak trend)    → 30 seconds — let market breathe briefly
  // LOSS (first)                 → 3 minutes  — default recovery time
  // LOSS (2nd consecutive)       → 4 minutes  — escalate caution
  // LOSS (3rd+ consecutive)      → 5 minutes  — maximum caution

  // Fix #18: compute cdE9/cdE20 HERE, before they are used in cdEmaGapPct below.
  var allCdl   = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var cdPrices = allCdl.map(function(c){ return c.c; });
  var cdR9     = cdPrices.length >= 10 ? rsi(cdPrices, 9) : 50;
  var cdE9     = ema(cdPrices, 9);
  var cdE20    = ema(cdPrices, 20);
  var cdVwap   = vwap(
    S.candles.filter(function(c){ return !c.historical; }).concat(S.candleCur ? [S.candleCur] : []).map(function(c){ return c.c; }),
    S.candles.filter(function(c){ return !c.historical; }).concat(S.candleCur ? [S.candleCur] : []).map(function(c){ return c.v; })
  );

  var cdEmaGapPct = (cdE9 && cdE20 && cdE20 > 0)
                    ? Math.abs(cdE9 - cdE20) / cdE20 * 100
                    : 0;
  var strongTrend = cdEmaGapPct > 0.20;

  // consecLosses already incremented above for this trade
  var _consec = S.consecLosses || 0;

  var isFastFailExit = (S.lastExitQuality === 'SL_FAST_FAIL');

  var _trueDemo = isTrueDemoMode();
  var cdMs, cdLabel;
  if(isProfitExit){
    // WIN — short cooldown to re-enter on continuation
    cdMs   = 10 * 1000;  // 10 seconds
    cdLabel = '10s (profit — re-entry window open)';
  } else if(isStuckExit){
    cdMs   = _trueDemo ? 20 * 1000 : 2 * 60 * 1000;
    cdLabel = _trueDemo ? '20s (true demo stuck exit — fast test cycle)' : '2min (stuck exit)';
  } else if(isFastFailExit){
    // SL_FAST_FAIL (Emergency Rule 1 — early collapse within 2 min):
    // Market immediately rejected the entry with strong directional force.
    // This is useful signal — the move ran hard, condition changes arrive fast.
    // 3-min timer was wrong here: on 2026-04-03 the condition was met 17s after
    // exit, leaving 163s of dead time before the engine could re-evaluate.
    // 60s gives 2 candle closes to confirm new structure before re-entry.
    // Consecutive-loss escalation still applies on top if _consec >= 2.
    // Exception: if this exit is from a WATCH MODE entry (post-reversal RSI_P1),
    // use 30s — the watch mode already confirmed the structural reversal, a
    // second fast-fail here means the reversal was also false (chop), not that
    // the system needs to wait longer. The system returns to inactive after this.
    var _isWatchModeExit = !!(S._watchModeEntryActive);
    S._watchModeEntryActive = false; // consume the flag
    if(_trueDemo){
      cdMs   = (_consec >= 3 ? 75 * 1000 :
                _consec === 2 ? 45 * 1000 :
                _isWatchModeExit ? 10 * 1000 :
                                15 * 1000);
      cdLabel = _consec >= 3 ? '75s ('+_consec+' consec losses override — fast-fail | true demo)' :
                _consec === 2 ? '45s ('+_consec+' consec losses override — fast-fail | true demo)' :
                _isWatchModeExit ? '10s (watch-mode fast-fail | true demo)' :
                                '15s (fast-fail — immediate rejection | true demo)';
    } else {
      cdMs   = (_consec >= 3 ? 5 * 60 * 1000 :
                _consec === 2 ? 4 * 60 * 1000 :
                _isWatchModeExit ? 30 * 1000 :
                                60 * 1000);
      cdLabel = _consec >= 3 ? '5min ('+_consec+' consec losses override — fast-fail)' :
                _consec === 2 ? '4min ('+_consec+' consec losses override — fast-fail)' :
                _isWatchModeExit ? '30s (watch-mode entry fast-fail — reversal was false)' :
                                '60s (fast-fail — immediate rejection)';
    }
  } else if(_consec >= 3){
    cdMs   = _trueDemo ? 75 * 1000 : 5 * 60 * 1000;
    cdLabel = _trueDemo ? '75s ('+_consec+' consecutive losses — max caution | true demo)'
                        : '5min ('+_consec+' consecutive losses — max caution)';
  } else if(_consec === 2){
    cdMs   = _trueDemo ? 45 * 1000 : 4 * 60 * 1000;
    cdLabel = _trueDemo ? '45s ('+_consec+' consecutive losses — elevated caution | true demo)'
                        : '4min ('+_consec+' consecutive losses — elevated caution)';
  } else {
    cdMs   = _trueDemo ? 30 * 1000 : 3 * 60 * 1000;
    cdLabel = _trueDemo ? '30s (default | true demo fast cycle)' : '3min (default)';
  }
  S.cooldownUntil = Date.now() + cdMs;
  var _exitSide = exitedSide || (S.fnoPos && S.fnoPos.type ? S.fnoPos.type : null);
  if(_exitSide){
    var _oppSide = _exitSide === 'CALL' ? 'PUT' : 'CALL';
    if(HIGH_WR_MODE){
      if(pnl > 0){
        S.sideCooldown[_exitSide] = Date.now() + 15000;
      } else {
        S.sideCooldown[_exitSide] = Date.now() + 45000;
        S.sideCooldown[_oppSide] = Date.now() + 12000;
      }
    } else {
      S.sideCooldown[_exitSide] = Date.now() + cdMs;
      S.sideCooldown[_oppSide] = Date.now() + Math.min(15000, Math.round(cdMs * 0.3));
    }
  }
  addLog('fno','⏱ Cooldown set: '+cdLabel+' | exit: '+reason+' | P&L ₹'+pnl.toFixed(0));
  if(HIGH_WR_MODE && exitedSide && pnl > 0){
    S.sameSideProfitLockUntil[exitedSide] = Date.now() + 90000;
    addLog('fno','🔒 Same-side profit lock armed for '+exitedSide+' (90s)');
  }
  S.lastExitMeta = { side: exitedSide, pnl: pnl, reason: reason, ts: Date.now() };
  postRuntimeEvent('POSITION_EXIT',{ side:exitedSide||'', symbol:sym||'', reason:reason||'', payload:{ pnl:pnl, combinedPnl:combinedPnl, exitPremium:exitPremium, entryPremium:_journalEntryPrem, holdSecs:+_journalHoldTime } });
  S.pendingEntry = null;
  if(STABILITY_MODE && exitedSide){
    var _stabNow = Date.now();
    if(isFastFailExit){
      var _ffMs = ((S.strats && S.strats.postFailLockMs) || 20000);
      S.postFailLockUntil[exitedSide] = Math.max(S.postFailLockUntil[exitedSide] || 0, _stabNow + _ffMs);
      addLog('fno','🛑 Stability post-fail lock armed for '+exitedSide+' ('+Math.round(_ffMs/1000)+'s)');
    }
    if(/EMA_FLAT|VWAP reclaimed|VWAP lost|structure lost/i.test(String(reason||''))){
      var _flatMs = ((S.strats && S.strats.flatMarketLockMs) || 15000);
      S.flatMarketLockUntil[exitedSide] = Math.max(S.flatMarketLockUntil[exitedSide] || 0, _stabNow + _flatMs);
      addLog('fno','🧊 Stability flat-memory lock armed for '+exitedSide+' ('+Math.round(_flatMs/1000)+'s)');
    }
  }

  // Snapshot market state AT EXIT — used to detect condition change
  // Cooldown only lifts when 3min passed AND at least one condition has changed
  // (cdPrices/cdR9/cdE9/cdE20/cdVwap already computed above)
  // Swing high/low: highest high and lowest low of last 3 closed candles
  var last3 = S.candles.slice(-3);
  var cdSwingHigh = last3.length > 0 ? Math.max.apply(null, last3.map(function(c){ return c.h; })) : S.ltp;
  var cdSwingLow  = last3.length > 0 ? Math.min.apply(null, last3.map(function(c){ return c.l; })) : S.ltp;

  S._cdSnap = {
    rsi:       cdR9,
    rsiAbove50: cdR9 !== null && cdR9 > 50,   // which side of 50 at exit
    emaBull:   cdE9 && cdE20 && cdE9 > cdE20, // EMA trend at exit
    aboveVwap: cdVwap ? S.ltp > cdVwap : null, // VWAP side at exit
    vwap:      cdVwap,
    swingHigh: cdSwingHigh,                    // structure reference
    swingLow:  cdSwingLow,
    condMet:   false,                          // flips true when condition changes
    condDesc:  '',                             // what changed
    candles:   S.candles.length,               // candle count at exit
  };

  // ── WATCH MODE: detect reversal-then-recovery after TREND_CONT fast-fail ─
  // Pattern identified on 2026-04-03: after a TREND_CONT SL_FAST_FAIL on
  // BANKNIFTY, the market often continues in the opposite direction (confirming
  // the entry was wrong) then forms a genuine RSI_P1 reversal structure.
  // In the 04:58 session: CALL failed → index fell 326pts (RSI 55→36) →
  // then rallied 534pts (RSI 36→69) — a clean RSI_P1 CALL entry at RSI 49
  // (05:04:00) would have captured the move.
  // WATCH MODE tracks RSI after a fast-fail:
  //   Step 1: RSI drops further (confirms the initial direction was wrong)
  //   Step 2: RSI forms a trough (below 42 for CALL fail, above 58 for PUT fail)
  //   Step 3: RSI crosses back through the RSI_P1 threshold (45 for CALL, 55 for PUT)
  //           with VWAP genuinely confirmed (no soft permission)
  //   Step 4: fire RSI_P1 entry with a 30s cooldown gate instead of standard 60-240s
  // Only activated on BANKNIFTY TREND_CONT SL_FAST_FAIL — the specific pattern
  // that produced the missed 05:04 opportunity. Does not activate on RSI_P1,
  // RSI_P2, or NIFTY exits. Does not activate when consecutive losses >= 2
  // (session aggression system takes precedence at that point).
  var _isTrendContFastFail = isFastFailExit &&
      (getOpenTradeSetupType(S.fnoPos) || '').indexOf('TREND_CONT') === 0 &&
      S.index === 'BANKNIFTY' &&
      (S.consecLosses || 0) < 2;

  if(_isTrendContFastFail){
    var _exitDir = (getOpenTradeSetupType(S.fnoPos) || '').indexOf('CALL') >= 0 ? 'CALL' : 'PUT';
    S._watchMode = {
      active:     true,
      direction:  _exitDir,           // original trade direction
      troughHit:  false,              // has RSI formed a trough?
      troughRsi:  null,               // deepest RSI seen after exit
      rsiThresh:  _exitDir === 'CALL' ? 42 : 58, // trough threshold
      crossThresh: _exitDir === 'CALL' ? 45 : 55, // RSI_P1 entry cross
      entryDir:   _exitDir,           // entry direction on recovery (same — reversed then came back)
      vwapAtExit: cdVwap,
      startedAt:  Date.now(),
      expiresAt:  Date.now() + 10 * 60 * 1000, // 10 min max window
    };
    addLog('fno','👁 WATCH MODE activated — tracking RSI_P1 reversal after TREND_CONT fast-fail | '+
           'direction: '+_exitDir+' | trough target RSI '+(  _exitDir === 'CALL' ? '≤42' : '≥58')+
           ' then cross '+(  _exitDir === 'CALL' ? '45' : '55')+' with hard VWAP | expires 10min');
  } else {
    S._watchMode = { active: false };
  }

  S.rsiPeak = 0;
  var cdEndStr = new Date(S.cooldownUntil).toLocaleTimeString('en-GB',{
    timeZone:'Asia/Kolkata', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false
  });
  addLog('fno','⏳ Smart cooldown — '+cdLabel+' + market condition change required | earliest: '+cdEndStr+' IST');
  addLog('fno','   Snapshot: RSI:'+( cdR9?cdR9.toFixed(1):'--')+
               ' | EMA:'+(cdE9&&cdE20?( cdE9>cdE20?'BULL':'BEAR'):'--')+
               ' | VWAP:'+(cdVwap?(S.ltp>cdVwap?'ABOVE':'BELOW'):'--')+
               ' | Swing H:'+cdSwingHigh.toFixed(0)+' L:'+cdSwingLow.toFixed(0));
  var pb=document.getElementById('pb');pb.textContent='FLAT';pb.className='pbadge pflat';
  t('sp','--');t('se','--');
  S.orders.unshift({time:ts(),sym:sym,type:'SELL',qty:qty,price:exitPremium,seg:'FNO',st:st,id:oid,pnl:pnl});
  renderOrders();renderPnl();
}

function manOrd(txn){
  if(S.mode==='cash') execCashOrd(txn,+document.getElementById('mq').value||1,'MANUAL');
  else toast('warn','Manual F&O orders: use BUY/SELL directly via Groww app for safety');
}

// ═══════════════════════════════════════════════════════════════
// STOP LOSS SYSTEM
// ═══════════════════════════════════════════════════════════════
function setSLType(type){
  S.slType=type;
  ['fixed','pct','atr'].forEach(function(k){document.getElementById('sl-type-'+k).classList.toggle('on',k===type);});
  document.getElementById('sl-fixed-grp').style.display=type==='fixed'?'block':'none';
  document.getElementById('sl-pct-grp').style.display=type==='pct'?'block':'none';
  document.getElementById('sl-atr-grp').style.display=type==='atr'?'block':'none';
  updateRR();
}

function computeSL(entry,atrV){
  if(S.slType==='fixed') return +document.getElementById('sl-price').value||0;
  if(S.slType==='pct'){var p=+document.getElementById('sl-pct').value||1.5;return+(entry*(1-p/100)).toFixed(2);}
  var m=+document.getElementById('sl-atr-mult').value||1.5;return+(entry-m*(atrV||entry*0.01)).toFixed(2);
}
function computeTG(entry){return +document.getElementById('tg-price').value||0;}

function updateRR(){
  var entry=S.entry||S.ltp||1000,atrV=atr(S.prices,14)||entry*0.01;
  var sl=computeSL(entry,atrV),tg=computeTG(entry);
  if(sl>0&&tg>0&&sl<entry&&tg>entry){var risk=entry-sl,rew=tg-entry;document.getElementById('rr-display').value='1 : '+(rew/risk).toFixed(1);}
  else document.getElementById('rr-display').value='--';
}

function armSL(entry,atrV){
  S.slPrice=computeSL(entry,atrV);S.tgPrice=computeTG(entry);S.slArmed=true;
  var badge=document.getElementById('sl-badge');badge.textContent='ARMED';badge.className='ib isell';
  var badge2=document.getElementById('sl-badge2');if(badge2){badge2.textContent='ARMED';badge2.className='ib isell';}
  t('sl-entry-disp','₹'+entry.toFixed(2));
  t('sl-price-disp',S.slPrice>0?'₹'+S.slPrice.toFixed(2):'Not set');
  t('tg-price-disp',S.tgPrice>0?'₹'+S.tgPrice.toFixed(2):'Not set');
  document.getElementById('sl-price-disp').className='sl-val '+(S.slPrice>0?'armed':'none');
  document.getElementById('tg-price-disp').className='sl-val '+(S.tgPrice>0?'target-armed':'none');
  document.getElementById('sl-hit-msg').style.display='none';
  document.getElementById('tg-hit-msg').style.display='none';
  
  t('se-sl',S.slPrice>0?'₹'+S.slPrice.toFixed(2):'--');
  t('se-tg',S.tgPrice>0?'₹'+S.tgPrice.toFixed(2):'--');
  // Show profit target in live status
  if(S.slPrice>0){
    addLog('warn','🛡 SL ARMED @ ₹'+S.slPrice.toFixed(2)+(S.tgPrice>0?' | Target ₹'+S.tgPrice.toFixed(2):''));
  } else if(S.mode==='fno'){
    var cfg=getFnoCfg();
    addLog('fno','🛡 Premium SL '+cfg.premSL+'% active (no manual SL needed for F&O)');
  } else {
    addLog('warn','⚠ No SL set — position unprotected!');
  }
  updateRR();
}

function disarmSL(){
  S.slArmed=false;S.slPrice=0;S.tgPrice=0;
  var badge=document.getElementById('sl-badge');badge.textContent='INACTIVE';badge.className='ib ihold';
  var badge2=document.getElementById('sl-badge2');if(badge2){badge2.textContent='INACTIVE';badge2.className='ib ihold';}
  t('sl-entry-disp','--');t('sl-price-disp','--');t('tg-price-disp','--');
  t('sl-ltp-disp','--');t('sl-dist-disp','--');t('tg-dist-disp','--');
  t('sl-upnl-disp','₹0.00');t('sl-upnl-disp2','₹0.00');
  document.getElementById('sl-price-disp').className='sl-val none';
  document.getElementById('tg-price-disp').className='sl-val none';
  t('se-sl','--');t('se-tg','--');
}

function getTradeManagementProfile(pos){
  pos = pos || S.fnoPos || {};
  var src = String(pos.setupType || pos.source || '');
  var intel = pos.positionIntel || {};
  var isRange = src.indexOf('RANGE_REV_') === 0 || intel.profile === 'RANGE_SCALP';
  var isTrend = src.indexOf('TREND_CONT_') === 0 || intel.profile === 'RUNNER';

  if(isRange){
    return {
      label:'RANGE_REVERSAL',
      protectAfterProofMs:7000,
      protectMinHoldMs:14000,
      milestoneR:0.55,
      fadeMinAgeSecs:7,
      fadeRetracePctSoft:6,
      fadeRetracePctHard:8,
      proofNeedStructure:false
    };
  }

  if(isTrend){
    return {
      label:'TREND_CONTINUATION',
      protectAfterProofMs:18000,
      protectMinHoldMs:32000,
      milestoneR:0.90,
      fadeMinAgeSecs:16,
      fadeRetracePctSoft:10,
      fadeRetracePctHard:13,
      proofNeedStructure:true
    };
  }

  return {
    label:'BALANCED',
    protectAfterProofMs:12000,
    protectMinHoldMs:25000,
    milestoneR:0.75,
    fadeMinAgeSecs:10,
    fadeRetracePctSoft:7,
    fadeRetracePctHard:10,
    proofNeedStructure:true
  };
}

async function checkSLTG(){
  // F&O premium SL — runs every price tick (3s) for faster protection
  if(S.mode==='fno' && S.fnoPos){
    var curPrem   = getOpenPositionPremium();
    var entryPrem = S.fnoPos.entryPrice;
    if(curPrem>0 && entryPrem>0){
      
      // Exit state machine owns trade maturity, early failure, thesis invalidation,
      // proof/protection transitions, and post-proof fade. Partials/trailing logic
      // below still executes after the state engine updates compat flags.
      if(typeof syncExitEngineLifecycle === 'function'){
        syncExitEngineLifecycle(S.fnoPos);
      }
      if(typeof runExitStateMachine === 'function'){
        var _smDecision = runExitStateMachine(S.fnoPos);
        if(_smDecision && _smDecision.shouldExit){
          await executeExitStateMachineDecision(S.fnoPos, _smDecision);
          return;
        }
      }
      if(typeof runProfitConversionEngine === 'function'){
        var _pcDecision = runProfitConversionEngine(S.fnoPos);
        if(_pcDecision && _pcDecision.shouldAct){
          var _pcExited = await executeProfitConversionDecision(S.fnoPos, _pcDecision);
          if(_pcExited) return;
        }
      }

      // ── Rule 3: Trailing index SL for runner (post-partial exit) ─────────
      // After partial exit, the remaining lots are the "runner" — held for
      // 2R+ target. The static breakeven SL lets the trade give back all profit
      // if the index reverses sharply after making a new post-entry extreme.
      // This rule trails the index SL to (best index level + ATR buffer) for PUT
      // and (best index level - ATR buffer) for CALL, locking in profit as the
      // trade moves further in the winning direction.
      if(S.partialExitDone && !S.exitPending && S.fnoPos && S.fnoPos.remainQty > 0){
        var _atr14Trail = trueAtr(S.candles, 14) || (S.fnoPos.riskIndexPts || 50);
        var _piTrail = (S.fnoPos && S.fnoPos.positionIntel) ? S.fnoPos.positionIntel : null;
        var _trailAtrMult = _piTrail ? _piTrail.trailAtrMult : 0.75;
        var _trailBuffer = Math.max(30, _atr14Trail * _trailAtrMult);
        var _curIdx = S.ltp;

        if(S.fnoPos.type === 'PUT'){
          // For PUT: index falling = winning. Trail SL downward.
          // Track lowest index seen since entry
          var _bestIdx = S._postEntryIndexLow || _curIdx;
          if(_curIdx < _bestIdx || S._postEntryIndexLow === 0){
            S._postEntryIndexLow = _curIdx;
            _bestIdx = _curIdx;
          }
          // New trailing SL = best index level + buffer (above the low)
          var _newTrailSL = _bestIdx + _trailBuffer;
          // Only tighten SL — never loosen it back up
          if(_newTrailSL < S.fnoIndexSL){
            var _oldSL = S.fnoIndexSL;
            S.fnoIndexSL = +(_newTrailSL).toFixed(2);
            logSignalOncePerCandle('profit','TRAIL_SL_PUT',
              '📉 Trail SL tightened (PUT runner): ₹'+_oldSL.toFixed(0)+
              ' → ₹'+S.fnoIndexSL.toFixed(0)+
              ' | Low:₹'+_bestIdx.toFixed(0)+' + buffer:'+_trailBuffer.toFixed(0)+'pts');
          }
        } else {
          // For CALL: index rising = winning. Trail SL upward.
          var _bestIdxCall = S._postEntryIndexHigh || _curIdx;
          if(_curIdx > _bestIdxCall){
            S._postEntryIndexHigh = _curIdx;
            _bestIdxCall = _curIdx;
          }
          // New trailing SL = best index level - buffer (below the high)
          var _newTrailSLCall = _bestIdxCall - _trailBuffer;
          // Only tighten SL — never loosen it back down
          if(_newTrailSLCall > S.fnoIndexSL){
            var _oldSLCall = S.fnoIndexSL;
            S.fnoIndexSL = +(_newTrailSLCall).toFixed(2);
            logSignalOncePerCandle('profit','TRAIL_SL_CALL',
              '📈 Trail SL tightened (CALL runner): ₹'+_oldSLCall.toFixed(0)+
              ' → ₹'+S.fnoIndexSL.toFixed(0)+
              ' | High:₹'+_bestIdxCall.toFixed(0)+' - buffer:'+_trailBuffer.toFixed(0)+'pts');
          }
        }
      }

      // Continue with existing SL checks...
      var cfg2      = getFnoCfg();

      var premDrop  = ((entryPrem-curPrem)/entryPrem)*100;
      // Fix #19 + #22: use remainQty (actual open contracts) not qty (original total).
      // After a partial exit qty is stale; remainQty reflects what we still hold.
      var tradeLoss = (curPrem-entryPrem)*S.fnoPos.remainQty; // negative = loss

      // Fix #19: hard stop reads from cfg2.loss (user-configurable daily loss field)
      // rather than a hardcoded ₹500 that cannot be adjusted.
      // Use tradeHardStop (per-trade limit) — independent from the daily loss limit.
      var hardStopLimit = cfg2.tradeHardStop || cfg2.loss || 500;
      if(tradeLoss < -hardStopLimit){
        addLog('err','🛑 HARD STOP — Trade loss ₹'+Math.abs(tradeLoss).toFixed(0)+' exceeded per-trade limit ₹'+hardStopLimit);
        toast('err','🛑 Hard stop ₹'+hardStopLimit+' — Auto exit');
        await exitFnoPosition('HARD STOP ₹'+hardStopLimit); return;
      }
      // ── PREMIUM SL WITH COOLDOWN & CONFIRMATION ──────────────────
      // NEW LOGIC v7.2.0:
      // Before BE shift:
      //   0-30 sec: Ignore premium SL completely
      //   30-60 sec: Premium floor 25% (allow 25% drop before checking)
      //   60-90 sec: Premium floor 22.5%
      //   90+ sec: Premium floor 20% (normal)
      // All time windows (except 0-30s) require BOTH:
      //   - Premium SL floor breached
      //   - Index moved 0.35R against trade OR structure failed
      //
      // After BE shift:
      //   - Normal exit: 30% collapse + structure failed
      //   - Catastrophic: 35% collapse exits unconditionally
      
      var tradeAgeSeconds = (Date.now() - S.fnoPos.entryTimestamp) / 1000;
      var premSLTriggered = false;
      var premSLReason = '';
      
      if(!S.fnoPos.beSLShifted){
        // BEFORE BE SHIFT - Cooldown logic with floors
        var premSLFloor;
        
        if(tradeAgeSeconds < BE_SL_CONFIG.premSLIgnoreSeconds){
          // 0-30 sec: Ignore premium SL completely
          premSLFloor = null;
        } else if(tradeAgeSeconds < BE_SL_CONFIG.premSLFloor1Seconds){
          // 30-60 sec: 25% floor
          premSLFloor = BE_SL_CONFIG.premSLFloor1;
        } else if(tradeAgeSeconds < BE_SL_CONFIG.premSLFloor2Seconds){
          // 60-90 sec: 22.5% floor
          premSLFloor = BE_SL_CONFIG.premSLFloor2;
        } else {
          // 90+ sec: 20% floor (normal)
          premSLFloor = BE_SL_CONFIG.premSLFloorNormal;
        }
        
        if(premSLFloor !== null){
          var slThresholdPrem = entryPrem * premSLFloor;
          var premSLFloorBreach = curPrem <= slThresholdPrem;
          var premDropPct = ((entryPrem - curPrem) / entryPrem) * 100;
          
          if(premSLFloorBreach){
            // Premium floor breached - check index confirmation
            var entIdx = S.fnoPos.entryIndex;
            var riskPts = S.fnoPos.riskIndexPts;  // Use index risk
            var indexConfirmR = BE_SL_CONFIG.indexConfirmR; // 0.35R
            
            var indexMovedAgainst = (S.fnoPos.type === 'CALL')
              ? S.ltp <= entIdx - (riskPts * indexConfirmR)
              : S.ltp >= entIdx + (riskPts * indexConfirmR);
            
            // Structure failed = both EMA and VWAP wrong direction
            var closes = S.candles ? S.candles.map(function(c){return c.c;}) : [];
            var ema9 = closes.length ? ema(closes, 9) : null;
            var ema20 = closes.length ? ema(closes, 20) : null;
            
            if(ema9 == null || ema20 == null){
              warnOnce('EMA_UNAVAILABLE', '⚠️ EMA unavailable — skipping EMA/VWAP structure confirmation', 60000);
              return;
            }
            
            var vwapVal = getIntradayVwap();
            if(vwapVal == null) vwapVal = rebuildIntradayVwap(S.candles);
            
            if(vwapVal == null){
              warnOnce('VWAP_UNAVAILABLE', '⚠️ VWAP unavailable — skipping VWAP structure confirmation', 60000);
              var structureFailed = (S.fnoPos.type === 'CALL')
                ? (ema9 < ema20)
                : (ema9 > ema20);
            } else {
              var structureFailed = (S.fnoPos.type === 'CALL')
                ? (ema9 < ema20 && S.ltp < vwapVal)
                : (ema9 > ema20 && S.ltp > vwapVal);
            }
            
            if(indexMovedAgainst || structureFailed){
              premSLTriggered = true;
              var confirmType = indexMovedAgainst ? 'Index -'+indexConfirmR+'R' : 'Structure fail';
              premSLReason = 'Premium SL '+premDropPct.toFixed(1)+'% (floor '+(premSLFloor*100).toFixed(1)+'%) + '+confirmType;
            } else {
              // Premium hit but index/structure holding - log warning but don't exit
              addLog('fno','⚠️ Premium SL touched (-'+premDropPct.toFixed(1)+'%) but index holding structure - staying in');
            }
          }
        }
        
      } else {
        // AFTER BE SHIFT - Two-tier exit logic
        
        // Normal exit: 30% collapse + structure failed
        var normalCollapse = curPrem <= entryPrem * BE_SL_CONFIG.postBENormalCollapse;
        
        var closes = S.candles ? S.candles.map(function(c){return c.c;}) : [];
        var ema9 = closes.length ? ema(closes, 9) : null;
        var ema20 = closes.length ? ema(closes, 20) : null;
        
        if(ema9 == null || ema20 == null){
          warnOnce('EMA_UNAVAILABLE', '⚠️ EMA unavailable — skipping EMA/VWAP structure confirmation', 60000);
          return;
        }
        
        var vwapVal = getIntradayVwap();
        if(vwapVal == null) vwapVal = rebuildIntradayVwap(S.candles);
        
        if(vwapVal == null){
          warnOnce('VWAP_UNAVAILABLE', '⚠️ VWAP unavailable — skipping VWAP structure confirmation', 60000);
          var structureFailed = (S.fnoPos.type === 'CALL')
            ? (ema9 < ema20)
            : (ema9 > ema20);
        } else {
          var structureFailed = (S.fnoPos.type === 'CALL')
            ? (ema9 < ema20 && S.ltp < vwapVal)
            : (ema9 > ema20 && S.ltp > vwapVal);
        }
        
        if(normalCollapse && structureFailed){
          premSLTriggered = true;
          premSLReason = 'Premium 30% collapse + structure failed (post-BE)';
        }
        
        // Catastrophic fallback: 35% collapse exits unconditionally
        var catastrophicCollapse = curPrem <= entryPrem * BE_SL_CONFIG.postBECatastrophic;
        if(catastrophicCollapse){
          premSLTriggered = true;
          var dropPct = ((entryPrem - curPrem) / entryPrem) * 100;
          premSLReason = 'Premium catastrophic collapse '+dropPct.toFixed(1)+'% (post-BE unconditional)';
        }
      }
      
      // Execute premium SL exit if triggered
      if(premSLTriggered){
        addLog('err','⛔ '+premSLReason+' | Entry:₹'+entryPrem.toFixed(2)+' Now:₹'+curPrem.toFixed(2)+' Loss:₹'+Math.abs(tradeLoss).toFixed(0));
        toast('err','⛔ '+premSLReason);
        await exitFnoPosition(premSLReason); return;
      }
    }

    // ── INDEX PRICE SL — ATR×1.5 from entry (every 3 seconds) ──
    // Checks the NIFTY/BANKNIFTY/SENSEX index price, not option premium
    // Eliminates theta/IV noise from SL decisions
    if(S.fnoIndexSL > 0 && S.ltp > 0){
      var indexSLHit = false;
      var indexSLMsg = '';

      if(S.fnoPos.type==='CALL' && S.ltp <= S.fnoIndexSL){
        // Index fell to or below CALL SL level
        indexSLHit = true;
        indexSLMsg = '📉 INDEX SL HIT ('+S.fnoIndexSLType+') — '+
                     S.index+' ₹'+S.ltp.toFixed(0)+
                     ' ≤ SL ₹'+S.fnoIndexSL.toFixed(0)+
                     ' | Entry was ₹'+S.fnoPos.entryIndex.toFixed(0);
      }
      if(S.fnoPos.type==='PUT' && S.ltp >= S.fnoIndexSL){
        // Index rose to or above PUT SL level
        indexSLHit = true;
        indexSLMsg = '📈 INDEX SL HIT ('+S.fnoIndexSLType+') — '+
                     S.index+' ₹'+S.ltp.toFixed(0)+
                     ' ≥ SL ₹'+S.fnoIndexSL.toFixed(0)+
                     ' | Entry was ₹'+S.fnoPos.entryIndex.toFixed(0);
      }

      if(indexSLHit){
        // ═══════════════════════════════════════════════════════════════
        // FIX #1: SL BUFFER & INDEX CONFIRMATION
        // FIX #2: CONFIRMED SL LOGIC (first touch arms pending, second confirmed touch exits)
        // ═══════════════════════════════════════════════════════════════
        
        // Check 1: Smart SL buffer — ignore only small noise, not genuine invalidation
        var _entryIdx = S.fnoPos.entryIndex || S.indexAtEntry || 0;
        var _riskPts = S.fnoPos.riskIndexPts || 0;
        var _curPrem = getOpenPositionPremium() || S.fnoPos.entryPrice;
        var _adverseR = 0;
        if (_riskPts > 0 && _entryIdx) {
          _adverseR = (S.fnoPos.type === 'CALL')
            ? (_entryIdx - S.ltp) / _riskPts
            : (S.ltp - _entryIdx) / _riskPts;
        }
        var _premDrop = ((S.fnoPos.entryPrice - _curPrem) / S.fnoPos.entryPrice) * 100;
        if (S.slBufferActive) {
          if (Date.now() < S.slBufferUntil) {
            if (_adverseR >= 0.35 || _premDrop >= 7.5) {
              addLog('sl', '⚡ SL Buffer override — adverse move '+_adverseR.toFixed(2)+'R | premium drop '+_premDrop.toFixed(1)+'%');
              toast('err','📉 Index SL override @ ₹'+S.ltp.toFixed(0));
              await exitFnoPosition('INDEX SL BUFFER OVERRIDE');
              return;
            }
            addLog('sl', '🛡️ SL Buffer: soft-ignore only | Index: ₹' + S.ltp.toFixed(0) + ' | SL: ₹' + S.fnoIndexSL.toFixed(0));
          } else {
            S.slBufferActive = false;
            addLog('sl', '✓ SL Buffer: Expired, now checking dynamic index confirmation');
          }
        }
        
        // Check 2: Dynamic index confirmation + confirmed-SL logic
        if (!S.slBufferActive) {
          var _confR = (S.dayConf || 0) >= 70 ? 0.20 : 0.15;
          if(S.fnoPos._protectedTrade) _confR = Math.max(0.10, _confR - 0.05); // once protected, do not demand as much adverse excursion before a confirmed stop can complete
          var _strongBreakR = _confR + 0.10;
          var _closesSl = S.candles ? S.candles.map(function(c){ return c.c; }) : [];
          var _ema9Sl = _closesSl.length >= 9 ? ema(_closesSl, 9) : null;
          var _ema20Sl = _closesSl.length >= 20 ? ema(_closesSl, 20) : null;
          var _vwapSl = getIntradayVwap();
          if(_vwapSl == null) _vwapSl = rebuildIntradayVwap(S.candles);
          var _structureBroken = false;
          if(_ema9Sl != null && _ema20Sl != null && _vwapSl != null){
            _structureBroken = (S.fnoPos.type === 'CALL')
              ? (S.ltp < _vwapSl && _ema9Sl < _ema20Sl)
              : (S.ltp > _vwapSl && _ema9Sl > _ema20Sl);
          } else if(_ema9Sl != null && _ema20Sl != null){
            _structureBroken = (S.fnoPos.type === 'CALL') ? (_ema9Sl < _ema20Sl) : (_ema9Sl > _ema20Sl);
          }
          var _stillBreached = indexSLHit;
          var _withinPendingWindow = S.fnoPos._slBreakPending && (Date.now() - (S.fnoPos._slBreakPendingAt || 0) <= 12000);
          var _forceExit = _adverseR >= _strongBreakR || _premDrop >= 10;
          if (_forceExit) {
            S.fnoPos._slBreakPending = false;
            S.fnoPos._slBreakHits = 0;
            addLog('err', indexSLMsg + ' | ⚡ Fast confirmed break: adverse move ' + _adverseR.toFixed(2) + 'R');
            toast('err','📉 Index SL fast-confirmed @ ₹'+S.ltp.toFixed(0));
            await exitFnoPosition('INDEX SL ₹'+S.fnoIndexSL.toFixed(0)+' [FAST CONFIRMED]');
            return;
          }

          var indexConfirmsExit = _adverseR >= _confR && (_structureBroken || (_withinPendingWindow && _stillBreached));
          if (!S.fnoPos._slBreakPending) {
            S.fnoPos._slBreakPending = true;
            S.fnoPos._slBreakPendingAt = Date.now();
            S.fnoPos._slBreakHits = 1;
            S.fnoPos._slBreakLastLevel = S.ltp;
            addLog('sl', '⏳ SL break pending — first touch only | adverse move '+_adverseR.toFixed(2)+'R | structure '+(_structureBroken?'broken':'holding'));
          } else {
            S.fnoPos._slBreakHits = (S.fnoPos._slBreakHits || 1) + 1;
          }

          if (!indexConfirmsExit) {
            addLog('sl', '⚠️ Confirmed SL waiting — adverse move '+_adverseR.toFixed(2)+'R | structure '+(_structureBroken?'broken':'holding')+' | hits '+(S.fnoPos._slBreakHits||1));
          }
          if (indexConfirmsExit) {
            S.fnoPos._slBreakPending = false;
            S.fnoPos._slBreakHits = 0;
            addLog('err', indexSLMsg + ' | ✅ Confirmed: adverse move ' + _adverseR.toFixed(2) + 'R | structure broken / persistent breach');
            toast('err','📉 Index SL confirmed @ ₹'+S.ltp.toFixed(0));
            await exitFnoPosition('INDEX SL ₹'+S.fnoIndexSL.toFixed(0)+' [CONFIRMED]'); 
            return;
          }
        }
        
        // If we reach here, SL was blocked by buffer or confirmation
        // Continue monitoring position normally
      } else if(S.fnoPos && S.fnoPos._slBreakPending) {
        addLog('sl', '✅ SL break cleared — price recovered away from stop before confirmation');
        S.fnoPos._slBreakPending = false;
        S.fnoPos._slBreakPendingAt = 0;
        S.fnoPos._slBreakHits = 0;
      }
    }

    // ── BREAK-EVEN SHIFT ─────────────────────────────────────────
    // NEW LOGIC v7.2.0:
    // Trigger: ALL three conditions must be met:
    //   1. Price reaches +0.6R from entry
    //   2. Trade held at least 30 seconds
    //   3. Market confirmation: EMA OR VWAP still aligned
    // Action: move index SL to entry index + 0.02% (lock in near-zero loss)
    // Fires once per trade — flag beSLShifted prevents repeat
    if(!S.fnoPos.beSLShifted && S.fnoPos.entryIndex > 0 && S.fnoPos.riskIndexPts > 0){
      var entIdx  = S.fnoPos.entryIndex;
      var r1      = S.fnoPos.riskIndexPts;  // 1R = initial index risk distance
      
      // Calculate trade age in seconds
      var tradeAgeSeconds = (Date.now() - S.fnoPos.entryTimestamp) / 1000;
      
      // Check if reached BE-eligible profit.
      // Allow either index +0.6R OR premium +0.7R to qualify for BE shift.
      var beTrig06R = entIdx + (r1 * BE_SL_CONFIG.beMinR);  // CALL
      var bePutTrig06R = entIdx - (r1 * BE_SL_CONFIG.beMinR); // PUT
      var bePremTrig = S.fnoPos.entryPrice + ((S.fnoPos.riskPremiumPts || 0) * 0.70);
      
      var reached06R = (S.fnoPos.type === 'CALL') 
        ? S.ltp >= beTrig06R
        : S.ltp <= bePutTrig06R;
      var reachedPremBE = curPrem >= bePremTrig;
      
      // Check market confirmation (EMA OR VWAP)
      var closes = S.candles ? S.candles.map(function(c){return c.c;}) : [];
      var ema9 = closes.length ? ema(closes, 9) : null;
      var ema20 = closes.length ? ema(closes, 20) : null;
      
      if(ema9 == null || ema20 == null){
        warnOnce('EMA_UNAVAILABLE', '⚠️ EMA unavailable — skipping EMA/VWAP structure confirmation', 60000);
        return;
      }
      
      var vwapVal = getIntradayVwap();
      if(vwapVal == null) vwapVal = rebuildIntradayVwap(S.candles);
      
      var emaBull = ema9 > ema20;
      var emaBear = ema9 < ema20;
      var aboveVWAP = vwapVal != null ? S.ltp > vwapVal : false;
      var belowVWAP = vwapVal != null ? S.ltp < vwapVal : false;
      
      var confirmation = (S.fnoPos.type === 'CALL')
        ? (emaBull || aboveVWAP)
        : (emaBear || belowVWAP);
      
      // Check all three conditions
      var ageOK = tradeAgeSeconds >= BE_SL_CONFIG.beMinAgeSeconds;
      var beReady = (reached06R || reachedPremBE) && ageOK && confirmation;
      
      if(beReady){
        // Break-even SL stays on the correct side of entry with a small buffer:
        // CALL: SL just below entry (index falling would still stop out, but barely)
        // PUT:  SL just above entry (index rising would still stop out, but barely)
        var beBuffer = +(entIdx * 0.0002).toFixed(2);  // 0.02% of entry index
        var beSLCall = +(entIdx - beBuffer).toFixed(2); // CALL: SL just below entry
        var beSLPut  = +(entIdx + beBuffer).toFixed(2); // PUT:  SL just above entry
        
        var shiftBasis = reached06R ? '+0.6R index' : '+0.7R premium';
        var shiftReason = shiftBasis+' reached @ Index ₹'+S.ltp.toFixed(0)+' / Premium ₹'+curPrem.toFixed(2)+
                          ' | Age: '+tradeAgeSeconds.toFixed(0)+'s'+
                          ' | Confirm: '+(S.fnoPos.type === 'CALL' 
                            ? (emaBull ? 'EMA↑' : 'VWAP↑')
                            : (emaBear ? 'EMA↓' : 'VWAP↓'));
        
        if(S.fnoPos.type === 'CALL'){
          if(beSLCall > S.fnoIndexSL){
            // Only shift if new BE SL is better (higher) than current SL
            S.fnoIndexSL = beSLCall;
          S.fnoPos.beSLShifted = true;
          addLog('fno','🔒 BREAK-EVEN SL SHIFTED (CALL) — '+shiftReason+
                       ' | New index SL: ₹'+beSLCall.toFixed(0)+
                       ' (entry ₹'+entIdx.toFixed(0)+' -0.02%)');
          toast('fno','🔒 SL moved to break-even ₹'+beSLCall.toFixed(0));
        }
      }

      if(S.fnoPos.type === 'PUT'){
        if(beSLPut < S.fnoIndexSL){
          // Only shift if new BE SL is better (lower) than current SL
          S.fnoIndexSL = beSLPut;
          S.fnoPos.beSLShifted = true;
          addLog('fno','🔒 BREAK-EVEN SL SHIFTED (PUT) — '+shiftReason+
                       ' | New index SL: ₹'+beSLPut.toFixed(0)+
                       ' (entry ₹'+entIdx.toFixed(0)+' +0.02%)');
          toast('fno','🔒 SL moved to break-even ₹'+beSLPut.toFixed(0));
        }
      }
    }
  }

    // ── PARTIAL PROFIT BOOKING — entry-source-aware R thresholds ─
    //
    //   RSI_P1:  partial at 1.0R, trailing activates at 1.2R
    //            (stronger conviction entry — give it more room to run)
    //   RSI_P2:  partial at 0.8R, trailing activates at 1.0R
    //            (early entry, lower conviction — book faster)
    //   BB_SQ / BB_NRM: partial at 1.0R, trailing at 1.5R
    //            (breakouts need room — trailing activates later)
    //   unknown: original 1R/1.5R defaults
    //
    var pfgCfg   = getFnoCfg();
    var partialOn = pfgCfg.partial && S.fnoPos.remainQty >= (S.fnoLot||IDX[S.index].lot)*2;
    var exitSrcCk = getOpenTradeSetupType(S.fnoPos) || '';
    var partialR, trailR;
    // indexOf matches TREND_CONT_CALL_STANDARD/PREMIUM and TREND_CONT_PUT_STANDARD/PREMIUM.
    if((exitSrcCk === 'RSI_P1' || 
        exitSrcCk === 'RSI_P1_EARLY')){
      partialR = 1.0; trailR = 1.2;
    } else if(exitSrcCk.indexOf('TREND_CONT_PUT') === 0 ||
              exitSrcCk.indexOf('TREND_CONT_CALL') === 0){
      partialR = 0.9; trailR = 1.3;
    } else if(exitSrcCk === 'RSI_P2'){
      partialR = 0.8; trailR = 1.0;
    } else if(exitSrcCk === 'BB_SQ' || exitSrcCk === 'BB_PRE' || exitSrcCk === 'BB_NRM' || exitSrcCk === 'BB_NRM_NDH' || exitSrcCk === 'BB_NRM_NDL'){
      partialR = 1.0; trailR = 1.5;
    } else {
      partialR = 1.0; trailR = 1.5;  // safe defaults
    }
    // _dynTrendBonus (TREND_DAY / GAP_TREND_DAY): earlier partial (−0.1R), wider trail (+0.2R).
    // Rationale: trend days have follow-through — book first profit earlier to lock in edge,
    // but give the remainder more room before activating the trail so clean runs aren't cut short.
    if(S._dynTrendBonus){
      partialR = Math.max(0.6, partialR - 0.1);
      trailR   = trailR + 0.2;
    }
    var posIntelPlan = (S.fnoPos && S.fnoPos.positionIntel) ? S.fnoPos.positionIntel : null;
    if(posIntelPlan){
      partialR = Math.max(0.55, +(partialR - posIntelPlan.partialRAdj).toFixed(2));
      trailR   = Math.max(partialR + 0.1, +(trailR + posIntelPlan.trailRAdj).toFixed(2));
    }

    if(partialOn && S.fnoPos.entryIndex > 0 && S.fnoPos.riskIndexPts > 0){
      var pEntIdx  = S.fnoPos.entryIndex;
      var pR1      = S.fnoPos.riskIndexPts;    // 1R index distance
      var pPartial = +(pR1 * partialR).toFixed(2);     // partial trigger (source-aware)
      var pTrail   = +(pR1 * trailR).toFixed(2);       // trail trigger (source-aware)
      var scaleOutQty = getSafeScaleOutQty(S.fnoPos.remainQty, posIntelPlan ? posIntelPlan.profile : 'BALANCED');

      // ── STEP 1: Partial exit at partialR ───────────────────────
      if(!S.fnoPos.partialDone){
        var hit1R = S.fnoPos.type==='CALL'
          ? S.ltp >= pEntIdx + pPartial
          : S.ltp <= pEntIdx - pPartial;

        // BB-specific RSI overextension partial — fires even before partialR distance
        // is reached. RSI pinned high is a sign of a trend running hard but potentially
        // exhausting. Book half now and let the trail manage the rest.
        // Only fires once (partialDone guard) and only for BB entries.
        var bbRsiPartial = false;
        if((exitSrcCk === 'BB_SQ' || exitSrcCk === 'BB_NRM') && !S.fnoPos.partialDone){
          var curPremCk = S.fnoPos.type==='CALL' ? S.fnoCeLtp : S.fnoPeLtp;
          var premInProfit = curPremCk > S.fnoPos.entryPrice;
          if(S.fnoPos.type === 'CALL' && r9 >= 72 && premInProfit) bbRsiPartial = true;
          if(S.fnoPos.type === 'PUT'  && r9 <= 28 && premInProfit) bbRsiPartial = true;
        }

        if((hit1R || bbRsiPartial) && scaleOutQty >= getFnoLotUnit()){
          var trig1R = S.fnoPos.type==='CALL'
            ? (pEntIdx+pPartial).toFixed(0) : (pEntIdx-pPartial).toFixed(0);
          var partialReason = bbRsiPartial && !hit1R
            ? 'BB RSI overextension ('+r9.toFixed(1)+(S.fnoPos.type==='CALL'?'≥72':'≤28')+')'
            : partialR+'R reached ₹'+S.ltp.toFixed(0)+' (trigger ₹'+trig1R+')';
          var _scaleLabel = posIntelPlan ? posIntelPlan.scaleOutLabel : 'HALF';
          addLog('fno','📦 PARTIAL EXIT — '+partialReason+' ['+exitSrcCk+'] | Plan:'+_scaleLabel+' | Selling '+getQtyLots(scaleOutQty)+'L');
          await exitFnoPosition('PARTIAL — '+partialReason+' ['+_scaleLabel+']', scaleOutQty);
          // Move SL to break-even on the remainder
          var beBuffer2 = +(pEntIdx * 0.0002).toFixed(2);
          if(S.fnoPos){ // still open after partial
            // CALL: SL just below entry (stays below, index must fall to stop out)
            // PUT:  SL just above entry (stays above, index must rise to stop out)
            if(S.fnoPos.type==='CALL'){
              S.fnoIndexSL = +(pEntIdx - beBuffer2).toFixed(2);
            } else {
              S.fnoIndexSL = +(pEntIdx + beBuffer2).toFixed(2);
            }
            S.fnoPos.beSLShifted = true;
            addLog('fno','🔒 SL moved to break-even ₹'+S.fnoIndexSL.toFixed(0)+
                         ' after partial exit | Remaining: '+S.fnoPos.remainQty+' lots');
          }
          return;
        }
      }

      // ── STEP 2: Start trailing at adaptive runner trigger (remainder position) ──
      // Adaptive runner widens or tightens the trigger and gap based on trend quality,
      // volatility, and whether the option premium is tracking the index cleanly.
      if(S.fnoPos && S.fnoPos.partialDone && !S.fnoPos.trailingActive){
        var runnerPlan = getAdaptiveRunnerPlan(S.fnoPos);
        S.fnoPos._adaptiveRunner = runnerPlan;
        var effectiveTrailR = +(pTrail * runnerPlan.activationMult).toFixed(2);
        var hitTrail = S.fnoPos.type==='CALL'
          ? S.ltp >= pEntIdx + effectiveTrailR
          : S.ltp <= pEntIdx - effectiveTrailR;

        if(hitTrail){
          S.fnoPos.trailingActive = true;
          S.fnoPos._runnerMode = true;
          S.fnoPos.trailRefIndex  = S.ltp;
          // Trail gap = option premium ATR (adapts as theta erodes premium over time).
          // Falls back to index-based estimate if premium samples are insufficient.
          var premSamplesTrail = S.fnoPos.type==='CALL' ? S._cePremSamples : S._pePremSamples;
          var premAtrTrail = (premSamplesTrail.length >= 15) ? atr(premSamplesTrail, 14) : null;
          // Convert premium ATR points to equivalent index points via 0.5 delta approximation,
          // then use the larger of that or the index-ATR-based estimate as the trail gap.
          var premAtrAsIndex = premAtrTrail ? +(premAtrTrail / 0.5).toFixed(2) : 0;
          var atr1TrailBase = Math.max(premAtrAsIndex, pR1 / 1.5);
          var atr1Trail = +(atr1TrailBase * runnerPlan.gapMult).toFixed(2);
          S.fnoPos.trailSL = S.fnoPos.type==='CALL'
            ? +(S.ltp - atr1Trail).toFixed(2)
            : +(S.ltp + atr1Trail).toFixed(2);
          addLog('fno','🎯 ADAPTIVE TRAILING ON at '+effectiveTrailR.toFixed(2)+'pts ['+exitSrcCk+']'+
                       ' — '+S.index+' ₹'+S.ltp.toFixed(0)+
                       ' | Trail SL: ₹'+S.fnoPos.trailSL.toFixed(0)+
                       ' | gap:'+atr1Trail.toFixed(0)+'pts'+(premAtrTrail?' via premATR':' via indexATR')+
                       ' | plan:'+runnerPlan.label+
                       ' | act×'+runnerPlan.activationMult.toFixed(2)+
                       ' gap×'+runnerPlan.gapMult.toFixed(2));
          toast('fno','🎯 Adaptive trail @ ₹'+S.ltp.toFixed(0));
        }
      }

      // ── STEP 3: Update adaptive trailing SL and check for trail hit ───────
      if(S.fnoPos && S.fnoPos.trailingActive && S.fnoPos.trailSL > 0){
        // Trail gap uses option premium ATR so it adapts as theta erodes premium.
        var runnerPlanLive = getAdaptiveRunnerPlan(S.fnoPos);
        S.fnoPos._adaptiveRunner = runnerPlanLive;
        var premSamplesT = S.fnoPos.type==='CALL' ? S._cePremSamples : S._pePremSamples;
        var premAtrT = (premSamplesT.length >= 15) ? atr(premSamplesT, 14) : null;
        var premAtrTasIndex = premAtrT ? +(premAtrT / 0.5).toFixed(2) : 0;
        var atr1TBase = Math.max(premAtrTasIndex, S.fnoPos.riskIndexPts / 1.5);
        var atr1T = +(atr1TBase * runnerPlanLive.gapMult).toFixed(2);

        if(S.fnoPos.type==='CALL'){
          // Ratchet trail SL up as price makes new highs
          var newTrailCall = +(S.ltp - atr1T).toFixed(2);
          if(newTrailCall > S.fnoPos.trailSL){
            S.fnoPos.trailSL = newTrailCall;
          }
          // Trail hit — exit remainder
          if(S.ltp <= S.fnoPos.trailSL){
            addLog('fno','🛑 ADAPTIVE TRAIL HIT (CALL remainder) — index ₹'+S.ltp.toFixed(0)+
                         ' ≤ trail ₹'+S.fnoPos.trailSL.toFixed(0)+
                         ' | gap×'+runnerPlanLive.gapMult.toFixed(2)+' | '+runnerPlanLive.label);
            await exitFnoPosition('ADAPTIVE TRAIL ₹'+S.fnoPos.trailSL.toFixed(0));
            return;
          }
        } else {
          // PUT: ratchet trail SL down as price makes new lows
          var newTrailPut = +(S.ltp + atr1T).toFixed(2);
          if(newTrailPut < S.fnoPos.trailSL){
            S.fnoPos.trailSL = newTrailPut;
          }
          // Trail hit — exit remainder
          if(S.ltp >= S.fnoPos.trailSL){
            addLog('fno','🛑 ADAPTIVE TRAIL HIT (PUT remainder) — index ₹'+S.ltp.toFixed(0)+
                         ' ≥ trail ₹'+S.fnoPos.trailSL.toFixed(0)+
                         ' | gap×'+runnerPlanLive.gapMult.toFixed(2)+' | '+runnerPlanLive.label);
            await exitFnoPosition('ADAPTIVE TRAIL ₹'+S.fnoPos.trailSL.toFixed(0));
            return;
          }
        }
      }
    }

    // ── PREMIUM BEHAVIOUR — post-entry option-specific logic ─────────────────
    //
    // Three rules that use premium movement as an independent signal alongside index:
    //
    // ① Premium HH failure → reduce position
    //   Snapshot the premium at each candle close. If the premium fails to make
    //   a new high for 2 consecutive candles WHILE the index is still moving
    //   in trade direction, the option is underperforming — IV crush, wrong
    //   strike, or theta eating the move. Reduce by 50% to cut exposure.
    //   Only active before partialDone and before trailingActive.
    //
    // ② Spread widens + premium loses momentum → exit partial
    //   If live bid/ask data shows the spread has widened materially (> 2×
    //   the configured maxSpreadPct) AND the premium is printing a lower
    //   candle than the previous one, liquidity is deteriorating while the
    //   option is stalling. Exit half immediately — fill quality will only
    //   worsen. One-shot flag prevents repeat fires.
    //
    // ③ Premium extends cleanly → delay trail activation
    //   If the premium has made 3+ consecutive higher highs (CALL) or lower
    //   lows (PUT), the option is tracking the index cleanly with no IV drag.
    //   Mark _premExtended = true. The trailing activation threshold is then
    //   raised from trailR to trailR × 1.3, giving the clean run more room.
    //
    if(S.fnoPos && S.fnoBarsSinceEntry >= 1){
      var pbCurPrem = S.fnoPos.type==='CALL' ? S.fnoCeLtp : S.fnoPeLtp;
      var pbEntry   = S.fnoPos.entryPrice;
      var pbCurBar  = S.candles.length;

      // Update premium candle snapshot when a new bar closes
      if(pbCurBar > S.fnoPos._premLastBar && S.candles.length > 0){
        // Use current premium as candle close proxy (LTP-based, not OHLC on premium)
        S.fnoPos._premCandles.push({ c: pbCurPrem, bar: pbCurBar });
        S.fnoPos._premLastBar = pbCurBar;

        var pc = S.fnoPos._premCandles;

        // ── ① Premium HH/LL failure counter ─────────────────────
        if(pc.length >= 2){
          var prevPremC = pc[pc.length-2].c;
          var curPremC  = pc[pc.length-1].c;
          var madeProgress = S.fnoPos.type === 'CALL'
            ? curPremC > prevPremC   // CALL needs higher prem
            : curPremC < prevPremC;  // PUT needs lower prem
          if(madeProgress){
            S.fnoPos._premHHcount = 0;
            // Count consecutive HHs for extended flag
            if(!S.fnoPos._premExtended){
              // Count how many trailing candles all made progress
              var hhStreak = 0;
              for(var pi = pc.length - 1; pi >= 1; pi--){
                var ok = S.fnoPos.type==='CALL' ? pc[pi].c > pc[pi-1].c : pc[pi].c < pc[pi-1].c;
                if(ok) hhStreak++; else break;
              }
              if(hhStreak >= 3){
                S.fnoPos._premExtended = true;
                addLog('fno','✅ PREM EXTENDED — '+S.fnoPos.type+' premium making '+hhStreak+
                       '+ consecutive '+(S.fnoPos.type==='CALL'?'HHs':'LLs')+
                       ' | Trail threshold raised to '+
                       (((S.fnoPos.type==='CALL'?'CALL':'PUT')+' trailR×1.3'))+
                       ' | prem: ₹'+pbCurPrem.toFixed(2));
              }
            }
          } else {
            S.fnoPos._premHHcount++;
          }
        }
      }

      // ── ① Fire: 2 consecutive HH failures + index still moving + in profit ─
      if(!S.fnoPos.partialDone && !S.fnoPos.trailingActive &&
         S.fnoPos._premHHcount >= 2 && pbCurPrem > pbEntry){
        // Only fire if index is still moving in the right direction (not a reversal)
        var indexStillOk = S.fnoPos.type==='CALL'
          ? S.ltp >= S.fnoPos.entryIndex           // index hasn't pulled back below entry
          : S.ltp <= S.fnoPos.entryIndex;
        if(indexStillOk){
          var hhHalfQty = Math.floor(S.fnoPos.remainQty / 2);
          if(hhHalfQty >= 1){
            addLog('warn','📉 PREM HH FAIL — '+S.fnoPos.type+' premium failing to make new '+(S.fnoPos.type==='CALL'?'highs':'lows')+
                   ' for '+S.fnoPos._premHHcount+' bars while index OK'+
                   ' | prem: ₹'+pbCurPrem.toFixed(2)+' entry: ₹'+pbEntry.toFixed(2)+
                   ' | IV drag or wrong strike — reducing by 50%');
            toast('warn','📉 Prem HH fail — reducing position');
            S.fnoPos._premHHcount = -99;  // disarm after firing
            await exitFnoPosition('PREM HH FAILURE — IV drag', hhHalfQty);
            return;
          }
        }
      }

      // ── ② Spread widens + premium momentum loss → partial exit ──────────────
      if(!S.fnoPos._spreadWarnFired && !S.fnoPos.trailingActive){
        var pbBid = S.fnoPos.type==='CALL' ? S.fnoCeBid : S.fnoPeBid;
        var pbAsk = S.fnoPos.type==='CALL' ? S.fnoCeAsk : S.fnoPeAsk;
        if(pbBid > 0 && pbAsk > 0){
          var pbMid     = (pbBid + pbAsk) / 2;
          var pbSprdPct = (pbAsk - pbBid) / pbMid * 100;
          var pbCfg2    = getFnoCfg();
          var spreadWide = pbSprdPct > pbCfg2.maxSpreadPct * 2;  // 2× configured threshold

          // Premium momentum loss: current premium below entry or below last snapshotted candle
          var premMomoLost = false;
          if(S.fnoPos._premCandles.length >= 2){
            var lastSnapPrem = S.fnoPos._premCandles[S.fnoPos._premCandles.length-1].c;
            premMomoLost = S.fnoPos.type==='CALL'
              ? pbCurPrem < lastSnapPrem     // CALL: premium falling
              : pbCurPrem > lastSnapPrem;    // PUT:  premium rising (loss for put)
          }

          if(spreadWide && premMomoLost && pbCurPrem > pbEntry * 0.95){
            // Only exit partial if we're not deeply underwater (at least near entry)
            var swHalfQty = Math.floor(S.fnoPos.remainQty / 2);
            if(swHalfQty >= 1){
              addLog('warn','⚠ SPREAD+MOMO — '+S.fnoPos.type+' spread '+pbSprdPct.toFixed(1)+
                     '% (> 2× limit '+pbCfg2.maxSpreadPct+'%) AND premium momentum lost'+
                     ' | prem: ₹'+pbCurPrem.toFixed(2)+' | liquidity deteriorating — partial exit');
              toast('warn','⚠ Spread+momo exit — partial');
              S.fnoPos._spreadWarnFired = true;
              await exitFnoPosition('SPREAD WIDEN + PREM MOMENTUM LOSS', swHalfQty);
              return;
            }
          }
        }
      }
    }
  }  // end if(S.mode==='fno' && S.fnoPos)

  if(!S.slArmed||S.ltp===0)return;

  // For F&O use option premium price, for cash use stock price
  var checkPrice=(S.mode==='fno'&&S.fnoPos)?(S.fnoPos.type==='CALL'?S.fnoCeLtp:S.fnoPeLtp):S.ltp;
  if(checkPrice<=0)return;

  // Calculate current unrealised P&L
  var unrealisedPnl=0;
  if(S.mode==='cash'&&S.pos>0&&S.entry>0)
    unrealisedPnl=(S.ltp-S.entry)*S.pos;
  if(S.mode==='fno'&&S.fnoPos)
    unrealisedPnl=(checkPrice-S.fnoPos.entryPrice)*S.fnoPos.remainQty; // Fix #20: remainQty after partial exits

  // ── CASH SL / TG — actually fire an exit order when level is breached ─
  // Previously this block computed unrealisedPnl and then ended without acting.
  if(S.mode==='cash' && S.pos>0 && !S.isDemo){
    if(S.slPrice>0 && S.ltp<=S.slPrice){
      addLog('err','⛔ SL HIT — '+S.sym+' ₹'+S.ltp.toFixed(2)+' ≤ SL ₹'+S.slPrice.toFixed(2));
      toast('err','⛔ Stop-loss hit @ ₹'+S.ltp.toFixed(2));
      var slHitEl=document.getElementById('sl-hit-msg');
      if(slHitEl) slHitEl.style.display='block';
      await execCashOrd('SELL',S.pos,'SL HIT ₹'+S.slPrice.toFixed(2));
      return;
    }
    if(S.tgPrice>0 && S.ltp>=S.tgPrice){
      addLog('sys','🎯 TARGET HIT — '+S.sym+' ₹'+S.ltp.toFixed(2)+' ≥ Target ₹'+S.tgPrice.toFixed(2));
      toast('info','🎯 Target hit @ ₹'+S.ltp.toFixed(2));
      var tgHitEl=document.getElementById('tg-hit-msg');
      if(tgHitEl) tgHitEl.style.display='block';
      await execCashOrd('SELL',S.pos,'TARGET ₹'+S.tgPrice.toFixed(2));
      return;
    }
  }

}

document.addEventListener('DOMContentLoaded',function(){
  ['sl-price','sl-pct','sl-atr-mult','tg-price'].forEach(function(id){
    var el=document.getElementById(id);if(el)el.addEventListener('input',updateRR);
  });

  // Premium SL display update
  var premSlEl=document.getElementById('fno-prem-sl');
  if(premSlEl) premSlEl.addEventListener('input',function(){
    t('prem-sl-display',this.value+'% drop → auto exit');
    updateLotPreview();
  });

  // Live lot sizing preview — updates whenever capital, risk%, premSL, min/max lots change
  function updateLotPreview(){
    var cap      = +( document.getElementById('fno-cap')      && document.getElementById('fno-cap').value)      || 5000;
    var riskPct  = +( document.getElementById('fno-risk-pct') && document.getElementById('fno-risk-pct').value)  || 2;
    var premSL   = +( document.getElementById('fno-prem-sl')  && document.getElementById('fno-prem-sl').value)   || 20;
    var maxLots  = +( document.getElementById('fno-lots')     && document.getElementById('fno-lots').value)       || 10;
    var minLots  = +( document.getElementById('fno-min-lots') && document.getElementById('fno-min-lots').value)   || 1;
    var optMult  = +( document.getElementById('fno-opt-atr-mult') && document.getElementById('fno-opt-atr-mult').value) || 1.5;
    var lot      = S.fnoLot || (S.index && IDX[S.index] ? IDX[S.index].lot : 25);

    var riskAmt  = +(cap * riskPct / 100).toFixed(0);

    // Use live premium if available, else typical ATM estimate
    var typicalPrem = (S.mode==='fno' && S.fnoCeLtp > 0) ? S.fnoCeLtp : 300;
    var slPrem   = +(typicalPrem * premSL / 100).toFixed(0);

    // Premium ATR (primary — use CE samples; fallback to index ATR delta approx)
    var premSamples = (S.mode==='fno') ? S._cePremSamples : [];
    var optAtrNow   = (premSamples.length >= 15) ? atr(premSamples, 14) : null;
    var slOptAtr    = optAtrNow ? +(optAtrNow * optMult).toFixed(0) : null;

    // Index ATR fallback
    var allC     = S.candles.concat(S.candleCur ? [S.candleCur] : []);
    var cPrices  = allC.map(function(c){return c.c;});
    var atrNow   = cPrices.length >= 15 ? atr(cPrices, 14) : null;
    var slIdxFb  = atrNow ? +(atrNow * 1.5 * 0.4).toFixed(0) : null;

    var slUsed, methodLabel;
    if(slOptAtr !== null){
      slUsed      = Math.max(slPrem, slOptAtr);
      methodLabel = 'optATR('+premSamples.length+' samples)×'+optMult+
                    ' → prem%=₹'+slPrem+' optATR=₹'+slOptAtr;
    } else {
      slUsed      = slIdxFb ? Math.max(slPrem, slIdxFb) : slPrem;
      methodLabel = '⚠ WARMUP fallback ('+premSamples.length+'/15 samples)'+
                    (slIdxFb ? ' — idxATR×0.4=₹'+slIdxFb : ' — prem% only');
    }

    var autoLots = Math.floor(riskAmt / (slUsed * lot));
    var forceMin = document.getElementById('fno-force-min-lot') && document.getElementById('fno-force-min-lot').checked;
    var skipped  = autoLots < 1 || (autoLots < minLots && !forceMin);
    var finalLots= skipped ? 0 : Math.min(maxLots, autoLots < minLots ? minLots : autoLots);

    var el = document.getElementById('lot-size-preview');
    if(!el) return;
    el.innerHTML =
      '₹'+cap+' × '+riskPct+'% = <strong style="color:var(--accent)">₹'+riskAmt+' risk</strong>' +
      ' &nbsp;|&nbsp; SL: ₹'+slUsed+'/contract' +
      '<br><span style="font-size:10px;color:var(--text3)">'+methodLabel+'</span>'+
      (skipped
        ? '<br><strong style="color:var(--sell);font-size:12px">⛔ WOULD SKIP — safe size '+autoLots+
          ' lot(s)'+(autoLots<1?' (below 1 lot)':' < min '+minLots+(forceMin?' [force override ON]':' [enable Force Min Lot to override]'))+'</strong>'+
          '<br><span style="font-size:10px;color:var(--text3)">1 lot needs about ₹'+(slUsed * lot).toFixed(0)+' risk budget at current stop model.</span>'
        : '<br><strong style="color:var(--fno);font-size:13px">Auto lots: '+autoLots+
          ' → clamped to <span style="font-size:15px">'+finalLots+'</span> lots'+
          ' ('+minLots+'–'+maxLots+' range) = '+(finalLots*lot)+' contracts</strong>'
      );
  }

  ['fno-cap','fno-risk-pct','fno-prem-sl','fno-lots','fno-min-lots','fno-opt-atr-mult','fno-force-min-lot'].forEach(function(id){
    var el=document.getElementById(id);
    if(el) el.addEventListener('input', updateLotPreview);
  });
  // Run once on load with defaults
  setTimeout(updateLotPreview, 500);
});

// ═══════════════════════════════════════════════════════════════
// PNL
// ═══════════════════════════════════════════════════════════════
function renderPnl(){
  var ur=0;
  if(S.mode==='cash'&&S.pos>0&&S.entry>0) ur=(S.ltp-S.entry)*S.pos;
  if(S.mode==='fno'&&S.fnoPos){
    var curP=S.fnoPos.type==='CALL'?S.fnoCeLtp:S.fnoPeLtp;
    ur=(curP-S.fnoPos.entryPrice)*S.fnoPos.remainQty; // Fix #20: remainQty after partial exits
  }
  var tot=S.realPnl+ur;

  // Bug L: track session peak and max drawdown for live stats panel
  if(!S._sessionPeak) S._sessionPeak = 0;
  if(!S._sessionMaxDD) S._sessionMaxDD = 0;
  if(tot > S._sessionPeak) S._sessionPeak = tot;
  var dd = S._sessionPeak - tot;
  if(dd > S._sessionMaxDD) S._sessionMaxDD = dd;

  function fmt(v,id){var el=document.getElementById(id);if(!el)return;el.textContent=(v>=0?'+':'')+'₹'+v.toFixed(2);el.className='pv '+(v>0?'pos':v<0?'neg':'neu');}
  fmt(S.realPnl,'pre');fmt(ur,'pur');
  // Total P&L — flash red warning if in loss
  var totEl=document.getElementById('ptot');
  totEl.textContent=(tot>=0?'+':'')+'₹'+tot.toFixed(2);
  totEl.className='pv '+(tot>0?'pos':tot<0?'neg':'neu');
  if(tot<-100) totEl.style.animation='slpulse 1s ease-in-out infinite';
  else totEl.style.animation='none';
  var wr=S.trades>0?Math.round(S.wins/S.trades*100):0;
  t('pwr',wr+'% ('+S.wins+'W/'+S.losses+'L)'+(S._sessionMaxDD>0?' | MaxDD ₹'+S._sessionMaxDD.toFixed(0):''));
  var tcEl=document.getElementById('tc-count'); if(tcEl) tcEl.textContent=S.trades+' trades';
  var maxLoss=S.mode==='fno'?getFnoCfg().loss:getCfg().loss;
  var lr=Math.min(Math.abs(Math.min(0,S.realPnl))/maxLoss,1);
  var gaugeEl=document.getElementById('gauge');
  if(gaugeEl){
    var segs=gaugeEl.children;
    for(var i=0;i<segs.length;i++)segs[i].style.background=(i/segs.length)<lr?(lr>0.7?'var(--sell)':lr>0.4?'var(--warn)':'var(--buy)'):'var(--border)';
  }
  // Position badge for cash
  if(S.mode==='cash'){
    var pb=document.getElementById('pb');
    if(S.pos>0){pb.textContent='LONG '+S.pos;pb.className='pbadge plong';}else{pb.textContent='FLAT';pb.className='pbadge pflat';}
    t('sp',S.pos>0?S.pos+' shares':'--');
    t('se',S.entry>0?'₹'+S.entry.toFixed(2):'--');
  }
  var uel=document.getElementById('su');if(uel){uel.textContent=(ur>=0?'+':'')+'₹'+ur.toFixed(2);uel.className='sval '+(ur>0?'pos':ur<0?'neg':'neu');}
}

// ═══════════════════════════════════════════════════════════════
// ORDER TABLE
// ═══════════════════════════════════════════════════════════════
function renderOrders(){
  var b=document.getElementById('otb');
  if(!S.orders.length){b.innerHTML='<tr><td colspan="8" class="empty">No orders yet.</td></tr>';return;}
  b.innerHTML=S.orders.slice(0,50).map(function(o){
    var isFno=o.seg==='FNO';
    var cls=isFno?'fr':(o.type==='BUY'?'br':'sr');
    var bc=o.st==='COMPLETE'?'done':'open';
    var ph=o.pnl!==null?'<span style="color:'+(o.pnl>=0?'var(--buy)':'var(--sell)')+'">'+(o.pnl>=0?'+':'')+'₹'+o.pnl.toFixed(2)+'</span>':'--';
    var seg='<span style="font-size:9px;color:'+(isFno?'var(--fno)':'var(--accent)')+'">'+o.seg+'</span>';
    return'<tr class="'+cls+'"><td>'+E(o.time)+'</td><td style="font-size:10px">'+E(o.sym)+'</td><td style="font-weight:700">'+E(o.type)+'</td><td>'+E(o.qty)+'</td><td>₹'+(+o.price).toFixed(2)+'</td><td>'+seg+'</td><td><span class="bo '+bc+'">'+E(o.st)+'</span></td><td>'+ph+'</td></tr>';
  }).join('');
}

// ═══════════════════════════════════════════════════════════════
// STOCK / INDEX PICKERS
// ═══════════════════════════════════════════════════════════════
var bases={
  RELIANCE:1350, TCS:4100,      INFY:1800,   HDFCBANK:1680,
  SBIN:820,      WIPRO:560,     GAIL:148,    ONGC:245,
  BAJFINANCE:6800, ICICIBANK:1150, KOTAKBANK:1800, AXISBANK:1100,
  LT:3500,       TITAN:3400,   MARUTI:12000, ADANIENT:2400
};
function pickStock(el,sym){
  document.querySelectorAll('.sc:not(.fno-chip)').forEach(function(c){c.classList.remove('on');});el.classList.add('on');
  S.sym=sym;S.prices=[];S.vols=[];S.demoBase=bases[sym]||1000;S.demoP=S.demoBase;
  // Keep manual order dropdown in sync
  var dd=document.getElementById('man-stock');if(dd) dd.value=sym;
  addLog('sys','▶ '+sym);toast('info','Watching '+sym);
}

// Called when user picks a stock from the manual order dropdown
// — updates S.sym and syncs the chip bar highlight
function manPickStock(sym){
  var chip=document.querySelector('.sc[onclick*="\''+sym+'\'"]');
  if(chip) pickStock(chip, sym);
  else {
    // Stock not in chip bar (shouldn't happen with current list) — update directly
    S.sym=sym;S.prices=[];S.vols=[];S.demoBase=bases[sym]||1000;S.demoP=S.demoBase;
    addLog('sys','▶ '+sym);
  }
}

// ═══════════════════════════════════════════════════════════════
// STRATEGY TOGGLES
// ═══════════════════════════════════════════════════════════════
function togS(el,k){S.strats[k]=!S.strats[k];el.className='tog '+(S.strats[k]?'on':'');addLog('info',k.toUpperCase()+' '+(S.strats[k]?'enabled':'disabled'));saveCfg();}

function setVwapMode(mode){
  S.strats.vwapMode=mode;var isT=mode==='trend';
  document.getElementById('vwap-btn-trend').style.background=isT?'rgba(0,212,170,.2)':'transparent';
  document.getElementById('vwap-btn-trend').style.color=isT?'var(--accent)':'var(--text3)';
  document.getElementById('vwap-btn-trend').style.borderColor=isT?'var(--accent)':'var(--border)';
  document.getElementById('vwap-btn-rev').style.background=!isT?'rgba(255,179,0,.15)':'transparent';
  document.getElementById('vwap-btn-rev').style.color=!isT?'var(--warn)':'var(--text3)';
  document.getElementById('vwap-btn-rev').style.borderColor=!isT?'var(--warn)':'var(--border)';
  document.getElementById('vwap-mode-lbl').textContent=isT?'TREND':'REVERSION';
  addLog('info','VWAP mode → '+(isT?'TREND':'REVERSION'));
}

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════
function t(id,v){var el=document.getElementById(id);if(el)el.textContent=v;}
function badge(id,v){
  var el=document.getElementById(id);
  if(!el) return;
  el.textContent=v;
  el.className='ib '+(v==='BUY'?'ibuy':v==='SELL'?'isell':'ihold');
}
function ts(d){
  // Always show IST regardless of system timezone
  return new Date(d || Date.now()).toLocaleTimeString('en-IN',{hour12:false, timeZone:'Asia/Kolkata'});
}
function addLog(type,msg){
  var c=document.getElementById('logbox');
  if(!c) return;
  // Bug J: build DOM nodes safely — never use innerHTML with msg which may contain
  // unsanitised API error strings that could carry injected HTML.
  var l=document.createElement('div');
  l.className='ll '+type;
  var stamp=document.createElement('span');
  stamp.className='lt';
  stamp.textContent=ts();
  var body=document.createElement('span');
  body.className='lm';
  body.textContent=' '+msg;
  l.appendChild(stamp);
  l.appendChild(body);
  c.appendChild(l);
  // Bug K: trim log DOM to last 500 entries to prevent memory regression over long sessions.
  while(c.children.length > 500) c.removeChild(c.firstChild);
  c.scrollTop=c.scrollHeight;
}
function toast(type,msg){var c=document.getElementById('toasts'),el=document.createElement('div');el.className='toast '+type;el.textContent=msg;c.appendChild(el);setTimeout(function(){el.style.opacity='0';el.style.transition='opacity .4s';setTimeout(function(){el.remove();},400);},3500);}
window.addEventListener('resize',drawSpark);

// ═══════════════════════════════════════════════════════════════
// SESSION PERSISTENCE — localStorage
// Saves all config inputs on change, restores on page load.
// Keys: groww_cfg_* for inputs, groww_strat_* for toggles/checkboxes.
// ═══════════════════════════════════════════════════════════════
var CFG_INPUTS = [
  'cc','cq','cr','cl','cef','ces','crp','cprod',         // cash config
  'fno-cap','fno-loss','fno-trade-hard-stop',             // fno risk
  'fno-prem-sl','fno-risk-pct',                          // fno risk cont.
  'fno-lots','fno-min-lots',                              // fno lots
  'fno-max-spread-pct','fno-max-spread-pts',              // spread guard
  'fno-max-slip-pct','fno-max-prem-jump',                 // slippage
  'fno-opt-atr-mult','fno-min-entry-score',               // sizing
];
var CFG_CHECKS = ['fno-partial','fno-force-min-lot','fno-auto-risk'];     // checkboxes
var CFG_TOGGS  = [                                        // toggles
  {id:'tog-block-open',  key:'blockOpen'},
  {id:'tog-block-lunch', key:'blockLunch'},
];

function saveCfg(){
  try{
    var inputs = safeArr(typeof CFG_INPUTS !== 'undefined' ? CFG_INPUTS : []);
    var checks = safeArr(typeof CFG_CHECKS !== 'undefined' ? CFG_CHECKS : []);
    var toggs  = safeArr(typeof CFG_TOGGS !== 'undefined' ? CFG_TOGGS : []);
    var strats = (S && S.strats) ? S.strats : {};
    inputs.forEach(function(id){
      var el=document.getElementById(id); if(el) localStorage.setItem('groww_cfg_'+id, el.value);
    });
    checks.forEach(function(id){
      var el=document.getElementById(id); if(el) localStorage.setItem('groww_chk_'+id, el.checked?'1':'0');
    });
    toggs.forEach(function(t){
      if(t && t.key) localStorage.setItem('groww_tog_'+t.key, strats[t.key]?'1':'0');
    });
    localStorage.setItem('groww_strat_sq',      strats.sq?'1':'0');
    localStorage.setItem('groww_strat_ema',     strats.ema?'1':'0');
    localStorage.setItem('groww_strat_rsi',     strats.rsi?'1':'0');
    localStorage.setItem('groww_strat_vwap',    strats.vwap?'1':'0');
    localStorage.setItem('groww_strat_vwapGate',strats.vwapGate?'1':'0');
    localStorage.setItem('groww_strat_vwapMode',strats.vwapMode||'trend');
    localStorage.setItem('groww_strat_highWinRateMode', strats.highWinRateMode?'1':'0');
    localStorage.setItem('groww_strat_stabilityMode',   strats.stabilityMode?'1':'0');
  } catch(e){
    console.error('Failed to save configuration:', e);
    try{ addLog('warn','⚠ Failed to save configuration: '+e.message); }catch(_){ }
  }
}

function loadCfg(){
  try{
    var inputs = safeArr(typeof CFG_INPUTS !== 'undefined' ? CFG_INPUTS : []);
    var checks = safeArr(typeof CFG_CHECKS !== 'undefined' ? CFG_CHECKS : []);
    var toggs  = safeArr(typeof CFG_TOGGS !== 'undefined' ? CFG_TOGGS : []);
    inputs.forEach(function(id){
      var v=localStorage.getItem('groww_cfg_'+id);
      var el=document.getElementById(id); if(el && v!==null) el.value=v;
    });
    checks.forEach(function(id){
      var v=localStorage.getItem('groww_chk_'+id);
      var el=document.getElementById(id); if(el && v!==null) el.checked=(v==='1');
    });
    toggs.forEach(function(t){
      var v=localStorage.getItem('groww_tog_'+t.key);
      if(v!==null){
        S.strats[t.key]=(v==='1');
        var el=document.getElementById(t.id);
        if(el) el.className='tog '+(S.strats[t.key]?'on':'');
      }
    });
    // Strategy toggles
    ['sq','ema','rsi','vwap','vwapGate'].forEach(function(k){
      var v=localStorage.getItem('groww_strat_'+k);
      if(v!==null) S.strats[k]=(v==='1');
    });
    // Mode flags — restore with safe defaults if not yet stored
    var hwrm = localStorage.getItem('groww_strat_highWinRateMode');
    if(hwrm !== null) S.strats.highWinRateMode = (hwrm === '1');
    var stab = localStorage.getItem('groww_strat_stabilityMode');
    if(stab !== null) S.strats.stabilityMode = (stab === '1');
    var vm=localStorage.getItem('groww_strat_vwapMode');
    if(vm) setVwapMode(vm);
    // Refresh prem-sl display
    var psd=document.getElementById('prem-sl-display');
    var psl=document.getElementById('fno-prem-sl');
    if(psd&&psl) psd.textContent=psl.value+'% drop → auto exit';
    addLog('sys','⚙ Config restored from last session');
    
    // Load P&L state for current mode (with 24hr expiry for DEMO)
    loadPnLState();
  } catch(e){
    // Fix #4: Log configuration load errors
    console.error('Failed to load configuration:', e);
  }
}

// Auto-save on any input/change event — attach once DOM is ready
document.addEventListener('DOMContentLoaded', function(){
  CFG_INPUTS.forEach(function(id){
    var el=document.getElementById(id);
    if(el) el.addEventListener('change', saveCfg);
  });
  CFG_CHECKS.forEach(function(id){
    var el=document.getElementById(id);
    if(el) el.addEventListener('change', saveCfg);
  });
  loadCfg();
  initAutoRiskProfileUI();
});

// ═══════════════════════════════════════════════════════════════
// ALERT SOUNDS — Web Audio API
// Tones only — no audio files needed.
// playTone(freq, type, duration, volume)
// ═══════════════════════════════════════════════════════════════
var _audioCtx = null;
function getAudioCtx(){
  if(!_audioCtx) _audioCtx = new (window.AudioContext||window.webkitAudioContext)();
  return _audioCtx;
}
function playTone(freq, type, dur, vol){
  try{
    var ctx=getAudioCtx();
    var osc=ctx.createOscillator();
    var gain=ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type=type||'sine';
    osc.frequency.value=freq||440;
    gain.gain.setValueAtTime(vol||0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime+(dur||0.3));
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime+(dur||0.3));
  } catch(e){
    // Fix #4: Log audio playback errors (expected in some browsers)
    console.warn('Audio playback failed:', e.message);
  }
}
// Named alert sounds
function soundSignalCall(){
  // Rising two-tone: CALL signal fired
  playTone(660,'sine',0.15,0.12);
  setTimeout(function(){playTone(880,'sine',0.2,0.14);},120);
}
function soundSignalPut(){
  // Falling two-tone: PUT signal fired
  playTone(880,'sine',0.15,0.12);
  setTimeout(function(){playTone(660,'sine',0.2,0.14);},120);
}
function soundEntryConfirmed(){
  // Cash machine — mechanical register strike + drawer rattle
  // 1. Sharp metallic strike (the "ka-" hit)
  playTone(1480,'square',0.04,0.18);
  // 2. Bell ring on top of strike (the "-ching" ring)
  setTimeout(function(){playTone(1760,'triangle',0.12,0.20);},30);
  // 3. Harmonic overtone — gives the metallic bell body
  setTimeout(function(){playTone(2217,'triangle',0.10,0.12);},30);
  // 4. Mid resonance decay — the register body
  setTimeout(function(){playTone(880,'sine',0.18,0.08);},80);
  // 5. Drawer rattle — rapid low ticks fading out
  setTimeout(function(){playTone(320,'square',0.03,0.09);},160);
  setTimeout(function(){playTone(290,'square',0.03,0.07);},195);
  setTimeout(function(){playTone(310,'square',0.03,0.05);},230);
  setTimeout(function(){playTone(300,'square',0.03,0.03);},265);
}
function soundExitSL(){
  // Low descending buzz: SL hit
  playTone(330,'sawtooth',0.25,0.15);
  setTimeout(function(){playTone(220,'sawtooth',0.3,0.15);},200);
}
function soundExitProfit(){
  // Coins pouring: profit exit - celebratory cascade of coins
  playTone(880,'triangle',0.08,0.10);
  setTimeout(function(){playTone(1047,'triangle',0.08,0.11);},60);
  setTimeout(function(){playTone(1319,'triangle',0.08,0.12);},120);
  setTimeout(function(){playTone(1568,'triangle',0.08,0.13);},180);
  setTimeout(function(){playTone(1047,'sine',0.25,0.10);},250);  // Final resonance
}
function soundAutoSwitch(){
  // Short blip: auto-index switched
  playTone(740,'sine',0.12,0.08);
}

// ═══════════════════════════════════════════════════════════════
// PERFORMANCE STATS — rolling stats by source and day type
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// EQUITY LEDGER — automatic persistent capital analytics
// ═══════════════════════════════════════════════════════════════
function getEquityLedgerKey(){ return 'groww_equity_ledger_v2'; }
function safeNum(n, fb){ n = +n; return Number.isFinite(n) ? n : (fb || 0); }
function loadEquityLedger(){
  try{
    var raw = localStorage.getItem(getEquityLedgerKey());
    if(!raw){
      var legacyRaw = localStorage.getItem('groww_equity_ledger_v1');
      raw = legacyRaw || raw;
    }
    S._equityLedger = raw ? JSON.parse(raw) : [];
    if(!Array.isArray(S._equityLedger)) S._equityLedger = [];
  }catch(e){ S._equityLedger = []; }
  return S._equityLedger;
}
function saveEquityLedger(){
  try{ localStorage.setItem(getEquityLedgerKey(), JSON.stringify(Array.isArray(S._equityLedger) ? S._equityLedger : [])); }catch(e){}
}
function makeEquityTradeId(t){
  return [t.date||'', t.entryTime||'', t.exitTime||'', t.type||'', t.setupType||t.src||'', safeNum(t.estNetPnL, t.pnl).toFixed(2), t.exitReason||''].join('|');
}
function classifyEquityLossBucket(r){
  var gross = safeNum(r.grossPnl, r.pnl);
  var net = safeNum(r.netPnl, r.estNetPnL);
  var cost = safeNum(r.totalCost, r.estRoundTripCost);
  var q = String(r.exitQuality || '').toUpperCase();
  var reason = String(r.exitReason || '').toLowerCase();
  if(net > 0) return 'WIN';
  if(gross > 0 && net <= 0) return 'COST_DRAG';
  if(q === 'SL_FAST_FAIL') return 'FAST_FAIL';
  if(q === 'SL_REVERSAL') return 'REVERSAL';
  if(q === 'SL_FAIL') return 'STRUCTURE_FAIL';
  if(q === 'SL_CHURN') return 'CHURN';
  if(reason.indexOf('spread') > -1) return 'SPREAD_DECAY';
  if(reason.indexOf('sl') > -1 || reason.indexOf('stop') > -1) return 'STOP_LOSS';
  return 'OTHER_LOSS';
}
function getEquityScoreBucket(score){
  score = safeNum(score, NaN);
  if(!Number.isFinite(score)) return '--';
  if(score >= 8) return '8+';
  if(score >= 6) return '6-7';
  if(score >= 4) return '4-5';
  return '0-3';
}
function getEquityHoldBucket(sec){
  sec = safeNum(sec, NaN);
  if(!Number.isFinite(sec)) return '--';
  if(sec < 120) return '<2m';
  if(sec < 300) return '2-5m';
  if(sec < 900) return '5-15m';
  return '15m+';
}
function recordEquityTrade(t){
  if(!t) return;
  if(!Array.isArray(S._equityLedger)) loadEquityLedger();
  var tradeId = makeEquityTradeId(t);
  if(S._equityLedger.some(function(x){ return x && x.tradeId === tradeId; })) return;
  var row = {
    tradeId: tradeId,
    date: t.date || getISTDateKey(),
    mode: S._currentMode || 'DEMO',
    index: S.index || '--',
    type: t.type || '--',
    setupType: t.setupType || t.src || '--',
    entryTime: t.entryTime || '--',
    exitTime: t.exitTime || '--',
    entryPrem: safeNum(t.entryPrem),
    exitPrem: safeNum(t.exitPrem),
    lots: safeNum(t.lotsTraded, t.lots || 0),
    grossPnl: safeNum(t.grossPnL, t.pnl),
    netPnl: safeNum(t.estNetPnL, t.pnl),
    totalCost: safeNum(t.estRoundTripCost),
    holdTimeSeconds: safeNum(t.holdTimeSeconds),
    dayType: t.dayType || '--',
    src: t.src || '--',
    score: safeNum(t.score),
    exitReason: t.exitReason || '--',
    exitQuality: t.exitQuality || '--',
    entryProb: safeNum(t.entryProb),
    volState: t.volState || '--',
    aggressionMode: t.aggressionMode || '--',
    timeAggression: t.timeAggression || '--',
    mfe: safeNum(t.mfe),
    mae: safeNum(t.mae),
    profitLeakPct: safeNum(t.profitLeakPct),
    scoreBucket: getEquityScoreBucket(t.score),
    holdBucket: getEquityHoldBucket(t.holdTimeSeconds),
    economicResult: t.economicResult || (safeNum(t.estNetPnL, t.pnl) > 0 ? 'NET_PROFIT' : 'NET_LOSS'),
    ts: Date.now()
  };
  row.lossBucket = classifyEquityLossBucket(row);
  S._equityLedger.push(row);
  saveEquityLedger();
}
function buildEquityComparator(rows){
  var wins = rows.filter(function(r){ return safeNum(r.netPnl) > 0; });
  var losses = rows.filter(function(r){ return safeNum(r.netPnl) <= 0; });
  var baselineWr = rows.length ? wins.length / rows.length : 0;
  var features = [
    ['setupType','Setup'],
    ['dayType','Day Type'],
    ['type','Option Side'],
    ['index','Index'],
    ['src','Source'],
    ['volState','Vol State'],
    ['aggressionMode','Aggression'],
    ['timeAggression','Time Aggression'],
    ['scoreBucket','Score'],
    ['holdBucket','Hold']
  ];
  var insights = [];
  features.forEach(function(meta){
    var key = meta[0], label = meta[1], map = {};
    rows.forEach(function(r){
      var v = String(r[key] || '--');
      if(!map[v]) map[v] = {n:0,w:0,l:0,net:0};
      map[v].n++;
      if(safeNum(r.netPnl) > 0) map[v].w++; else map[v].l++;
      map[v].net += safeNum(r.netPnl);
    });
    Object.keys(map).forEach(function(v){
      var m = map[v];
      if(m.n < 2 || v === '--') return;
      var wr = m.w / m.n;
      var edge = wr - baselineWr;
      if(edge > 0.15 && m.w >= 2){
        insights.push({kind:'win', label:label, value:v, wr:wr, edge:edge, n:m.n, net:m.net});
      }
      if(m.l >= 2 && wr < baselineWr - 0.15){
        insights.push({kind:'loss', label:label, value:v, wr:wr, edge:(baselineWr-wr), n:m.n, net:m.net});
      }
    });
  });
  insights.sort(function(a,b){ return (b.edge*100 + Math.abs(b.net)/1000) - (a.edge*100 + Math.abs(a.net)/1000); });
  return {
    wins: wins,
    losses: losses,
    baselineWr: baselineWr,
    winPatterns: insights.filter(function(x){ return x.kind === 'win'; }).slice(0,5),
    lossPatterns: insights.filter(function(x){ return x.kind === 'loss'; }).slice(0,5)
  };
}
function getFilteredEquityLedger(){
  var rows = Array.isArray(S._equityLedger) ? S._equityLedger.slice() : [];
  var mode = S._equityViewMode || 'ALL';
  var windowKey = S._equityWindow || 'ALL';
  if(mode !== 'ALL') rows = rows.filter(function(r){ return r.mode === mode; });
  if(windowKey !== 'ALL'){
    var days = windowKey === '7D' ? 7 : 30;
    var cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    rows = rows.filter(function(r){ return safeNum(r.ts) >= cutoff; });
  }
  rows.sort(function(a,b){ return safeNum(a.ts) - safeNum(b.ts); });
  return rows;
}
function drawEquityLedgerCurve(rows){
  var canvas = document.getElementById('equity-ledger-curve');
  if(!canvas) return;
  var ctx = canvas.getContext('2d');
  var w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  if(!rows.length){ ctx.font = '12px sans-serif'; ctx.fillText('No closed trades recorded yet.', 16, 24); return; }
  var equity=[0], dd=[0], cum=0, peak=0, maxDd=0;
  rows.forEach(function(r){ cum += safeNum(r.netPnl); equity.push(cum); peak = Math.max(peak, cum); maxDd = Math.max(maxDd, peak-cum); dd.push(peak-cum); });
  var maxEq=Math.max.apply(null,equity), minEq=Math.min.apply(null,equity), range=(maxEq-minEq)||1;
  ctx.strokeStyle='rgba(255,255,255,.08)'; ctx.lineWidth=1;
  for(var i=0;i<5;i++){ var gy=(h/4)*i; ctx.beginPath(); ctx.moveTo(0,gy); ctx.lineTo(w,gy); ctx.stroke(); }
  if(minEq < 0 && maxEq > 0){ var zy=h-((0-minEq)/range*h); ctx.strokeStyle='rgba(255,255,255,.18)'; ctx.beginPath(); ctx.moveTo(0,zy); ctx.lineTo(w,zy); ctx.stroke(); }
  ctx.strokeStyle='rgba(255,179,0,.55)'; ctx.lineWidth=1.5; ctx.beginPath();
  dd.forEach(function(v,i){ var x=(i/(dd.length-1))*w, y=h-((v)/(maxDd||1)*h); if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y); }); ctx.stroke();
  ctx.strokeStyle=cum>=0?'#00d4aa':'#ff5a6b'; ctx.lineWidth=2.2; ctx.beginPath();
  equity.forEach(function(v,i){ var x=(i/(equity.length-1))*w, y=h-((v-minEq)/range*h); if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y); }); ctx.stroke();
  ctx.fillStyle=cum>=0?'#00d4aa':'#ff5a6b'; var lx=w, ly=h-((cum-minEq)/range*h); ctx.beginPath(); ctx.arc(lx,ly,4,0,Math.PI*2); ctx.fill();
}
function renderEquityTab(){
  loadEquityLedger();
  var rows = getFilteredEquityLedger();
  var metricsEl = document.getElementById('equity-metrics');
  var dailyEl = document.getElementById('equity-daily-summary');
  var setupBody = document.getElementById('equity-setup-body');
  var recentBody = document.getElementById('equity-recent-body');
  var lossBody = document.getElementById('equity-loss-body');
  var compareEl = document.getElementById('equity-compare-body');
  function metric(label, value, color){ return '<div style="background:rgba(255,255,255,.02);border:1px solid var(--border);border-radius:8px;padding:10px 12px"><div style="font-size:9px;color:var(--text3);letter-spacing:1px;text-transform:uppercase">'+label+'</div><div style="margin-top:6px;font-size:16px;font-weight:700;color:'+(color||'var(--text1)')+'">'+value+'</div></div>'; }
  if(metricsEl){
    if(!rows.length){
      metricsEl.innerHTML = metric('Closed Trades','0') + metric('Net P&L','₹0','var(--text3)') + metric('Win Rate','0%') + metric('Max Drawdown','₹0');
    } else {
      var wins = rows.filter(function(r){ return safeNum(r.netPnl) > 0; }).length;
      var net = rows.reduce(function(a,r){ return a + safeNum(r.netPnl); }, 0);
      var gross = rows.reduce(function(a,r){ return a + safeNum(r.grossPnl); }, 0);
      var cost = rows.reduce(function(a,r){ return a + safeNum(r.totalCost); }, 0);
      var cum=0, peak=0, maxDd=0;
      rows.forEach(function(r){ cum += safeNum(r.netPnl); peak = Math.max(peak, cum); maxDd = Math.max(maxDd, peak-cum); });
      var avgNet = net / rows.length;
      metricsEl.innerHTML = [
        metric('Closed Trades', String(rows.length)),
        metric('Net P&L', (net>=0?'+':'')+'₹'+net.toFixed(0), net>=0?'var(--buy)':'var(--sell)'),
        metric('Win Rate', Math.round(wins/rows.length*100)+'%', wins/rows.length>=0.5?'var(--buy)':'var(--sell)'),
        metric('Avg / Trade', (avgNet>=0?'+':'')+'₹'+avgNet.toFixed(0), avgNet>=0?'var(--buy)':'var(--sell)'),
        metric('Gross P&L', (gross>=0?'+':'')+'₹'+gross.toFixed(0), gross>=0?'var(--buy)':'var(--sell)'),
        metric('Costs', '₹'+cost.toFixed(0), 'var(--warn)'),
        metric('Max Drawdown', '₹'+maxDd.toFixed(0), 'var(--warn)')
      ].join('');
    }
  }
  if(dailyEl){
    if(!rows.length){ dailyEl.innerHTML = '<div style="color:var(--text3)">No persisted trade ledger yet.</div>'; }
    else {
      var byDay = {};
      rows.forEach(function(r){ var k=r.date||'--'; if(!byDay[k]) byDay[k]={trades:0, net:0, wins:0}; byDay[k].trades++; byDay[k].net+=safeNum(r.netPnl); if(safeNum(r.netPnl)>0) byDay[k].wins++; });
      var days = Object.keys(byDay).sort().reverse().slice(0,8);
      dailyEl.innerHTML = days.map(function(k){ var d=byDay[k]; var wr=Math.round(d.wins/d.trades*100); return '<div style="display:flex;justify-content:space-between;border-bottom:1px solid var(--border);padding:6px 0"><span style="color:var(--text2)">'+E(k)+'</span><span style="color:var(--text3)">'+d.trades+' trades</span><span style="color:'+(d.net>=0?'var(--buy)':'var(--sell)')+'">'+(d.net>=0?'+':'')+'₹'+d.net.toFixed(0)+'</span><span style="color:'+(wr>=50?'var(--buy)':'var(--sell)')+'">'+wr+'%</span></div>'; }).join('');
    }
  }

  if(lossBody){
    var lossRows = rows.filter(function(r){ return safeNum(r.netPnl) <= 0; });
    if(!lossRows.length) lossBody.innerHTML = '<tr><td colspan="5" class="empty">No losing trades yet</td></tr>';
    else {
      var buckets = {};
      lossRows.forEach(function(r){
        var k = r.lossBucket || classifyEquityLossBucket(r);
        if(!buckets[k]) buckets[k] = {n:0, net:0, setups:{}, reasons:{}};
        buckets[k].n++;
        buckets[k].net += safeNum(r.netPnl);
        var sk = r.setupType || r.src || '--';
        buckets[k].setups[sk] = (buckets[k].setups[sk] || 0) + 1;
        var rk = r.exitQuality || r.exitReason || '--';
        buckets[k].reasons[rk] = (buckets[k].reasons[rk] || 0) + 1;
      });
      function pickTop(map){
        var keys = Object.keys(map || {});
        if(!keys.length) return '--';
        keys.sort(function(a,b){ return map[b] - map[a]; });
        return keys[0];
      }
      lossBody.innerHTML = Object.keys(buckets).sort(function(a,b){ return buckets[a].net - buckets[b].net; }).map(function(k){
        var b = buckets[k];
        return '<tr>'+
          '<td style="color:var(--sell);font-size:11px">'+E(k.replace(/_/g,' '))+'</td>'+
          '<td>'+b.n+'</td>'+
          '<td style="color:var(--sell)">₹'+Math.abs(b.net).toFixed(0)+'</td>'+
          '<td>'+E(pickTop(b.reasons))+'</td>'+
          '<td>'+E(pickTop(b.setups))+'</td>'+
        '</tr>';
      }).join('');
    }
  }
  if(compareEl){
    if(!rows.length) compareEl.innerHTML = '<div style="color:var(--text3)">No comparator data yet.</div>';
    else {
      var cmp = buildEquityComparator(rows);
      var topWins = cmp.winPatterns.length ? cmp.winPatterns.map(function(x){
        return '<div style="padding:8px 0;border-bottom:1px solid var(--border)"><span style="color:var(--buy)">'+E(x.label+': '+x.value)+'</span><span style="color:var(--text3)"> · '+x.n+' trades · '+Math.round(x.wr*100)+'% win · '+(x.net>=0?'+':'')+'₹'+x.net.toFixed(0)+'</span></div>';
      }).join('') : '<div style="color:var(--text3)">Need more winning trades to detect repeated patterns.</div>';
      var topLoss = cmp.lossPatterns.length ? cmp.lossPatterns.map(function(x){
        return '<div style="padding:8px 0;border-bottom:1px solid var(--border)"><span style="color:var(--sell)">'+E(x.label+': '+x.value)+'</span><span style="color:var(--text3)"> · '+x.n+' trades · '+Math.round(x.wr*100)+'% win · '+(x.net>=0?'+':'')+'₹'+x.net.toFixed(0)+'</span></div>';
      }).join('') : '<div style="color:var(--text3)">Need more losing trades to isolate weak clusters.</div>';
      compareEl.innerHTML =
        '<div style="font-size:11px;color:var(--text2);margin-bottom:10px">Baseline win rate: <span style="color:'+(cmp.baselineWr>=0.5?'var(--buy)':'var(--sell)')+'">'+Math.round(cmp.baselineWr*100)+'%</span> · Winners vs losers comparator updates automatically from ledger rows.</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">'+
          '<div><div style="font-size:9px;color:var(--text3);letter-spacing:2px;text-transform:uppercase;margin-bottom:6px">What positive trades had in common</div>'+topWins+'</div>'+
          '<div><div style="font-size:9px;color:var(--text3);letter-spacing:2px;text-transform:uppercase;margin-bottom:6px">What losses had in common</div>'+topLoss+'</div>'+
        '</div>';
    }
  }

  if(setupBody){
    if(!rows.length) setupBody.innerHTML = '<tr><td colspan="4" class="empty">No closed trades yet</td></tr>';
    else {
      var bySetup={}; rows.forEach(function(r){ var k=r.setupType||r.src||'--'; if(!bySetup[k]) bySetup[k]={n:0,w:0,net:0}; bySetup[k].n++; if(safeNum(r.netPnl)>0) bySetup[k].w++; bySetup[k].net+=safeNum(r.netPnl); });
      setupBody.innerHTML = Object.keys(bySetup).sort(function(a,b){ return bySetup[b].net - bySetup[a].net; }).slice(0,8).map(function(k){ var s=bySetup[k], wr=Math.round(s.w/s.n*100); return '<tr><td style="color:var(--accent);font-size:11px">'+E(k)+'</td><td>'+s.n+'</td><td style="color:'+(wr>=50?'var(--buy)':'var(--sell)')+'">'+wr+'%</td><td style="color:'+(s.net>=0?'var(--buy)':'var(--sell)')+'">'+(s.net>=0?'+':'')+'₹'+s.net.toFixed(0)+'</td></tr>'; }).join('');
    }
  }
  if(recentBody){
    if(!rows.length) recentBody.innerHTML = '<tr><td colspan="4" class="empty">No closed trades yet</td></tr>';
    else {
      recentBody.innerHTML = rows.slice().reverse().slice(0,10).map(function(r){ return '<tr><td>'+E(r.date||'--')+'</td><td>'+E(r.mode||'--')+'</td><td>'+E((r.type||'--')+' · '+(r.index||'--'))+'</td><td style="color:'+(safeNum(r.netPnl)>=0?'var(--buy)':'var(--sell)')+'">'+(safeNum(r.netPnl)>=0?'+':'')+'₹'+safeNum(r.netPnl).toFixed(0)+'</td></tr>'; }).join('');
    }
  }
  drawEquityLedgerCurve(rows);
}
function exportEquityLedger(){
  loadEquityLedger();
  var rows = getFilteredEquityLedger();
  if(!rows.length){ toast('warn','No equity ledger rows to export'); return; }
  var csv = [['date','mode','index','type','setupType','entryTime','exitTime','entryPrem','exitPrem','lots','grossPnl','netPnl','totalCost','dayType','score','scoreBucket','holdBucket','exitQuality','exitReason','lossBucket','src','volState','aggressionMode','timeAggression']].concat(rows.map(function(r){
    return [r.date,r.mode,r.index,r.type,r.setupType,r.entryTime,r.exitTime,r.entryPrem,r.exitPrem,r.lots,r.grossPnl,r.netPnl,r.totalCost,r.dayType,r.score,r.scoreBucket,r.holdBucket,r.exitQuality,r.exitReason,r.lossBucket,r.src,r.volState,r.aggressionMode,r.timeAggression];
  }));
  var content = csv.map(function(r){
    return r.map(function(v){ return '"'+String(v).replace(/"/g,'""')+'"'; }).join(',');
  }).join('\n');
  var a=document.createElement('a');
  a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(content);
  a.download='equity_ledger_'+getISTDateKey()+'.csv';
  a.click();
}
function clearEquityLedger(){
  if(!confirm('Clear the persistent Equity ledger for all recorded closed trades?')) return;
  S._equityLedger = []; saveEquityLedger(); renderEquityTab(); addLog('sys','🗑 Equity ledger cleared');
}
function initEquityTab(){
  loadEquityLedger();
  var modeEl=document.getElementById('equity-mode-filter');
  var winEl=document.getElementById('equity-window-filter');
  var clrEl=document.getElementById('equity-clear-btn');
  if(modeEl){ modeEl.value = S._equityViewMode || 'ALL'; modeEl.addEventListener('change', function(){ S._equityViewMode = modeEl.value; renderEquityTab(); }); }
  if(winEl){ winEl.value = S._equityWindow || 'ALL'; winEl.addEventListener('change', function(){ S._equityWindow = winEl.value; renderEquityTab(); }); }
  if(clrEl){ clrEl.addEventListener('click', clearEquityLedger); }
}

function renderPerfStats(){
  var j = S.journal;

  function fmtP(n){ return Math.abs(n)>=1000?(n/1000).toFixed(1)+'K':n.toFixed(0); }
  function colorPnl(n){ return n>=0?'var(--buy)':'var(--sell)'; }
  function colorWr(wr){ return wr>=50?'var(--buy)':'var(--sell)'; }

  // Build aggregated maps
  var src={}, dt={}, eq={};
  j.forEach(function(t){
    // Source
    if(!src[t.src]) src[t.src]={n:0,w:0,pnl:0,wins:[],losses:[]};
    src[t.src].n++; src[t.src].pnl+=t.pnl;
    if(t.pnl>0){src[t.src].w++;src[t.src].wins.push(t.pnl);}
    else src[t.src].losses.push(t.pnl);
    // Day type
    var d=t.dayType||'UNKNOWN';
    if(!dt[d]) dt[d]={n:0,w:0,pnl:0,wins:[],losses:[]};
    dt[d].n++; dt[d].pnl+=t.pnl;
    if(t.pnl>0){dt[d].w++;dt[d].wins.push(t.pnl);}
    else dt[d].losses.push(t.pnl);
    // Exit quality
    var q=t.exitQuality||'--';
    if(!eq[q]) eq[q]={n:0};
    eq[q].n++;
  });

  var eqImplication={
    PROFIT:     'Trade worked — thesis correct',
    SL_CHURN:   'No follow-through — review entry timing',
    SL_FAIL:    'Directional failure — review setup quality',
    SL_FAST_FAIL:'Fast rejection — entry may be too early',
    SL_REVERSAL:'Strong reversal after run — review exits'
  };

  function buildRows(map, labelFn, accentColor){
    if(!Object.keys(map).length) return '<tr><td colspan="6" class="empty">No trades yet</td></tr>';
    return Object.keys(map).sort(function(a,b){return map[b].n - map[a].n;}).map(function(k){
      var s=map[k];
      var wr=Math.round(s.w/s.n*100);
      var avgW=s.wins.length ? s.wins.reduce(function(a,b){return a+b;},0)/s.wins.length : 0;
      var avgL=s.losses.length ? s.losses.reduce(function(a,b){return a+b;},0)/s.losses.length : 0;
      return '<tr>'+
        '<td style="color:'+accentColor+';font-size:11px">'+E(labelFn?labelFn(k):k)+'</td>'+
        '<td>'+(+s.n)+'</td>'+
        '<td style="color:'+colorWr(wr)+'">'+wr+'%</td>'+
        '<td style="color:var(--buy)">'+( s.wins.length?'+'+fmtP(avgW):'--')+'</td>'+
        '<td style="color:var(--sell)">'+(s.losses.length?fmtP(avgL):'--')+'</td>'+
        '<td style="color:'+colorPnl(s.pnl)+'">'+(s.pnl>=0?'+':'')+fmtP(s.pnl)+'</td>'+
      '</tr>';
    }).join('');
  }

  var dtLabels={TREND_DAY:'TREND',GAP_TREND_DAY:'GAP TREND',SIDEWAYS_DAY:'SIDEWAYS',
                FAKE_BREAKOUT_DAY:'FAKE BO',VOLATILE_EXPIRY_DAY:'VOLATILE',UNKNOWN:'UNKNOWN'};

  // Write source table
  var srcBody=document.getElementById('perf-src-body');
  if(srcBody) srcBody.innerHTML = j.length ? buildRows(src, null, 'var(--accent)') :
    '<tr><td colspan="6" class="empty">No trades yet</td></tr>';

  // Write day type table
  var dtBody=document.getElementById('perf-dt-body');
  if(dtBody) dtBody.innerHTML = j.length ? buildRows(dt, function(k){return dtLabels[k]||k;}, 'var(--fno)') :
    '<tr><td colspan="6" class="empty">No trades yet</td></tr>';

  // Write exit quality table
  var eqBody=document.getElementById('perf-eq-body');
  if(eqBody){
    if(!j.length){ eqBody.innerHTML='<tr><td colspan="4" class="empty">No trades yet</td></tr>'; }
    else {
      eqBody.innerHTML = Object.keys(eq).sort(function(a,b){return eq[b].n-eq[a].n;}).map(function(k){
        var pct=Math.round(eq[k].n/j.length*100);
        var imp=eqImplication[k]||'--';
        var col=k==='PROFIT'?'var(--buy)':k==='SL_CHURN'?'var(--warn)':'var(--sell)';
        return '<tr><td style="color:'+col+';font-size:10px">'+E(k)+'</td>'+
               '<td>'+(+eq[k].n)+'</td><td>'+pct+'%</td>'+
               '<td style="font-size:10px;color:var(--text3)">'+E(imp)+'</td></tr>';
      }).join('');
    }
  }

  // Session summary panel
  var sumBody=document.getElementById('perf-summary-body');
  if(sumBody){
    if(!j.length){ sumBody.innerHTML='<div style="color:var(--text3)">Start trading to see session stats here.</div>'; }
    else {
      var wins=j.filter(function(t){return t.pnl>0;}).length;
      var losses=j.length-wins;
      var winPct = wins/j.length;
      var lossPct = losses/j.length;
      var totalPnl=j.reduce(function(a,t){return a+t.pnl;},0);
      var avgWin=wins?j.filter(function(t){return t.pnl>0;}).reduce(function(a,t){return a+t.pnl;},0)/wins:0;
      var avgLoss=losses?j.filter(function(t){return t.pnl<=0;}).reduce(function(a,t){return a+t.pnl;},0)/losses:0;
      
      // 🚨 EXPECTANCY (MOST IMPORTANT)
      var expectancy = (winPct * avgWin) + (lossPct * avgLoss);
      var expectancyColor = expectancy > 0 ? 'var(--buy)' : 'var(--sell)';
      
      // 📉 DRAWDOWN
      var cumPnl = 0;
      var peakPnl = 0;
      var maxDD = 0;
      var currentDD = 0;
      j.forEach(function(t){
        cumPnl += t.pnl;
        if(cumPnl > peakPnl) peakPnl = cumPnl;
        var dd = peakPnl - cumPnl;
        if(dd > maxDD) maxDD = dd;
      });
      currentDD = peakPnl - cumPnl;
      
      var rr=avgLoss?Math.abs(avgWin/avgLoss).toFixed(2):'--';
      var pf=(losses&&avgLoss)?Math.abs(avgWin*wins/(avgLoss*losses)).toFixed(2):'--';
      var bestTrade=wins?j.filter(function(t){return t.pnl>0;}).reduce(function(a,t){return t.pnl>a?t.pnl:a;},0):0;
      var worstTrade=losses?j.filter(function(t){return t.pnl<=0;}).reduce(function(a,t){return t.pnl<a?t.pnl:a;},0):0;
      function row(k,v,vc){ return '<div style="display:flex;justify-content:space-between;border-bottom:1px solid var(--border);padding:3px 0"><span style="color:var(--text3)">'+k+'</span><span style="color:'+(vc||'var(--text)')+'">'+v+'</span></div>'; }
      sumBody.innerHTML=
        row('Total trades', j.length)+
        row('Wins / Losses', wins+' / '+losses)+
        row('Win rate', Math.round(wins/j.length*100)+'%', wins/j.length>=0.5?'var(--buy)':'var(--sell)')+
        '<div style="border-bottom:2px solid var(--accent);margin:4px 0"></div>'+
        row('🚨 Expectancy', (expectancy>=0?'+':'')+fmtP(expectancy)+'₹', expectancyColor)+
        '<div style="border-bottom:2px solid var(--accent);margin:4px 0"></div>'+
        row('Total P&L', (totalPnl>=0?'+':'')+fmtP(totalPnl)+'₹', colorPnl(totalPnl))+
        row('Avg win', wins?'+'+fmtP(avgWin)+'₹':'--', 'var(--buy)')+
        row('Avg loss', losses?fmtP(avgLoss)+'₹':'--', 'var(--sell)')+
        row('Risk:Reward', rr+'R')+
        row('Profit factor', pf)+
        row('Best trade', wins?'+'+fmtP(bestTrade)+'₹':'--', 'var(--buy)')+
        row('Worst trade', losses?fmtP(worstTrade)+'₹':'--', 'var(--sell)')+
        '<div style="border-bottom:2px solid var(--accent);margin:4px 0"></div>'+
        row('📉 Max drawdown', '-'+fmtP(maxDD)+'₹', 'var(--warn)')+
        row('Current DD', currentDD>0?'-'+fmtP(currentDD)+'₹':'0₹', currentDD>0?'var(--warn)':'var(--text3)');
    }
  }
  
  // 🔍 BY MODE (OPENING vs STRUCTURED)
  var modeBody=document.getElementById('perf-mode-body');
  if(modeBody){
    var mode = {};
    j.forEach(function(t){
      // Extract mode from source or use a heuristic
      var m = 'STRUCTURED'; // Default
      if(t.src && t.src.indexOf('_EARLY')>-1) m = 'OPENING';
      // Or check entry time for opening range
      var hour = parseInt(t.entryTime.split(':')[0]);
      var min = parseInt(t.entryTime.split(':')[1]);
      if(hour === 9 && min < 45) m = 'OPENING';
      
      if(!mode[m]) mode[m]={n:0,w:0,pnl:0};
      mode[m].n++;
      mode[m].pnl += t.pnl;
      if(t.pnl>0) mode[m].w++;
    });
    
    if(!j.length){
      modeBody.innerHTML='<tr><td colspan="4" class="empty">No trades yet</td></tr>';
    } else {
      modeBody.innerHTML = Object.keys(mode).sort().map(function(k){
        var m = mode[k];
        var wr = Math.round(m.w/m.n*100);
        return '<tr>'+
          '<td style="color:var(--accent);font-size:11px">'+E(k)+'</td>'+
          '<td>'+(+m.n)+'</td>'+
          '<td style="color:'+colorWr(wr)+'">'+wr+'%</td>'+
          '<td style="color:'+colorPnl(m.pnl)+'">'+(m.pnl>=0?'+':'')+fmtP(m.pnl)+'₹</td>'+
        '</tr>';
      }).join('');
    }
  }
  
  // 🎯 BY SCORE BUCKET
  var scoreBody=document.getElementById('perf-score-body');
  if(scoreBody){
    var scoreBuckets = {'0-3':[],'3-4':[],'4-5':[],'5-6':[],'6-7':[],'7+':[]};
    j.forEach(function(t){
      var score = t.score || 0;
      var bucket;
      if(score < 3) bucket = '0-3';
      else if(score < 4) bucket = '3-4';
      else if(score < 5) bucket = '4-5';
      else if(score < 6) bucket = '5-6';
      else if(score < 7) bucket = '6-7';
      else bucket = '7+';
      scoreBuckets[bucket].push(t);
    });
    
    if(!j.length){
      scoreBody.innerHTML='<tr><td colspan="4" class="empty">No trades yet</td></tr>';
    } else {
      scoreBody.innerHTML = Object.keys(scoreBuckets).filter(function(k){
        return scoreBuckets[k].length > 0;
      }).map(function(k){
        var trades = scoreBuckets[k];
        var wins = trades.filter(function(t){return t.pnl>0;}).length;
        var wr = Math.round(wins/trades.length*100);
        var totalPnl = trades.reduce(function(a,t){return a+t.pnl;},0);
        return '<tr>'+
          '<td style="color:var(--accent);font-size:11px">Score '+E(k)+'</td>'+
          '<td>'+(+trades.length)+'</td>'+
          '<td style="color:'+colorWr(wr)+'">'+wr+'%</td>'+
          '<td style="color:'+colorPnl(totalPnl)+'">'+(totalPnl>=0?'+':'')+fmtP(totalPnl)+'₹</td>'+
        '</tr>';
      }).join('');
    }
  }
  
  // 📈 EQUITY CURVE
  var equityCanvas = document.getElementById('equity-curve');
  if(equityCanvas && j.length > 0){
    var ctx = equityCanvas.getContext('2d');
    var w = equityCanvas.width;
    var h = equityCanvas.height;
    
    // Clear canvas
    ctx.clearRect(0,0,w,h);
    
    // Calculate equity curve
    var equity = [0];
    var cumulative = 0;
    j.forEach(function(t){
      cumulative += t.pnl;
      equity.push(cumulative);
    });
    
    var maxEquity = Math.max.apply(null, equity);
    var minEquity = Math.min.apply(null, equity);
    var range = maxEquity - minEquity || 1;
    
    // Draw grid lines
    ctx.strokeStyle = 'rgba(100,100,100,0.1)';
    ctx.lineWidth = 1;
    for(var i=0; i<5; i++){
      var y = (h/4)*i;
      ctx.beginPath();
      ctx.moveTo(0,y);
      ctx.lineTo(w,y);
      ctx.stroke();
    }
    
    // Draw zero line
    if(minEquity < 0 && maxEquity > 0){
      var zeroY = h - ((0 - minEquity) / range * h);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.moveTo(0, zeroY);
      ctx.lineTo(w, zeroY);
      ctx.stroke();
    }
    
    // Draw equity curve
    ctx.strokeStyle = cumulative >= 0 ? '#00ff88' : '#ff4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    equity.forEach(function(e, i){
      var x = (i / (equity.length-1)) * w;
      var y = h - ((e - minEquity) / range * h);
      if(i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    
    // Draw endpoint
    var lastX = w;
    var lastY = h - ((cumulative - minEquity) / range * h);
    ctx.fillStyle = cumulative >= 0 ? '#00ff88' : '#ff4444';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 4, 0, Math.PI*2);
    ctx.fill();
  }
}


// Used by Shared Settings, Live Indicators, and any future collapsible panels.
// Reads/writes the toggle label between ▼ EXPAND and ▲ COLLAPSE.
function toggleSection(bodyId){
  var body   = document.getElementById(bodyId);
  if(!body) return;
  var isOpen = body.style.display !== 'none';
  body.style.display = isOpen ? 'none' : 'block';
  // Derive toggle label ID: bodyId -> bodyId with 'body' replaced by 'toggle'
  // e.g. 'shared-settings-body' -> 'shared-settings-toggle'
  //      'ind-panel-body'        -> 'ind-panel-toggle'
  var toggleId = bodyId.replace('-body','-toggle').replace('-panel-body','-panel-toggle');
  var lbl = document.getElementById(toggleId);
  if(lbl) lbl.textContent = isOpen ? '▼ EXPAND' : '▲ COLLAPSE';
}

// ═══════════════════════════════════════════════════════════════
// BOTTOM PANEL — TAB SWITCHING
// ═══════════════════════════════════════════════════════════════
var _curBTab = 'orders';
function switchBTab(name){
  _curBTab = name;
  ['orders','log','journal','perf','equity','bt'].forEach(function(t){
    var tab=document.getElementById('btab-'+t);
    var pane=document.getElementById('bpane-'+t);
    if(tab) tab.className='btab'+(t===name?' on':'');
    if(pane) pane.style.display='none';
  });
  var activePan = document.getElementById('bpane-'+name);
  if(activePan) activePan.style.display='block';
  // Action button label
  var ab=document.getElementById('panel-action-btn');
  var eb=document.getElementById('panel-export-btn');
  if(name==='orders'){ab.textContent='CLEAR';ab.style.display='';eb.style.display='none';}
  else if(name==='log'){ab.textContent='CLEAR';ab.style.display='';eb.style.display='';eb.textContent='⬇ CSV';}
  else if(name==='journal'){ab.style.display='none';eb.style.display='';renderJournal();}
  else if(name==='perf'){ab.style.display='none';eb.style.display='';eb.textContent='⬇ CSV';renderPerfStats();}
  else if(name==='equity'){ab.style.display='none';eb.style.display='';eb.textContent='⬇ CSV';renderEquityTab();}
  else{ab.style.display='none';eb.style.display='none';}
}
function panelAction(){
  if(_curBTab==='orders'){S.orders=[];renderOrders();}
  else if(_curBTab==='log'){document.getElementById('logbox').innerHTML='';}
}
function panelExport(){
  if(_curBTab==='journal'){
    // Export based on active journal sub-tab
    if(_curJTab === 'signals') exportJournal('signals');
    else if(_curJTab === 'summary') exportJournal('summary');
    else exportJournal('trades');
  }
  else if(_curBTab==='perf') exportJournal('summary');
  else if(_curBTab==='equity') exportEquityLedger();
  else if(_curBTab==='log') exportActivityLog();
}

// ── Journal sub-tabs ──────────────────────────────────────────
var _curJTab = 'trades';
function switchJTab(name){
  _curJTab = name;
  ['trades','signals','summary'].forEach(function(t){
    var tab=document.getElementById('jsubtab-'+t);
    var pane=document.getElementById('jpane-'+t);
    if(tab) tab.className='btab-sm'+(t===name?' on':'');
    if(pane) pane.style.display=t===name?'block':'none';
  });
  if(name==='trades')   renderJournalTrades();
  if(name==='signals')  renderJournalSignals();
  if(name==='summary')  renderJournalSummary();
}

// ═══════════════════════════════════════════════════════════════
// JOURNAL — RENDER & EXPORT
// ═══════════════════════════════════════════════════════════════
function renderJournal(){
  renderJournalTrades();
  renderJournalSignals();
  try{ renderTestingLabAnalytics(); }catch(_){ }
}

function renderJournalTrades(){
  var el=document.getElementById('jpane-trades');
  if(!el) return;
  if(!S.journal.length){
    el.innerHTML='<div style="padding:24px;text-align:center;color:var(--text3);font-size:11px">No trades recorded yet. Start the engine to populate the journal.</div>';
    return;
  }
  var html='<table class="jt"><thead><tr>';
  html+='<th>Date</th><th>In</th><th>Out</th><th>Type</th><th>Source</th><th>Entry ₹</th><th>Exit ₹</th><th>Lots</th><th>P&L ₹</th><th>Exit Quality</th><th>Day Type</th><th>Exit Reason</th><th>Result</th>';
  html+='</tr></thead><tbody>';
  S.journal.slice().reverse().forEach(function(t){
    var win=t.pnl>0;
    var exitReasonStr = String(t.exitReason==null?'':t.exitReason);
    html+='<tr>';
    html+='<td>'+E(t.date)+'</td>';
    html+='<td>'+E(t.entryTime)+'</td>';
    html+='<td>'+E(t.exitTime)+'</td>';
    html+='<td style="color:'+(t.type==='CALL'?'var(--buy)':'var(--sell)')+'">'+E(t.type)+'</td>';
    html+='<td style="color:var(--accent)">'+E(t.src)+'</td>';
    html+='<td>'+(+t.entryPrem).toFixed(2)+'</td>';
    html+='<td>'+(+t.exitPrem).toFixed(2)+'</td>';
    html+='<td>'+(+t.lots)+'</td>';
    html+='<td style="color:'+(win?'var(--buy)':'var(--sell)')+'">'+(win?'+':'')+(+t.pnl).toFixed(0)+'</td>';
    html+='<td style="font-size:10px;color:var(--text2)">'+E(t.exitQuality)+'</td>';
    html+='<td style="font-size:10px;color:var(--text2)">'+E(t.dayType)+'</td>';
    html+='<td style="font-size:10px;color:var(--text3);max-width:200px;overflow:hidden;text-overflow:ellipsis" title="'+E(exitReasonStr)+'">'+E(exitReasonStr.slice(0,40))+(exitReasonStr.length>40?'…':'')+'</td>';
    html+='<td><span style="font-size:9px;padding:2px 6px;background:'+(win?'rgba(0,230,118,.12)':'rgba(255,71,87,.12)')+';color:'+(win?'var(--buy)':'var(--sell)')+'">'+E(t.result)+'</span></td>';
    html+='</tr>';
  });
  html+='</tbody></table>';
  el.innerHTML=html;
}

function renderJournalSignals(){
  var el=document.getElementById('jpane-signals');
  if(!el) return;
  
  var html = '';
  
  // Add signal counter and clear timestamp info
  var signalCount = S.signalLog.length;
  var clearInfo = '';
  if(S._journalClearedAt){
    var timeSinceClear = Math.floor((Date.now() - S._journalClearedAt.getTime()) / 1000);
    var mins = Math.floor(timeSinceClear / 60);
    var secs = timeSinceClear % 60;
    var timeStr = mins > 0 ? mins + 'm ' + secs + 's ago' : secs + 's ago';
    clearInfo = '<span style="color:var(--text3);font-size:10px"> · Last cleared: ' + timeStr + '</span>';
  }
  
  var candStats = getSetupCandidateStats();
  html += '<div style="padding:8px 12px;background:var(--bg2);border-bottom:1px solid var(--border);font-size:11px;color:var(--text2)">';
  html += '<strong style="color:var(--accent)">Signals logged: ' + signalCount + '</strong>' + clearInfo;
  html += '<span style="margin-left:10px;color:var(--text2)">Candidates: <span style="color:var(--accent)">'+candStats.total+'</span></span>';
  html += '<span style="margin-left:10px;color:var(--text2)">Pending: <span style="color:var(--warn)">'+candStats.pending+'</span></span>';
  html += '<span style="margin-left:10px;color:var(--text2)">Blocked: <span style="color:var(--sell)">'+candStats.blocked+'</span></span>';
  html += '<span style="margin-left:10px;color:var(--text2)">Taken: <span style="color:var(--buy)">'+candStats.taken+'</span></span>';
  html += '<span style="float:right;color:var(--text3)">Showing last 200 · exportCandidates()</span>';
  html += '</div>';
  
  if(S.setupCandidates && S.setupCandidates.length){
    var tops = Object.keys(candStats.byCategory).sort(function(a,b){ return candStats.byCategory[b]-candStats.byCategory[a]; }).slice(0,4);
    if(tops.length){
      html += '<div style="padding:8px 12px;border-bottom:1px solid var(--border);font-size:10px;color:var(--text3)">Top blocker categories: ' + tops.map(function(k){
        var color = (k === 'ECONOMIC' || k === 'PHASE' || k === 'RSI_EXTREME' || k === 'VWAP' || k === 'TREND') ? 'var(--sell)' : 'var(--text2)';
        return '<span style="margin-right:10px;color:'+color+'">'+k+': '+candStats.byCategory[k]+'</span>';
      }).join('') + '</div>';
    }
  }
  if(!S.signalLog.length){
    html += '<div style="padding:24px;text-align:center;color:var(--text3);font-size:11px">No signals recorded yet.</div>';
    el.innerHTML = html;
    return;
  }
  
  html += '<table class="jt"><thead><tr>';
  html+='<th>Time</th><th>Signal</th><th>Source</th><th>RSI</th><th>EMA9</th><th>EMA20</th><th>VWAP</th><th>Score</th><th>Day Type</th><th>Exit Qual</th><th>Reason</th>';
  html+='</tr></thead><tbody>';
  S.signalLog.slice(-200).reverse().forEach(function(s){
    var reasonStr = String(s.reason==null?'':s.reason);
    html+='<tr>';
    html+='<td>'+E(s.ts)+'</td>';
    var sigText = s.state || s.sig;
    var sigColor = /^CALL/.test(sigText) ? 'var(--buy)' : (/^PUT/.test(sigText) ? 'var(--sell)' : 'var(--text3)');
    html+='<td style="color:'+sigColor+'">'+E(sigText)+'</td>';
    html+='<td style="color:var(--accent);font-size:10px">'+E(s.src)+'</td>';
    html+='<td>'+E(s.r9)+'</td>';
    html+='<td style="font-size:10px">'+E(s.e9)+'</td>';
    html+='<td style="font-size:10px">'+E(s.e20)+'</td>';
    html+='<td style="font-size:10px">'+E(s.vwap)+'</td>';
    html+='<td>'+E(s.score)+'</td>';
    html+='<td style="font-size:10px;color:var(--text2)">'+E(s.dayType)+'</td>';
    html+='<td style="font-size:10px;color:var(--text2)">'+E(s.exitQual)+'</td>';
    html+='<td style="font-size:10px;color:var(--text3);max-width:220px;overflow:hidden;text-overflow:ellipsis" title="'+E(reasonStr)+'">'+E(reasonStr.slice(0,45))+(reasonStr.length>45?'…':'')+'</td>';
    html+='</tr>';
  });
  html+='</tbody></table>';
  el.innerHTML=html;
}

function renderJournalSummary(){
  var el=document.getElementById('jpane-summary');
  if(!el) return;
  var j=S.journal;
  if(!j.length){el.innerHTML='<div style="color:var(--text3);font-size:11px;padding:20px 0">No trades yet.</div>';return;}
  var wins=j.filter(function(t){return t.pnl>0;}).length;
  var losses=j.length-wins;
  var totalPnl=j.reduce(function(a,t){return a+t.pnl;},0);
  var avgWin=wins?j.filter(function(t){return t.pnl>0;}).reduce(function(a,t){return a+t.pnl;},0)/wins:0;
  var avgLoss=losses?j.filter(function(t){return t.pnl<=0;}).reduce(function(a,t){return a+t.pnl;},0)/losses:0;
  var maxWin=j.reduce(function(a,t){return Math.max(a,t.pnl);},0);
  var maxLoss=j.reduce(function(a,t){return Math.min(a,t.pnl);},0);
  var wr=j.length?Math.round(wins/j.length*100):0;
  var srcMap={};
  j.forEach(function(t){if(!srcMap[t.src])srcMap[t.src]={n:0,pnl:0,w:0};srcMap[t.src].n++;srcMap[t.src].pnl+=t.pnl;if(t.pnl>0)srcMap[t.src].w++;});
  var html='<div class="bt-stat-row">';
  html+='<div class="bt-stat '+(totalPnl>=0?'pos':'neg')+'"><div class="bsv">₹'+(Math.abs(totalPnl)>=1000?(totalPnl/1000).toFixed(1)+'K':totalPnl.toFixed(0))+'</div><div class="bsl">Total P&L</div></div>';
  html+='<div class="bt-stat acc"><div class="bsv">'+j.length+'</div><div class="bsl">Trades</div></div>';
  html+='<div class="bt-stat '+(wr>=50?'pos':'warn')+'"><div class="bsv">'+wr+'%</div><div class="bsl">Win Rate</div></div>';
  html+='<div class="bt-stat"><div class="bsv" style="font-size:13px">'+wins+' / '+losses+'</div><div class="bsl">W / L</div></div>';
  html+='</div>';
  html+='<div class="bt-stat-row">';
  html+='<div class="bt-stat pos"><div class="bsv">₹'+avgWin.toFixed(0)+'</div><div class="bsl">Avg Win</div></div>';
  html+='<div class="bt-stat neg"><div class="bsv">₹'+Math.abs(avgLoss).toFixed(0)+'</div><div class="bsl">Avg Loss</div></div>';
  html+='<div class="bt-stat pos"><div class="bsv">₹'+maxWin.toFixed(0)+'</div><div class="bsl">Best Trade</div></div>';
  html+='<div class="bt-stat neg"><div class="bsv">₹'+Math.abs(maxLoss).toFixed(0)+'</div><div class="bsl">Worst Trade</div></div>';
  html+='</div>';
  html+='<div style="font-size:9px;color:var(--text3);letter-spacing:1.5px;text-transform:uppercase;margin-bottom:8px;border-bottom:1px solid var(--border);padding-bottom:6px">By Signal Source</div>';
  html+='<table class="jt" style="margin-bottom:12px"><thead><tr><th>Source</th><th>Trades</th><th>Win%</th><th>P&L ₹</th></tr></thead><tbody>';
  Object.keys(srcMap).forEach(function(src){var s=srcMap[src];var wr2=Math.round(s.w/s.n*100);html+='<tr><td style="color:var(--accent)">'+E(src)+'</td><td>'+(+s.n)+'</td><td style="color:'+(wr2>=50?'var(--buy)':'var(--sell)')+'">'+wr2+'%</td><td style="color:'+(s.pnl>=0?'var(--buy)':'var(--sell)')+'">'+(+s.pnl).toFixed(0)+'</td></tr>';});
  html+='</tbody></table>';
  el.innerHTML=html;
}

function clearJournal(){
  var currentMode = getCurrentTradingMode();
  var confirmMsg = 'Clear all '+currentMode+' trade records and signal log?\n\n' +
                   'This will only clear '+currentMode+' mode data.\n' +
                   'Other modes (DEMO/PAPER/LIVE) will be unaffected.\n\n' +
                   'This cannot be undone.';
  if(!confirm(confirmMsg)) return;
  
  // Clear active journal and signal log
  S.journal=[];
  S.signalLog=[];
  S.setupCandidates=[];
  
  // Also clear the mode-specific storage
  if(currentMode === 'DEMO'){
    S._demoJournal = [];
    S._demoSignalLog = [];
  } else if(currentMode === 'PAPER'){
    S._paperJournal = [];
    S._paperSignalLog = [];
  } else if(currentMode === 'LIVE'){
    S._liveJournal = [];
    S._liveSignalLog = [];
  }
  
  // Bug Fix: Also reset position stats to keep them in sync with journal
  S.trades = 0;
  S.wins = 0;
  S.losses = 0;
  S.realPnl = 0;
  
  // Track when journal was cleared
  S._journalClearedAt = new Date();
  
  renderJournal();
  renderPnl(); // Update position panel to show reset stats
  if(_curBTab === 'perf') renderPerfStats();
  addLog('sys','🗑 '+currentMode+' journal and signal log cleared | Stats reset');
  toast('info',currentMode+' journal cleared — new signals will accumulate');
}

function exportJournal(type){
  function csvCell(v){ if(v === null || v === undefined) return ''; var s = String(v); return '"' + s.replace(/"/g,'""') + '"'; }
  var rows,filename;
  var d=getISTDateKey();
  if(type==='trades'){
    rows=[['Date','EntryTime','ExitTime','Type','SetupType','Lots','GrossPnL','EstEntryCost','EstExitCost','EstRoundTripCost','EstNetPnL','EconomicResult','HoldTimeSec','MFE','MAE','ProfitLeakPct','Source','EntryPrem','ExitPrem','Result','ExitReason','ExitQuality','DayType','TradeMode','IndexEntry','IndexExit']];
    S.journal.forEach(function(t){
      rows.push([
        t.date,
        t.entryTime,
        t.exitTime,
        t.type,
        t.setupType || t.src || '--',                    // NEW: Setup Type
        t.lotsTraded || t.lots || '--',                  // NEW: Lots
        t.grossPnL ? t.grossPnL.toFixed(0) : (t.pnl ? t.pnl.toFixed(0) : '0'),
        t.estEntryCost ? t.estEntryCost.toFixed(2) : '--',
        t.estExitCost ? t.estExitCost.toFixed(2) : '--',
        t.estRoundTripCost ? t.estRoundTripCost.toFixed(2) : '--',
        t.estNetPnL ? t.estNetPnL.toFixed(0) : '--',
        t.economicResult || '--',
        t.holdTimeSeconds || '--',                       // NEW: Hold Time
        t.mfe ? t.mfe.toFixed(2) : '--',                // NEW: MFE
        t.mae ? t.mae.toFixed(2) : '--',                // NEW: MAE
        t.profitLeakPct ? t.profitLeakPct.toFixed(1) : '--', // NEW: Profit Leak %
        t.src,
        t.entryPrem.toFixed(2),
        t.exitPrem.toFixed(2),
        t.result,
        t.exitReason,
        t.exitQuality,
        t.dayType,
        t.tradeMode||'--',
        t.indexEntry.toFixed(0),
        t.indexExit.toFixed(0)
      ]);
    });
    filename='journal_trades_'+d+'.csv';
  } else if(type==='signals'){
    rows=[['Time','Signal','State','Bias','Action','Source','Family','SetupId','Validity','QualityLabel','QualityScoreV3','ExecLabel','ExecAction','ExecSize','ExecReason','Rank','PullbackGrade','PullbackHealth','MaturityPhase','ReclaimStrength','ExpansionState','TransitionState','ChopState','ExhaustionScoreV3','PremiumDecayRisk','VWAPAcceptedV3','FinalDecision','RSI','EMA9','EMA20','VWAP','Score','DayType','ExitQual','PermScore','PermThreshold','PermPassed','BlockedByHardRule','HardRuleFlags','SupportFlags','SupportCount','ShapeCount','RegimeState','RegimeSupport','VWAPSupport','TimingSupport','CandleSupport','StructureSupport','HardVWAPOk','PersistenceOk','ContOverride','PermPenalty','QualityScore','FinalScore','AdaptiveThreshold','PermFailReasons','Reason']];
    S.signalLog.forEach(function(s){rows.push([s.ts,s.sig,s.state||'',s.bias||'',s.action||'',s.src,s.family||'',s.setupId||'',s.validity||'',s.qualityLabel||'',s.qualityScoreV3,s.execLabel||'',s.execAction||'',s.execSize,s.execReason||'',s.rank,s.pullbackGrade||'',s.pullbackHealth||'',s.maturityPhase||'',s.reclaimStrength||'',s.expansionState||'',s.transitionState||'',s.chopState||'',s.exhaustionScoreV3,s.premiumDecayRisk||'',s.vwapAcceptedV3||'',s.finalDecision||'',s.r9,s.e9,s.e20,s.vwap,s.score,s.dayType,s.exitQual,s.permScore,s.permThreshold,s.permPassed,s.blockedByHardRule,s.hardRuleFlags,s.supportFlags,s.supportCount,s.shapeCount,s.regimeState,s.regimeSupport,s.vwapSupport,s.timingSupport,s.candleSupport,s.structureSupport,s.hardVwapOk,s.persistenceOk,s.contOverride,s.permPenalty,s.qualityScore,s.finalScore,s.adaptiveThreshold,s.permFailReasons,s.reason]);});
    filename='journal_signals_'+d+'.csv';
  } else {
    var wins=S.journal.filter(function(t){return t.pnl>0;}).length;
    var totalPnl=S.journal.reduce(function(a,t){return a+t.pnl;},0);
    rows=[['Metric','Value'],['Trades',S.journal.length],['Wins',wins],['Losses',S.journal.length-wins],['WinRate%',S.journal.length?(wins/S.journal.length*100).toFixed(1):0],['TotalPnL',totalPnl.toFixed(0)],['Signals',S.signalLog.length]];
    filename='journal_summary_'+d+'.csv';
  }
  var csv=rows.map(function(r){return r.map(csvCell).join(',');}).join('\n');
  var a=document.createElement('a');a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(csv);a.download=filename;a.click();
  var rowLabel = type==='trades' ? 'trades' : (type==='signals' ? 'signal rows' : 'summary rows');
  addLog('fno','⬇ Exported '+filename+' ('+(rows.length-1)+' '+rowLabel+')');
}

// ══════════════════════════════════════════════════════════════════════════════
// SETUP-LEVEL ECONOMIC ANALYSIS — Identify profitable vs losing setups
// ══════════════════════════════════════════════════════════════════════════════

function analyzeBySetup(trades){
  if(!trades || trades.length === 0) return {};
  
  var stats = {};
  
  trades.forEach(function(t){
    var setup = t.setupType || t.src || 'UNKNOWN';
    
    if(!stats[setup]){
      stats[setup] = {
        count: 0,
        gross: 0,
        net: 0,
        wins: 0,
        losses: 0,
        netWins: 0,
        netLosses: 0,
        totalHold: 0,
        totalMFE: 0,
        totalMAE: 0,
        totalCost: 0,
        totalLeakage: 0
      };
    }
    
    var s = stats[setup];
    var grossPnL = t.grossPnL || t.pnl || 0;
    var netPnL = t.estNetPnL || grossPnL;
    var holdTime = t.holdTimeSeconds || 0;
    var mfe = t.mfe || 0;
    var mae = t.mae || 0;
    var cost = t.estRoundTripCost || 0;
    
    s.count++;
    s.gross += grossPnL;
    s.net += netPnL;
    s.totalHold += holdTime;
    s.totalMFE += mfe;
    s.totalMAE += mae;
    s.totalCost += cost;
    s.totalLeakage += (grossPnL - netPnL);
    
    if(grossPnL > 0) s.wins++;
    else s.losses++;
    
    if(netPnL > 0) s.netWins++;
    else s.netLosses++;
  });
  
  // Calculate averages and ratios
  Object.keys(stats).forEach(function(k){
    var s = stats[k];
    s.avgGross = s.gross / s.count;
    s.avgNet = s.net / s.count;
    s.avgHold = s.totalHold / s.count;
    s.avgMFE = s.totalMFE / s.count;
    s.avgMAE = s.totalMAE / s.count;
    s.avgCost = s.totalCost / s.count;
    s.avgLeakage = s.totalLeakage / s.count;
    s.winRate = (s.wins / s.count) * 100;
    s.netWinRate = (s.netWins / s.count) * 100;
    
    // Profit leak ratio: how much of gross profit is lost to costs
    s.profitLeakRatio = 0;
    if(Math.abs(s.gross) > 0){
      s.profitLeakRatio = (s.totalLeakage / Math.abs(s.gross)) * 100;
    }
    
    // Flag problem setups
    s.isLeaking = (s.avgGross > 0 && s.avgNet < 0); // Fee killer
    s.isChurn = (s.count >= 5 && Math.abs(s.avgNet) < 50); // High frequency, low profit
    s.isMicroScalp = (s.avgHold < 90 && s.avgNet < 100); // Too fast, too small
    s.isHealthy = (s.avgNet > 0 && s.netWinRate > 55 && s.profitLeakRatio < 30);
  });
  
  return stats;
}

// Display setup analysis in console
function logSetupAnalysis(){
  var analysis = analyzeBySetup(S.journal);
  
  if(Object.keys(analysis).length === 0){
    addLog('sys','📊 Setup Analysis: No trades yet');
    return;
  }
  
  console.log('═══════════════════════════════════════════════════════════');
  console.log('📊 SETUP-LEVEL ECONOMIC ANALYSIS');
  console.log('═══════════════════════════════════════════════════════════');
  
  Object.keys(analysis).sort(function(a,b){
    return analysis[b].avgNet - analysis[a].avgNet; // Sort by net profit
  }).forEach(function(setup){
    var s = analysis[setup];
    
    var flag = s.isLeaking ? '🚨 FEE KILLER' :
               s.isChurn ? '⚠️ CHURN' :
               s.isMicroScalp ? '⏱️ MICRO SCALP' :
               s.isHealthy ? '✅ HEALTHY' : '⚪ NEUTRAL';
    
    console.log('\n' + setup + ' ' + flag);
    console.log('  Count: ' + s.count + ' | Gross: ₹' + s.gross.toFixed(0) + ' | Net: ₹' + s.net.toFixed(0));
    console.log('  Avg Gross: ₹' + s.avgGross.toFixed(0) + ' | Avg Net: ₹' + s.avgNet.toFixed(0));
    console.log('  Win Rate: ' + s.winRate.toFixed(1) + '% → Net Win Rate: ' + s.netWinRate.toFixed(1) + '%');
    console.log('  Avg Hold: ' + s.avgHold.toFixed(0) + 's | Avg Cost: ₹' + s.avgCost.toFixed(0));
    console.log('  Profit Leak: ' + s.profitLeakRatio.toFixed(1) + '% | MFE: ₹' + s.avgMFE.toFixed(0) + ' | MAE: ₹' + s.avgMAE.toFixed(0));
    
    if(s.isLeaking){
      console.log('  ⚠️ ACTION: KILL or raise threshold - winning gross but losing net!');
    } else if(s.isChurn){
      console.log('  ⚠️ ACTION: Reduce frequency or block - high churn, low profit');
    } else if(s.isMicroScalp){
      console.log('  ⚠️ ACTION: Increase hold time or block - too fast, costs eating edge');
    } else if(s.isHealthy){
      console.log('  ✅ ACTION: Scale up - profitable setup!');
    }
  });
  
  console.log('\n═══════════════════════════════════════════════════════════');
  
  addLog('sys','📊 Setup analysis logged to console (F12)');
}

function exportActivityLog(){
  // Export Activity Log from the logbox DOM
  var logbox = document.getElementById('logbox');
  if(!logbox || logbox.children.length === 0){
    toast('warn','Activity log is empty');
    return;
  }
  
  var rows = [['Time','Type','Message']];
  var logEntries = logbox.querySelectorAll('.ll');
  
  logEntries.forEach(function(entry){
    var timeEl = entry.querySelector('.lt');
    var msgEl = entry.querySelector('.lm');
    var type = '';
    
    // Determine type from className
    if(entry.classList.contains('fno')) type = 'FNO';
    else if(entry.classList.contains('sig')) type = 'SIGNAL';
    else if(entry.classList.contains('warn')) type = 'WARNING';
    else if(entry.classList.contains('info')) type = 'INFO';
    else if(entry.classList.contains('err')) type = 'ERROR';
    else type = 'LOG';
    
    var time = timeEl ? timeEl.textContent : '';
    var msg = msgEl ? msgEl.textContent.trim() : '';
    
    // Escape quotes in message for CSV
    msg = '"' + msg.replace(/"/g, '""') + '"';
    
    rows.push([time, type, msg]);
  });
  
  var d = getISTDateKey();
  var filename = 'activity_log_' + d + '.csv';
  var csv = rows.map(function(r){return r.join(',');}).join('\n');
  var a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  a.download = filename;
  a.click();
  addLog('fno','⬇ Exported ' + filename + ' (' + (rows.length-1) + ' entries)');
}

// ═══════════════════════════════════════════════════════════════
// TRADING TESTING LAB (True Demo only)
// ══════════════════════════════════════════════════════════════════════

ensureTestingLabState();

function isTrueDemoMode(){
  return !!(S.isDemo && (!S.token || S.token === 'DEMO'));
}

function stopTestingLabTimers(){
  var lab = ensureTestingLabState();
  if(lab.timer){ clearTimeout(lab.timer); lab.timer = null; }
  if(lab.countdownTimer){ clearInterval(lab.countdownTimer); lab.countdownTimer = null; }
}

function getActiveTestingLabBehavior(){
  var lab = ensureTestingLabState();
  if(!lab.active) return null;
  return lab.phase === 'behavior' ? (lab.currentBehavior || null) : 'COOLING';
}

function updateTestingLabCountdown(){
  var el = document.getElementById('testingLabCountdown');
  if(!el) return;
  var lab = ensureTestingLabState();
  if(!lab.active || !lab.nextSwitchAt){ el.textContent = '—'; return; }
  var remaining = Math.max(0, lab.nextSwitchAt - Date.now());
  var minutes = Math.floor(remaining / 60000);
  var seconds = Math.floor((remaining % 60000) / 1000);
  el.textContent = minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
}

function buildTestingLabAnalytics(){
  ensureTestingLabState();
  var journal = safeArr(S.journal).filter(function(t){ return t && t.labBehavior; });
  var map = {};
  journal.forEach(function(t){
    var key = t.labBehavior || 'NATURAL_DEMO';
    if(!map[key]) map[key] = { trades:0, wins:0, losses:0, net:0, gross:0, hold:0, setups:{} };
    var g = map[key];
    var net = Number.isFinite(+t.estNetPnL) ? +t.estNetPnL : (+t.pnl || 0);
    g.trades++; g.net += net; g.gross += (+t.pnl || 0); g.hold += (+t.holdTimeSeconds || 0);
    if(net > 0) g.wins++; else if(net < 0) g.losses++;
    var setup = t.setupType || t.src || 'UNKNOWN';
    if(!g.setups[setup]) g.setups[setup] = { trades:0, wins:0, net:0, scores:[], premSLs:[] };
    g.setups[setup].trades++;
    g.setups[setup].net += net;
    if(net > 0) g.setups[setup].wins++;
    if(Number.isFinite(+t.score)) g.setups[setup].scores.push(+t.score);
    if(Number.isFinite(+t.usedPremSL)) g.setups[setup].premSLs.push(+t.usedPremSL);
  });

  Object.keys(map).forEach(function(key){
    var g = map[key];
    g.winRate = g.trades ? Math.round(g.wins / g.trades * 100) : 0;
    g.avgNet = g.trades ? +(g.net / g.trades).toFixed(0) : 0;
    g.avgHold = g.trades ? +(g.hold / g.trades).toFixed(0) : 0;
    var bestSetup = null;
    Object.keys(g.setups).forEach(function(setup){
      var s = g.setups[setup];
      s.winRate = s.trades ? Math.round(s.wins / s.trades * 100) : 0;
      s.avgNet = s.trades ? +(s.net / s.trades).toFixed(0) : 0;
      s.avgScore = s.scores.length ? +(s.scores.reduce(function(a,b){return a+b;},0) / s.scores.length).toFixed(1) : 0;
      s.avgPremSL = s.premSLs.length ? +(s.premSLs.reduce(function(a,b){return a+b;},0) / s.premSLs.length).toFixed(1) : null;
      if(!bestSetup || s.avgNet > bestSetup.avgNet || (s.avgNet === bestSetup.avgNet && s.winRate > bestSetup.winRate)){
        bestSetup = Object.assign({ name: setup }, s);
      }
    });
    g.bestSetup = bestSetup;
  });

  S._testingLabStats.updatedAt = Date.now();
  S._testingLabStats.behaviors = map;
  S._testingLabStats.optimizer = buildTestingLabOptimizer(map);
  return S._testingLabStats;
}

function buildTestingLabOptimizer(map){
  var keys = Object.keys(map || {});
  if(!keys.length) return null;
  var ranked = keys.map(function(key){
    var g = map[key];
    return { key:key, trades:g.trades, winRate:g.winRate, avgNet:g.avgNet, bestSetup:g.bestSetup };
  }).sort(function(a,b){
    if(b.avgNet !== a.avgNet) return b.avgNet - a.avgNet;
    if(b.winRate !== a.winRate) return b.winRate - a.winRate;
    return b.trades - a.trades;
  });
  var best = ranked[0];
  var setup = best.bestSetup || { name:'UNKNOWN', avgScore:5, avgPremSL:null };
  return {
    bestBehavior: best.key,
    bestSetup: setup.name,
    recommendedMinScore: Math.max(3, Math.min(8, Math.round((setup.avgScore || 5) - (best.winRate >= 60 ? 0.5 : 0)))),
    recommendedPremSL: Math.max(12, Math.min(30, Math.round(setup.avgPremSL || (best.key === 'VOLATILE_EXPIRY_DAY' ? 26 : best.key === 'TREND_DAY' ? 17 : 21)))),
    recommendedLots: best.key === 'TREND_DAY' ? 2 : 1,
    note: 'Based on lab behavior net P&L, win rate, and best setup stability.'
  };
}

function renderTestingLabAnalytics(){
  var body = document.getElementById('testingLabAnalyticsBody');
  var optEl = document.getElementById('testingLabOptimizer');
  if(!body || !optEl) return;
  var stats = buildTestingLabAnalytics();
  var keys = Object.keys(stats.behaviors || {});
  if(!keys.length){
    body.innerHTML = '<div style="color:var(--text3)">No completed lab trades yet.</div>';
    optEl.textContent = 'Optimizer: waiting for completed lab trades';
    return;
  }
  keys.sort(function(a,b){
    return (stats.behaviors[b].avgNet || 0) - (stats.behaviors[a].avgNet || 0);
  });
  var html = '<table style="width:100%;border-collapse:collapse;font-size:10px"><thead><tr><th style="text-align:left;padding:4px;color:var(--text3)">Behavior</th><th style="text-align:right;padding:4px;color:var(--text3)">Trades</th><th style="text-align:right;padding:4px;color:var(--text3)">Win%</th><th style="text-align:right;padding:4px;color:var(--text3)">Avg Net</th><th style="text-align:left;padding:4px;color:var(--text3)">Best Setup</th></tr></thead><tbody>';
  keys.forEach(function(key){
    var g = stats.behaviors[key];
    html += '<tr>'+
      '<td style="padding:4px;color:var(--text2)">'+escapeHtml(key)+'</td>'+
      '<td style="padding:4px;text-align:right">'+g.trades+'</td>'+
      '<td style="padding:4px;text-align:right;color:'+(g.winRate >= 50 ? 'var(--buy)' : 'var(--sell)')+'">'+g.winRate+'%</td>'+
      '<td style="padding:4px;text-align:right;color:'+(g.avgNet >= 0 ? 'var(--buy)' : 'var(--sell)')+'">'+g.avgNet+'</td>'+
      '<td style="padding:4px;color:var(--accent)">'+escapeHtml(g.bestSetup ? g.bestSetup.name : '—')+'</td>'+
      '</tr>';
  });
  html += '</tbody></table>';
  body.innerHTML = html;
  var opt = stats.optimizer;
  optEl.textContent = opt
    ? ('Optimizer: ' + opt.bestBehavior + ' → ' + opt.bestSetup + ' | minScore ' + opt.recommendedMinScore + ' | premSL ' + opt.recommendedPremSL + '% | lots ' + opt.recommendedLots)
    : 'Optimizer: waiting for enough data';
}

function applyTestingLabOptimizer(){
  var stats = buildTestingLabAnalytics();
  var opt = stats.optimizer;
  if(!opt){
    alert('No completed lab trades yet.');
    return;
  }
  var scoreEl = document.getElementById('fno-min-entry-score');
  var premEl = document.getElementById('fno-prem-sl');
  var lotEl = document.getElementById('fno-lots');
  if(scoreEl) scoreEl.value = opt.recommendedMinScore;
  if(premEl) premEl.value = opt.recommendedPremSL;
  if(lotEl) lotEl.value = opt.recommendedLots;
  saveCfg();
  addLog('sys', '🧠 Optimizer applied: behavior '+opt.bestBehavior+' | setup '+opt.bestSetup+' | score '+opt.recommendedMinScore+' | premSL '+opt.recommendedPremSL+'% | lots '+opt.recommendedLots);
  renderTestingLabAnalytics();
}

function updateTestingLabUI(){
  var lab = ensureTestingLabState();
  var statusEl = document.getElementById('testingLabStatus');
  var phaseEl = document.getElementById('testingLabPhase');
  var currentEl = document.getElementById('testingLabCurrent');
  var nextEl = document.getElementById('testingLabNext');
  var cycleEl = document.getElementById('testingLabCycle');
  var startBtn = document.getElementById('startTestingLabBtn');
  if(!statusEl || !phaseEl || !currentEl || !nextEl || !cycleEl) return;

  if(!lab.active){
    statusEl.textContent = 'Status: Natural True Demo';
    phaseEl.textContent = 'IDLE';
    currentEl.textContent = '—';
    nextEl.textContent = '—';
    cycleEl.textContent = '0';
    var cdEl = document.getElementById('testingLabCountdown');
    if(cdEl) cdEl.textContent = '—';
    if(startBtn){ startBtn.disabled = false; startBtn.style.opacity = '1'; startBtn.style.cursor = 'pointer'; }
    renderTestingLabAnalytics();
    return;
  }

  phaseEl.textContent = lab.phase.toUpperCase();
  currentEl.textContent = lab.phase === 'behavior' ? (lab.currentBehavior || '—') : 'COOLING';
  nextEl.textContent = lab.nextBehavior || '—';
  cycleEl.textContent = String(lab.cycleCount);
  statusEl.textContent = lab.phase === 'behavior'
    ? ('Status: Running ' + lab.currentBehavior)
    : ('Status: Cooling before ' + (lab.nextBehavior || 'next behavior'));
  if(startBtn){ startBtn.disabled = true; startBtn.style.opacity = '0.5'; startBtn.style.cursor = 'not-allowed'; }
  updateTestingLabCountdown();
  renderTestingLabAnalytics();
}

function enterTestingLabBehavior(index){
  var lab = ensureTestingLabState();
  if(!lab.active) return;
  stopTestingLabTimers();
  lab.phase = 'behavior';
  lab.currentIndex = index;
  lab.currentBehavior = lab.behaviors[index];
  lab.nextBehavior = lab.behaviors[(index + 1) % lab.behaviors.length];
  lab.phaseStartedAt = Date.now();
  lab.nextSwitchAt = Date.now() + (lab.behaviorMinutes * 60 * 1000);
  if(index === 0) lab.cycleCount += 1;
  lab.lastAppliedMode = '';
  S.dayType = lab.currentBehavior;
  S.dayConf = 100;
  S.dayTypeReason = 'Trading Testing Lab behavior active';
  applyDynamicMode(lab.currentBehavior);
  updateTestingLabUI();
  lab.countdownTimer = setInterval(updateTestingLabCountdown, 1000);
  lab.timer = setTimeout(function(){ enterTestingLabCooling(); }, lab.behaviorMinutes * 60 * 1000);
  addLog('sys', '🔬 TEST LAB behavior: ' + lab.currentBehavior + ' | next: COOLING');
}

function enterTestingLabCooling(){
  var lab = ensureTestingLabState();
  if(!lab.active) return;
  stopTestingLabTimers();
  lab.phase = 'cooling';
  lab.phaseStartedAt = Date.now();
  lab.nextBehavior = lab.behaviors[(lab.currentIndex + 1) % lab.behaviors.length];
  lab.nextSwitchAt = Date.now() + (lab.coolingMinutes * 60 * 1000);
  lab.lastAppliedMode = '';
  S.dayType = 'UNKNOWN';
  S.dayConf = 0;
  S.dayTypeReason = 'Trading Testing Lab cooling phase';
  updateTestingLabUI();
  lab.countdownTimer = setInterval(updateTestingLabCountdown, 1000);
  lab.timer = setTimeout(function(){
    var nextIndex = (lab.currentIndex + 1) % lab.behaviors.length;
    enterTestingLabBehavior(nextIndex);
  }, lab.coolingMinutes * 60 * 1000);
  addLog('sys', '🧊 TEST LAB cooling: 3 min before ' + lab.nextBehavior);
}

function startTestingLab(){
  var lab = ensureTestingLabState();
  if(!isTrueDemoMode()){
    alert('Trading Testing Lab is available only in True Demo mode');
    return;
  }
  var checkboxes = document.querySelectorAll('input[name="testingLabBehavior"]:checked');
  if(!checkboxes || !checkboxes.length){
    alert('Please select at least one market behavior');
    return;
  }
  try{
    stopTestingLabTimers();
    lab.active = true;
    lab.behaviors = Array.prototype.map.call(checkboxes, function(cb){ return cb.value; });
    lab.currentIndex = -1;
    lab.currentBehavior = null;
    lab.nextBehavior = null;
    lab.phase = 'idle';
    lab.phaseStartedAt = 0;
    lab.nextSwitchAt = 0;
    lab.cycleCount = 0;
    lab.lastAppliedMode = '';
    addLog('sys', '🧪 TRADING TESTING LAB started: ' + lab.behaviors.join(', '));
    enterTestingLabBehavior(0);
  }catch(e){
    lab.active = false;
    lab.lastError = e && e.message ? e.message : String(e);
    addLog('err', '⛔ Testing Lab failed to start: ' + lab.lastError);
    alert('Testing Lab could not start: ' + lab.lastError);
  }
}

function resetTestingLab(){
  var lab = ensureTestingLabState();
  stopTestingLabTimers();
  lab.active = false;
  lab.behaviors = [];
  lab.currentIndex = -1;
  lab.currentBehavior = null;
  lab.nextBehavior = null;
  lab.phase = 'idle';
  lab.phaseStartedAt = 0;
  lab.nextSwitchAt = 0;
  lab.cycleCount = 0;
  lab.lastAppliedMode = '';
  S.dayType = 'UNKNOWN';
  S.dayConf = 0;
  S.dayTypeReason = '';
  var checkboxes = document.querySelectorAll('input[name="testingLabBehavior"]');
  Array.prototype.forEach.call(checkboxes || [], function(cb){ cb.checked = false; });
  updateTestingLabUI();
  addLog('sys', '🧪 TRADING TESTING LAB reset — Natural True Demo restored');
}
// ══════════════════════════════════════════════════════════════════════
// P&L PERSISTENCE (mode-specific, 24hr auto-reset for DEMO)
// ══════════════════════════════════════════════════════════════════════

function savePnLState(){
  if(!S.isDemo && !localStorage) return;
  
  var mode = getCurrentTradingMode();
  var key = 'pnl_' + mode;
  
  var state = {
    realPnl: S.realPnl || 0,
    trades: S.trades || 0,
    wins: S.wins || 0,
    losses: S.losses || 0,
    timestamp: Date.now(),
    mode: mode
  };
  
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch(e){
    console.warn('Could not save P&L state:', e);
  }
}

function loadPnLState(){
  if(!localStorage) return;
  
  var mode = getCurrentTradingMode();
  var key = 'pnl_' + mode;
  
  try {
    var stored = localStorage.getItem(key);
    if(!stored) return;
    
    var state = JSON.parse(stored);
    
    // Check if state is for current mode
    if(state.mode !== mode) return;
    
    // For DEMO mode: check 24hr expiry
    if(mode === 'DEMO'){
      var age = Date.now() - state.timestamp;
      var hours24 = 24 * 60 * 60 * 1000;
      if(age > hours24){
        // Expired - clear it
        localStorage.removeItem(key);
        addLog('sys', '📊 DEMO P&L auto-reset (24hr window expired)');
        return;
      }
    }
    
    // Restore P&L state
    S.realPnl = state.realPnl || 0;
    S.trades = state.trades || 0;
    S.wins = state.wins || 0;
    S.losses = state.losses || 0;
    
    addLog('sys', '📊 ' + mode + ' P&L restored: ₹' + S.realPnl.toFixed(2) + 
           ' (' + S.trades + ' trades, ' + S.wins + 'W/' + S.losses + 'L)');
    
  } catch(e){
    console.warn('Could not load P&L state:', e);
  }
}

function resetPnLForModeChange(){
  // Called when switching modes - clears P&L for ALL modes
  var modes = ['DEMO', 'PAPER', 'LIVE'];
  modes.forEach(function(m){
    try {
      localStorage.removeItem('pnl_' + m);
    } catch(e){}
  });
  
  S.realPnl = 0;
  S.trades = 0;
  S.wins = 0;
  S.losses = 0;
  
  addLog('sys', '📊 P&L reset on mode change');
}

// Auto-save P&L every time it changes
var originalRealPnl = S.realPnl;
var lastMode = null;

setInterval(function(){
  // Check for mode changes
  var currentMode = getCurrentTradingMode();
  
  if(lastMode && lastMode !== currentMode){
    // Mode changed - reset P&L
    addLog('sys', '📊 Mode changed: ' + lastMode + ' → ' + currentMode);
    resetPnLForModeChange();
    lastMode = currentMode;
    return;
  }
  
  if(!lastMode){
    lastMode = currentMode;
  }
  
  // Save P&L if changed
  if(S.realPnl !== originalRealPnl){
    savePnLState();
    originalRealPnl = S.realPnl;
  }
}, 5000); // Check every 5 seconds

// ══════════════════════════════════════════════════════════════════════
// END P&L PERSISTENCE
// ══════════════════════════════════════════════════════════════════════


initEquityTab();


// adx() — primary definition at line ~920, duplicate removed here

function renderFnoInds(){
  // Include forming candle — matches TradingView live RSI display
  var allCandles = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  // Seconds until next 5-min IST candle close (clock-aligned)
  var istNow   = getIST();
  var secInSlot= (istNow.getUTCMinutes()%5)*60 + istNow.getUTCSeconds();
  var secsLeft = 300 - secInSlot;
  var liveCandles= allCandles.filter(function(c){return !c.historical;});
  var liveCount  = liveCandles.length;
  var seedCount  = allCandles.length - liveCount;

  var cPrices = allCandles.map(function(c){return c.c;});
  var cVols   = allCandles.map(function(c){return c.v;});

  // ══════════════════════════════════════════════════════════════════
  // RSI DISPLAY FIX: Use RSI snapshot for consistency
  // ══════════════════════════════════════════════════════════════════
  // The snapshot is created in computeFnoSig() and ensures all three displays
  // (Indicators panel, CALL readiness, PUT readiness) show the exact same RSI.
  // Fallback to direct calculation if snapshot not ready yet.
  var rsiSnap = S._rsiSnapshot || {};
  var r9 = (rsiSnap.r9Live !== null && rsiSnap.r9Live !== undefined) 
    ? rsiSnap.r9Live 
    : (cPrices.length >= 10 ? rsi(cPrices, 9) : null);

  // ── EMA9 and EMA20 ────────────────────────────────────────────
  var e9  = cPrices.length >= 9  ? ema(cPrices, 9)  : null;
  var e20 = cPrices.length >= 20 ? ema(cPrices, 20) : null;
  var e9p  = cPrices.length >= 10 ? ema(cPrices.slice(0,-1), 9)  : null;
  var e20p = cPrices.length >= 21 ? ema(cPrices.slice(0,-1), 20) : null;

  // Display EMA values
  t('fno-ema9-val',  e9  ? '₹'+e9  : '--');
  t('fno-ema20-val', e20 ? '₹'+e20 : '--');

  // EMA9 badge: above/below EMA20
  var ema9Badge  = document.getElementById('fno-ema9-badge');
  var ema20Badge = document.getElementById('fno-ema20-badge');
  var emaCross   = document.getElementById('fno-ema-cross');
  var emaCrossBadge = document.getElementById('fno-ema-cross-badge');

  if(e9 && e20){
    var bullish = e9 > e20;
    ema9Badge.textContent  = bullish ? 'ABOVE EMA20' : 'BELOW EMA20';
    ema9Badge.className    = 'ib '+(bullish?'ibuy':'isell');
    ema20Badge.textContent = bullish ? 'SUPPORT' : 'RESISTANCE';
    ema20Badge.className   = 'ib '+(bullish?'ibuy':'isell');

    // EMA crossover detection and display
    var justCrossedUp   = e9p && e20p && e9p <= e20p && e9 > e20;
    var justCrossedDown = e9p && e20p && e9p >= e20p && e9 < e20;
    if(justCrossedUp){
      emaCross.textContent      = 'EMA9 ▲ crossed ABOVE EMA20';
      emaCrossBadge.textContent = 'BULL CROSS';
      emaCrossBadge.className   = 'ib ibuy';
    } else if(justCrossedDown){
      emaCross.textContent      = 'EMA9 ▼ crossed BELOW EMA20';
      emaCrossBadge.textContent = 'BEAR CROSS';
      emaCrossBadge.className   = 'ib isell';
    } else {
      emaCross.textContent      = bullish ? 'EMA9 > EMA20 (gap: '+(e9-e20).toFixed(1)+')' :
                                            'EMA9 < EMA20 (gap: '+(e20-e9).toFixed(1)+')';
      emaCrossBadge.textContent = bullish ? 'BULLISH TREND' : 'BEARISH TREND';
      emaCrossBadge.className   = 'ib '+(bullish?'ibuy':'isell');
    }
  } else {
    ema9Badge.textContent='--'; ema9Badge.className='ib ihold';
    ema20Badge.textContent='--'; ema20Badge.className='ib ihold';
    emaCross.textContent = 'Need '+Math.max(0,20-cPrices.length)+' more candles';
    emaCrossBadge.textContent='BUILDING'; emaCrossBadge.className='ib ihold';
  }
  // ── VWAP display — today's candles only (excludes historical seed) ──
  var vwapDisp = vwapIntraday(allCandles);
  var vwapValEl = document.getElementById('fno-vwap-val');
  var vwapBdgEl = document.getElementById('fno-vwap-badge');
  if(vwapDisp && S.ltp){
    vwapValEl.textContent = '₹'+vwapDisp;
    var aboveVwapDisp = S.ltp > vwapDisp;
    vwapBdgEl.textContent = aboveVwapDisp ? '▲ ABOVE (CALL side)' : '▼ BELOW (PUT side)';
    vwapBdgEl.className   = 'ib '+(aboveVwapDisp?'ibuy':'isell');
  } else {
    vwapValEl.textContent='-- (waiting for today candle)';
    vwapBdgEl.textContent='BUILDING'; vwapBdgEl.className='ib ihold';
  }

  // ── Bollinger Bands display ────────────────────────────────────
  var bbDisp = bollingerBands(cPrices, 20, 2);
  var vAvgDisp = volAvg(allCandles.map(function(c){return c.v;}), 20);
  var curVolDisp = S.candleCur ? S.candleCur.v : 0;
  var volRatioDisp = vAvgDisp ? (curVolDisp/vAvgDisp) : 0;

  if(bbDisp){
    t('fno-bb-upper', '₹'+bbDisp.upper);
    t('fno-bb-mid',   '₹'+bbDisp.mid);
    t('fno-bb-lower', '₹'+bbDisp.lower);
    var bbUpperSt = document.getElementById('fno-bb-upper-st');
    var bbMidSt   = document.getElementById('fno-bb-mid-st');
    var bbLowerSt = document.getElementById('fno-bb-lower-st');
    var bbSigEl   = document.getElementById('fno-bb-sig');
    var bbSigBdg  = document.getElementById('fno-bb-sig-badge');
    // Price position relative to bands
    if(S.ltp > bbDisp.upper){
      bbUpperSt.textContent='ABOVE ▲'; bbUpperSt.className='ib ibuy';
      bbMidSt.textContent='SUPPORT';   bbMidSt.className='ib ibuy';
      bbLowerSt.textContent='FAR';     bbLowerSt.className='ib ihold';
      bbSigEl.textContent='LONG BREAKOUT'; bbSigBdg.textContent='BULL'; bbSigBdg.className='ib ibuy';
    } else if(S.ltp < bbDisp.lower){
      bbUpperSt.textContent='FAR';       bbUpperSt.className='ib ihold';
      bbMidSt.textContent='RESISTANCE';  bbMidSt.className='ib isell';
      bbLowerSt.textContent='BELOW ▼';   bbLowerSt.className='ib isell';
      bbSigEl.textContent='SHORT BREAKOUT'; bbSigBdg.textContent='BEAR'; bbSigBdg.className='ib isell';
    } else {
      bbUpperSt.textContent='RESISTANCE'; bbUpperSt.className='ib ihold';
      bbMidSt.textContent='INSIDE BAND'; bbMidSt.className='ib ihold';
      bbLowerSt.textContent='SUPPORT';    bbLowerSt.className='ib ihold';
      bbSigEl.textContent='INSIDE BANDS'; bbSigBdg.textContent='NEUTRAL'; bbSigBdg.className='ib ihold';
    }
  } else {
    t('fno-bb-upper','--'); t('fno-bb-mid','--'); t('fno-bb-lower','--');
    t('fno-bb-sig', 'Need '+Math.max(0,20-cPrices.length)+' more candles');
  }
  // Volume ratio display
  var volBadgeEl = document.getElementById('fno-vol-badge');
  if(vAvgDisp && volRatioDisp > 0){
    t('fno-vol-ratio', volRatioDisp.toFixed(2)+'× avg');
    volBadgeEl.textContent = volRatioDisp>=1.5 ? '🔥 SPIKE!' : volRatioDisp>=1.0 ? 'NORMAL' : 'LOW';
    volBadgeEl.className   = 'ib '+(volRatioDisp>=1.5?'ibuy':volRatioDisp>=1.0?'ihold':'isell');
  } else {
    t('fno-vol-ratio','--'); if(volBadgeEl){volBadgeEl.textContent='--';volBadgeEl.className='ib ihold';}
  }

  // Show candle progress — only write RSI value once we have enough candles
  // for a stable reading. Keep this in sync with computeFnoSig()/engTick().
  if(allCandles.length < FNO_MIN_TRADE_CANDLES){
    var need2 = FNO_MIN_TRADE_CANDLES - allCandles.length;
    t('fno-rsi-num', '--');
    t('fno-rsi-val', '--');
    t('fno-rsi-zone','Building candles... '+allCandles.length+'/'+FNO_MIN_TRADE_CANDLES+' ('+Math.ceil(need2*5)+'min)');
    var fill2=document.getElementById('rsi-fill');
    if(fill2){fill2.style.width='0%';fill2.style.background='var(--text3)';}
    var rbi2=document.getElementById('fno-rsi-badge');
    if(rbi2){rbi2.textContent='BUILDING';rbi2.className='ib ihold';}
    return;
  }

  var rsiLabel = r9 !== null ? r9 : '--';
  t('fno-rsi-num', rsiLabel);
  t('fno-rsi-val', rsiLabel);

  // Time remaining until next 5-min IST candle close
  var nowIST2   = new Date(Date.now() + 5.5*60*60000);
  secInSlot = (nowIST2.getUTCMinutes()%5)*60 + nowIST2.getUTCSeconds();
  var minLeft   = Math.floor(secsLeft/60), secRem = secsLeft%60;
  var candleInfo = liveCount+' live + '+seedCount+' hist | next close in '+
                  minLeft+'m'+String(secRem).padStart(2,'0')+'s';
  t('fno-rsi-zone', r9===null ? 'Computing...' : candleInfo);

  if(r9===null) return;

  var inNeutral = (r9>=45 && r9<=55);

  var fill=document.getElementById('rsi-fill');
  fill.style.width=r9+'%';
  if(inNeutral) fill.style.background='var(--text3)';
  else fill.style.background = r9>65?'var(--buy)':r9>55?'rgba(0,230,118,.6)':
                                r9>45?'var(--accent)':r9>40?'var(--warn)':'var(--fno)';

  // Zone label
  var zone, zbadge;
  if(r9>65)       { zone='OVERBOUGHT (EXIT CALL)';    zbadge='BUY';  }
  else if(r9>55)  { zone='BULLISH (CALL ZONE)';       zbadge='BUY';  }
  else if(inNeutral){ zone='⚪ NEUTRAL ZONE — NO NEW TRADES'; zbadge='HOLD'; }
  else if(r9>40)  { zone='CAUTION (APPROACHING PUT)'; zbadge='HOLD'; }
  else            { zone='BEARISH (PUT BUY)';          zbadge='SELL'; }
  t('fno-rsi-zone', zone);

  var rbi=document.getElementById('fno-rsi-badge');
  if(inNeutral){ rbi.textContent='NEUTRAL'; rbi.className='ib ihold'; }
  else { rbi.textContent=r9>55?'BULLISH':r9<=40?'BEARISH':'CAUTION'; rbi.className='ib '+(r9>55?'ibuy':r9<=40?'ifno':'ihold'); }

  // ── Auto Index SL display ─────────────────────────────────────
  var idxSlVal = document.getElementById('fno-index-sl-val');
  var idxSlBdg = document.getElementById('fno-index-sl-badge');
  if(idxSlVal && idxSlBdg){
    if(S.fnoPos && S.fnoIndexSL > 0){
      var distPts = S.fnoPos.type==='CALL'
        ? S.ltp - S.fnoIndexSL        // positive = safe distance
        : S.fnoIndexSL - S.ltp;       // positive = safe distance
      var pct = S.fnoPos.entryIndex>0 ? Math.abs(distPts/S.fnoPos.entryIndex*100) : 0;
      idxSlVal.textContent = '₹'+S.fnoIndexSL.toFixed(0)+
                             ' ('+(distPts>=0?'+':'')+distPts.toFixed(0)+'pts / '+
                             (distPts>=0?'+':'')+pct.toFixed(2)+'%)';
      idxSlBdg.textContent = distPts < 0
        ? '🚨 BREACHED'
        : distPts < 20 ? '⚠ CLOSE' : '✓ SAFE (ATR×1.5)';
      idxSlBdg.className = 'ib '+(distPts<0?'isell':distPts<20?'ifno':'ibuy');
    } else {
      idxSlVal.textContent = '--';
      idxSlBdg.textContent = 'INACTIVE';
      idxSlBdg.className   = 'ib ihold';
    }
  }
  var callSt=document.getElementById('fno-call-status');
  var putSt =document.getElementById('fno-put-status');

  if(S.fnoPos && S.fnoPos.type==='CALL'){
    callSt.textContent='IN POSITION'; callSt.className='ib ibuy';
  } else if(inNeutral){
    callSt.textContent='BLOCKED 45–55'; callSt.className='ib ihold';
  } else if(r9>55){
    callSt.textContent='ARMED'; callSt.className='ib ibuy';
  } else {
    callSt.textContent='WATCHING'; callSt.className='ib ihold';
  }

  if(S.fnoPos && S.fnoPos.type==='PUT'){
    putSt.textContent='IN POSITION'; putSt.className='ib ifno';
  } else if(inNeutral){
    putSt.textContent='BLOCKED 45–55'; putSt.className='ib ihold';
  } else if(r9<=40){
    putSt.textContent='ARMED'; putSt.className='ib ifno';
  } else {
    putSt.textContent='WATCHING'; putSt.className='ib ihold';
  }

  // Exit status — entry-source-aware display
  var cex=document.getElementById('fno-call-exit-st');
  var pex=document.getElementById('fno-put-exit-st');
  var vw = vwapDisp || null; // alias for exit status checks below
  if(S.fnoPos && S.fnoPos.type==='CALL'){
    var src = getOpenTradeSetupType(S.fnoPos) || getLiveSignalSource() || '?';
    var exitNow = false, exitDetail = '';
    if((src === 'RSI_P1' || src === 'RSI_P1_EARLY' || src === 'RSI_PULLBACK_CALL' || src === 'RSI_PULLBACK_CALL_EARLY' || src === 'RSI_REVERSAL_CALL')){
      var emaBearNow = e9 && e20 && e9 < e20;
      var vwapLostNow = vw && S.ltp < vw;
      exitNow = (r9 >= 65 && emaBearNow) || vwapLostNow;
      exitDetail = exitNow
        ? (vwapLostNow ? 'VWAP LOST' : 'RSI≥65+EMA')
        : '[P1] peak:'+S.rsiPeak.toFixed(1)+' EMA:'+(emaBearNow?'BEAR':'BULL');
    } else if(src === 'RSI_P2'){
      var emaBearNow2 = e9 && e20 && e9 < e20;
      var vwapLostNow2 = vw && S.ltp < vw;
      exitNow = r9 >= 65 || emaBearNow2 || vwapLostNow2;
      exitDetail = exitNow
        ? (r9>=65?'RSI≥65':emaBearNow2?'EMA LOST':'VWAP LOST')
        : '[P2] RSI:'+r9.toFixed(1);
    } else if(src === 'BB_SQ' || src === 'BB_NRM'){
      // RSI is never an exit trigger for BB — show it as a warning level only
      var bbMidNow  = bb && S.ltp < bb.mid;
      var bbReNow   = bb && S.fnoEntryBBUpper > 0 && S.ltp < S.fnoEntryBBUpper;
      exitNow = bbMidNow || bbReNow;
      var rsiWarnBB = r9 >= 72 ? ' ⚠RSI:'+r9.toFixed(0) : '';
      exitDetail = exitNow
        ? (bbMidNow ? 'BELOW BB MID' : 'BACK IN BANDS')
        : '[BB] mid:₹'+(bb?bb.mid.toFixed(0):'--')+rsiWarnBB;
    } else {
      var dropFromPk = S.rsiPeak - r9;
      exitNow = r9>=65 || (S.rsiPeak>=65 && dropFromPk>=5);
      exitDetail = exitNow ? 'EXIT' : 'peak:'+S.rsiPeak.toFixed(1);
    }
    cex.textContent = exitNow ? '⚡ EXIT NOW — '+exitDetail : 'HOLDING — '+exitDetail;
    cex.className   = 'ib '+(exitNow ? 'isell' : 'ibuy');
  } else { cex.textContent='--'; cex.className='ib ihold'; }

  if(S.fnoPos && S.fnoPos.type==='PUT'){
    var srcP = getOpenTradeSetupType(S.fnoPos) || getLiveSignalSource() || '?';
    var exitNowP = false, exitDetailP = '';
    if((srcP === 'RSI_P1' || srcP === 'RSI_P1_EARLY' || srcP === 'RSI_BOUNCE_PUT' || srcP === 'RSI_BOUNCE_PUT_EARLY' || srcP === 'RSI_REVERSAL_PUT')){
      var emaBullNowP = e9 && e20 && e9 > e20;
      var vwapAbvNowP = vw && S.ltp > vw;
      exitNowP = (r9 <= 35 && emaBullNowP) || vwapAbvNowP;
      exitDetailP = exitNowP
        ? (vwapAbvNowP ? 'VWAP RECLAIMED' : 'RSI≤35+EMA')
        : '[P1] RSI:'+r9.toFixed(1)+' EMA:'+(emaBullNowP?'BULL':'BEAR');
    } else if(srcP === 'RSI_P2'){
      var emaBullNowP2 = e9 && e20 && e9 > e20;
      var vwapAbvNowP2 = vw && S.ltp > vw;
      exitNowP = r9 <= 35 || emaBullNowP2 || vwapAbvNowP2;
      exitDetailP = exitNowP
        ? (r9<=35?'RSI≤35':emaBullNowP2?'EMA BULL':'VWAP UP')
        : '[P2] RSI:'+r9.toFixed(1);
    } else if(srcP === 'BB_SQ' || srcP === 'BB_NRM'){
      // RSI is never an exit trigger for BB PUT — show as warning level only
      var bbMidNowP = bb && S.ltp > bb.mid;
      var bbReNowP  = bb && S.fnoEntryBBLower > 0 && S.ltp > S.fnoEntryBBLower;
      exitNowP = bbMidNowP || bbReNowP;
      var rsiWarnBBP = r9 <= 28 ? ' ⚠RSI:'+r9.toFixed(0) : '';
      exitDetailP = exitNowP
        ? (bbMidNowP ? 'ABOVE BB MID' : 'BACK IN BANDS')
        : '[BB] mid:₹'+(bb?bb.mid.toFixed(0):'--')+rsiWarnBBP;
    } else {
      exitNowP = r9 > 55;
      exitDetailP = exitNowP ? 'RSI>55' : 'RSI:'+r9.toFixed(1);
    }
    pex.textContent = exitNowP ? '⚡ EXIT NOW — '+exitDetailP : 'HOLDING — '+exitDetailP;
    pex.className   = 'ib '+(exitNowP ? 'isell' : 'ifno');
  } else { pex.textContent='--'; pex.className='ib ihold'; }
}
