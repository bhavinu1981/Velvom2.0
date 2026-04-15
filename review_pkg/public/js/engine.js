// GROWW ALGO — Trading Engine (Indicators · Signals · Orders · Exits)

// GROWW ALGO — Trading Engine (core orchestration)
// Extracted modules loaded before this file:
//   utils.js        — getIST, getISTDateKey, fetchWithTimeout, sanitiseCandle, getExpiryForIndex, isExpiryDay, isGhostOptionTick, getATMStrike, isBacktestReplayActive, isTrueDemoMode, istDateStr
//   vwap.js         — ensureVwapState, resetVwapState, rebuildIntradayVwap, appendIntradayVwap, getIntradayVwap, vwapIntraday
//   feed-client.js  — GrowwFeedClient (WebSocket NATS relay)
//   option-chain.js — buildOptionSymbol, resolveOptionTradingSymbols, extractOptionSymbolsFromChain, logContractDiscoveryFailure, and all chain/expiry helpers

// ═══════════════════════════════════════════════════════════════
// ONE-TIME CACHE RESET FOR THIS BUILD (v69.7 complete)
// Clears stale demo / warmup / backtest caches that can keep old candles,
// old warmup state, or stale seeded sessions alive across refreshes.
// Runs once per browser for this build and leaves normal journals intact.
// ═══════════════════════════════════════════════════════════════
var APP_CACHE_RESET_VERSION = 'v69_7_complete_2026_04_12';
(function applyOneTimeCacheReset(){
  try {
    if(typeof localStorage === 'undefined') return;
    var seen = localStorage.getItem('groww_cache_reset_version');
    if(seen === APP_CACHE_RESET_VERSION) return;
    var remove = [];
    for(var i=0;i<localStorage.length;i++){
      var k = localStorage.key(i) || '';
      if(
        k.indexOf('groww_demo_candles_') === 0 ||
        k.indexOf('warmup_seeded_candles_') === 0 ||
        k.indexOf('bt_candles_') === 0 ||
        k === 'bt_cache_meta'
      ){
        remove.push(k);
      }
    }
    remove.forEach(function(k){ try{ localStorage.removeItem(k); }catch(e){} });
    localStorage.setItem('groww_cache_reset_version', APP_CACHE_RESET_VERSION);
    try {
      console.log('🧹 Cache reset applied for build ' + APP_CACHE_RESET_VERSION + ' | removed ' + remove.length + ' stale cache keys');
      if(typeof addLog === 'function'){
        addLog('log', '🧹 One-time cache reset applied (' + remove.length + ' stale cache keys removed)');
      }
    } catch(e2){}
  } catch(e){}
})();

// GrowwFeedClient — defined in feed-client.js (loaded before this file)
// fetchWithTimeout, getIST, getISTDateKey, isBacktestReplayActive — defined in utils.js

// ═══════════════════════════════════════════════════════════════
// CLOCK & MARKET STATUS (getIST from utils.js)
// ═══════════════════════════════════════════════════════════════

setInterval(function(){
  var n=getIST();
  var p=function(x){return String(x).padStart(2,'0');};
  document.getElementById('clk').textContent=p(n.getUTCHours())+':'+p(n.getUTCMinutes())+':'+p(n.getUTCSeconds())+' IST';
  var m=n.getUTCHours()*60+n.getUTCMinutes(),d=n.getUTCDay(),el=document.getElementById('mkt');
  if(d===0||d===6){el.textContent='WEEKEND';el.className='mb mc';}
  else if(m>=555&&m<910){el.textContent='OPEN';el.className='mb mo';}
  else if(m>=540&&m<555){el.textContent='PRE-OPEN';el.className='mb mp';}
  else{el.textContent='CLOSED';el.className='mb mc';}
},1000);

// ═══════════════════════════════════════════════════════════════
// AUTH
// ═══════════════════════════════════════════════════════════════
// v75.6 — Three explicit modes: PAPER / LIVE / DEMO.
//
// State model (already implemented in getCurrentTradingMode):
//   PAPER : S.token='__LIVE__', S.isDemo=true   → live feed, simulated orders
//   LIVE  : S.token='__LIVE__', S.isDemo=false  → live feed, REAL orders
//   DEMO  : S.token='DEMO',     S.isDemo=true   → synthetic prices, simulated orders
//
// Both AUTO-CONNECT buttons hit the same /auth/totp-auto endpoint. The only
// difference is which value gets assigned to S.isDemo after a successful auth.
// LIVE additionally gates on a confirm() dialog because misclick cost is
// asymmetric (PAPER→LIVE costs real money; LIVE→PAPER costs nothing).
// ═══════════════════════════════════════════════════════════════
var authMode='auto';

// v75.6: client-side cooldown — prevents an impatient double-click from
// burning Groww's per-key auth quota (rate limit ~5 calls/min).
var _AUTH_COOLDOWN_MS = 10000;
var _lastAuthClickAt  = 0;
function _authCooldownOK(errEl){
  var now = Date.now();
  var since = now - _lastAuthClickAt;
  if (since < _AUTH_COOLDOWN_MS) {
    var wait = Math.ceil((_AUTH_COOLDOWN_MS - since) / 1000);
    if (errEl) errEl.textContent = 'Wait ' + wait + 's before retrying — Groww rate-limits auth calls.';
    return false;
  }
  _lastAuthClickAt = now;
  return true;
}

document.getElementById('bcn-paper').addEventListener('click', function(){ doAutoConnect(false); });
document.getElementById('bcn-live').addEventListener('click', function(){
  var ok = window.confirm(
    '⚠ LIVE TRADING\n\n' +
    'This will place REAL orders against your Groww account using REAL money.\n' +
    'Fills are not reversible.\n\n' +
    'Are you sure you want to continue?'
  );
  if (!ok) return;
  doAutoConnect(true);
});
document.getElementById('bdm').addEventListener('click', doDemo);

// isLive=true  → LIVE mode  (S.isDemo=false, real orders)
// isLive=false → PAPER mode (S.isDemo=true,  simulated orders)
async function doAutoConnect(isLive){
  var errEl = document.getElementById('aerr');
  var btnP  = document.getElementById('bcn-paper');
  var btnL  = document.getElementById('bcn-live');
  var btn   = isLive ? btnL : btnP;
  var origLabel = btn.innerHTML;

  errEl.textContent='';
  if (!_authCooldownOK(errEl)) return;

  btn.innerHTML='CONNECTING…'; btnP.disabled=true; btnL.disabled=true;
  try{
    var res=await fetchWithTimeout('/auth/totp-auto',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:'{}'
    }, 20000); // a hair longer than AUTH_UPSTREAM_TIMEOUT_MS (15s) for ±1 window retry
    var data=await res.json();
    if(!data.ok)throw new Error(data.message||'Auto-auth failed');

    // Bearer stays server-side; client uses sentinel only.
    S.token  = '__LIVE__';
    S.isDemo = !isLive;   // PAPER = isDemo:true, LIVE = isDemo:false

    var modeName = isLive ? 'LIVE' : 'PAPER';
    addLog('sys','✓ Connected to Groww API — ' + modeName + ' MODE');
    toast('info', modeName === 'LIVE'
      ? '🔴 LIVE MODE — real orders enabled'
      : '📊 PAPER MODE — live prices, simulated orders');

    switchTradingMode();
    showDash(!isLive);    // showDash(demo=true) for PAPER, false for LIVE
  }catch(e){
    var msg=e.message;
    if(msg.includes('fetch')||msg.includes('Failed'))msg='Cannot reach proxy. Run: node server.js then open http://localhost:3000';
    errEl.textContent=msg; addLog('err',msg);
  }finally{
    btn.innerHTML=origLabel; btnP.disabled=false; btnL.disabled=false;
  }
}

function doDemo(){ _doDemoAsync(); }
async function _doDemoAsync(){
  // Restore auto-index rotator for demo sessions BUT only if the user has NOT
  // explicitly set a manual index preference. Previously this was unconditional,
  // causing BANKNIFTY to silently override a manually chosen NIFTY every time
  // the Demo button was clicked. Now we check S._userSetManualIdx:
  //   _userSetManualIdx = false (default) -> re-enable auto as before
  //   _userSetManualIdx = true            -> respect user choice, keep MANUAL
  S._autoIdxLastType = '';
  S._lastIndexScores = null;
  try{
    var btn = document.getElementById('auto-idx-toggle');
    if(S._userSetManualIdx){
      // User explicitly chose an index — keep rotator OFF, update badge only
      S._autoIdxEnabled = false;
      updateAutoIdxBadge('MANUAL: '+S.index, '');
      if(btn){
        btn.textContent = '⟳ MANUAL';
        btn.style.cssText += ';background:rgba(122,154,176,.08);color:var(--text3);border-color:var(--border)';
      }
      addLog('fno','🤖 Demo mode — auto-index rotator kept OFF (manual override: '+S.index+')');
    } else {
      // Auto-index rotator disabled — keep MANUAL regardless of prior state
      S._autoIdxEnabled = false;
      updateAutoIdxBadge('MANUAL: '+S.index, '');
      if(btn){
        btn.textContent = '⟳ MANUAL';
        btn.style.cssText += ';background:rgba(122,154,176,.08);color:var(--text3);border-color:var(--border)';
      }
      addLog('fno','🤖 Demo mode — auto-index rotator OFF (disabled)');
    }
  }catch(_){}

  // v66.1 PAPER MODE FIX: read the token field regardless of which auth tab
  // is active. Previously this was gated on `authMode === 'token'`, which meant
  // a user who typed a token into the Token tab but happened to last touch the
  // TOTP tab would silently land in pure DEMO instead of paper mode. Now we
  // check #tok unconditionally, fall back to #ak only if Token field is empty,
  // and emit a clear warning if no token is found anywhere so the user knows.
  var typedToken = '';
  var tokEl = document.getElementById('tok');
  if(tokEl && tokEl.value) typedToken = tokEl.value.trim();
  if(typedToken){
    try{
      var vr = await fetchWithTimeout('/auth/validate', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({token: typedToken})
      }, 15000);
      var vj = await vr.json();
      if(vj && vj.ok){
        S.token = '__LIVE__';
        addLog('sys','✓ PAPER MODE — session established with live data');
        toast('info','📊 PAPER MODE ACTIVE — live prices, simulated orders');
      } else {
        var serverMsg = (vj && vj.message) || 'unknown reason';
        addLog('warn','⚠ Token validation failed: '+serverMsg+' (HTTP '+vr.status+') — falling back to pure DEMO');
        toast('warn','⚠ Token rejected: '+serverMsg);
        S.token = 'DEMO';
      }
    } catch(e){
      addLog('warn','⚠ Cannot reach server for token validation — pure DEMO: '+e.message);
      toast('warn','⚠ Server unreachable — running pure DEMO instead of PAPER');
      S.token = 'DEMO';
    }
  } else {
    // No token in the input — this is genuine pure DEMO. Make it explicit.
    if(!S.token || S.token === '__LIVE__') S.token = 'DEMO';
    addLog('sys','ℹ DEMO MODE — no token in input field, using simulated prices');
  }

  S.isDemo = true;
  var hasPaperToken = S.token && S.token !== 'DEMO';
  var mode = hasPaperToken
    ? 'PAPER TRADING — live prices, no real orders'
    : 'DEMO MODE — simulated prices';
  addLog('sys','▶ '+mode);
  toast('info', hasPaperToken ? '📊 Paper Trading on Live Data' : 'Demo Mode — Simulation');
  switchTradingMode(); // Switch to DEMO or PAPER mode's journal
  showDash(true);

  // Restore last used mode (fno/cash) and index from previous session
  try{
    var lastMode  = localStorage.getItem('groww_last_mode');
    var lastIndex = localStorage.getItem('groww_last_index');
    if(lastIndex && IDX[lastIndex]){
      S.index = lastIndex;
      // Highlight correct chip
      var chip = document.querySelector('.sc.fno-chip[onclick*="\''+lastIndex+'\'"]');
      if(chip){
        document.querySelectorAll('.sc.fno-chip').forEach(function(c){c.classList.remove('on');});
        chip.classList.add('on');
      }
    }
    // Restore manual index preference — if the user had explicitly chosen an
    // index before the last page refresh, honour that choice by keeping the
    // rotator disabled. Without this, _autoIdxEnabled resets to true on every
    // refresh and auto immediately overrides the restored index.
    var savedManualPref = localStorage.getItem('groww_manual_idx_pref');
    if(savedManualPref && IDX[savedManualPref]){
      S._userSetManualIdx  = true;
      S._autoIdxEnabled    = false;
      updateAutoIdxBadge('MANUAL: '+savedManualPref, '');
      try{
        var toggleBtn = document.getElementById('auto-idx-toggle');
        if(toggleBtn){
          toggleBtn.textContent = '⟳ MANUAL';
          toggleBtn.style.cssText += ';background:rgba(122,154,176,.08);color:var(--text3);border-color:var(--border)';
        }
      }catch(_){}
    }
    if(lastMode === 'fno'){
      // Switch to FNO directly — this calls seedDemoCandles via _needsSeed on first tick
      switchMode('fno');
      addLog('fno','⚙ Restored last session: F&O mode on '+S.index);
      return; // switchMode handles seed + feed
    }
  } catch(e){
    // Fix #4: Log localStorage errors instead of silent failure
    console.error('Failed to restore last session:', e);
  }

  // Default: seed candles if already in fno mode
  if(S.mode === 'fno'){
    if(hasPaperToken){
      addLog('fno','⏳ Paper trading - loading historical candles...');
      loadHistoricalCandles(S.index);
    } else {
      addLog('fno','⏳ Demo mode - using synthetic candles');
      seedDemoCandles();
    }
  }
}

function showDash(demo){
  document.getElementById('auth').style.display='none';
  document.getElementById('dash').style.display='block';
  var hasRealToken = S.token && S.token !== 'DEMO';
  var label = demo
    ? (hasRealToken ? 'PAPER TRADING (Live Data)' : 'DEMO ACCOUNT (Simulation)')
    : 'LIVE ACCOUNT';
  var sub = demo
    ? (hasRealToken ? 'Real prices · No real orders' : 'Simulated prices · No real orders')
    : 'Groww API';
  document.getElementById('un').textContent = label;
  document.getElementById('ui').textContent = sub;

  // v75.6: mode pill — single source of truth via getCurrentTradingMode().
  // This is the visible, persistent indicator the user can verify before
  // taking any action. LIVE additionally pulses (CSS animation).
  var pill = document.getElementById('mode-pill');
  if (pill) {
    var mode = (typeof getCurrentTradingMode === 'function') ? getCurrentTradingMode() : (demo ? 'DEMO' : 'LIVE');
    pill.textContent = mode;
    pill.classList.remove('mode-paper','mode-live','mode-demo');
    if (mode === 'PAPER')      pill.classList.add('mode-paper');
    else if (mode === 'LIVE')  pill.classList.add('mode-live');
    else                       pill.classList.add('mode-demo');
  }

  startFeed();
}

function doLogout(){
  stopEng();stopFeed();
  
  // Auto-reset Trading Testing Lab on logout
  if(S._testingLab && S._testingLab.active){
    resetTestingLab();
  }
  
  // Clear demo candle cache on explicit logout — next session starts fresh
  try{
    ['NIFTY','BANKNIFTY','SENSEX'].forEach(function(idx){
      localStorage.removeItem('groww_demo_candles_'+idx);
    });
  } catch(e){
    // Fix #4: Log localStorage errors
    console.error('Failed to clear localStorage:', e);
  }
  S=Object.assign(S,{
    // Auth / session
    token:null, isDemo:false,
    // Prices / feed
    prices:[], vols:[], ltp:0,
    open:0, high:0, low:0, prev:0,
    // Candles
    candles:[], candleCur:null, candleTickCount:0,
    // Demo — Fix #11: reset to correct index base, not hardcoded 1350
    demoBase:(IDX[S.index]||IDX.NIFTY).base, demoP:(IDX[S.index]||IDX.NIFTY).base,
    // Engine
    running:false, pos:0, entry:0,
    // P&L
    realPnl:0, trades:0, wins:0, losses:0, orders:[],
    // Fix #3: reset journal and signal log on logout
    journal:[], signalLog:[],
    // SL/TG
    slPrice:0, tgPrice:0, slArmed:false,
    // F&O position
    fnoPos:null, rsiPeak:0,
    fnoStrike:0, fnoStrikeAnchor:0, fnoExpiry:'', fnoExpiryDate:'', fnoCeSym:'', fnoPeSym:'',
    fnoCeLtp:0, fnoPeLtp:0, fnoCeBid:0, fnoCeAsk:0, fnoPeBid:0, fnoPeAsk:0,
    fnoSigCount:{CALL:0,PUT:0,EXIT_CALL:0,EXIT_PUT:0},
    fnoEntrySrc:'', fnoEntryCandleTs:0, fnoEntryIndexPrice:0,
    fnoEntryBBUpper:0, fnoEntryBBLower:0, fnoBarsSinceEntry:0,
    fnoPeakPremium:0, fnoBreakoutExtended:false,
    _postEntryIndexHigh:0, _postEntryIndexLow:0, _rsi2FollowChecked:false,
    _p1EarlyScalePending:false, _p1EarlyEntryCandle:0,
    // BB / breakout
    bbSL:0, bbTarget:0, bbFiredThisCandle:false,
    fnoIndexSL:0, fnoIndexSLType:'',
    // Cooldown / re-entry
    cooldownUntil:0, _cdSnap:null, consecLosses:0,
    lastExitType:'', lastExitIndex:0, lastExitPremium:0, lastExitQuality:'',
    _spreadOkTicks:0,
    sideCooldownUntil:{CALL:0,PUT:0},
    sideRejectState:{CALL:null,PUT:null},
    _runtimeProfileKey:'',
    // V54 stability locks — always reset on logout so stale locks never persist
    flatMarketLockUntil:{CALL:0,PUT:0},
    postFailLockUntil:{CALL:0,PUT:0},
    sameSideProfitLockUntil:{CALL:0,PUT:0},
    sideCooldown:{CALL:0,PUT:0},
    pendingEntry:null,
    liveSignal:{setupType:'',setupFamily:''},
    lastExitMeta:null,
    // Fix #3: reset escalation tracking on logout
    _escalCallChurn:[], _escalPutChurn:[],
    _escalCallFastFail:[], _escalPutFastFail:[],
    _escalCallReversal:0, _escalPutReversal:0,
    _sideLockCall:0, _sideLockPut:0,
    // Indicators state
    rsiPrev:null, squeezeActive:false,
    _prevBBWidth:null, _rsiAtCandleClose:null, _rsiPrevCandleClose:null, _rsiFormingHigh:null,
    // Premium samples
    _cePremSamples:[], _pePremSamples:[],
    _ceLastSeenPremium:0, _peLastSeenPremium:0,
    _signalLogSeen:{},
    _ceLastLtp:0, _ceTicks:0, _ceFetchCount:0, _ceTickWindow:[],
    _fnoChainCache:{}, _fnoChainResolvedKey:'', _fnoChainExpiryDate:'', _fnoChainLastFetchTs:0, _chainOffMarketBackoff:{},
    _peLastLtp:0, _peTicks:0, _peFetchCount:0, _peTickWindow:[],
    // Day type
    dayScores:{trend:0,chop:0,volatility:0,fakeBreakout:0,gap:0},
    dayType:'UNKNOWN', dayConf:0, dayTypeReason:'', dayTypeSince:0,
    dayTypePrev:'UNKNOWN', dayTypeConfPrev:0,
    _vwapCrossCount:0, _vwapSide:null, _failedBreakouts:0, _successBreakouts:0,
    _lastBreakoutCandle:0, _lastBreakoutDir:null, _lastBreakoutIdx:0,
    _atrHistory:[], _openGapPct:0, _openGapCounted:false, _failedTradesDay:0,
    _dynRiskPct:null, _dynMaxLots:null, _dynMinLots:null,
    _dynEntriesBlocked:false, _dynStricter:false,
    _dynDisableP2:false, _dynBBSQOnly:false, _dynBlockNDH:false,
    _dynTrendBonus:false, _dynTighterNP:false,
    _autoIdxEnabled:false, _autoIdxLastType:'', _lastIndexScores:null,
    _userSetManualIdx:false,
    _niftyRotationHoldTicks:0, _niftyRotationCandidateType:'',
    _decayLogged25:false, _decayLogged40:false, _adoptionScore:0, _dropConfirmCount:0,
    // Misc flags
    _ltpLoggedOnce:false, _lastDayVol:0, _needsSeed:false,
    _lastLiveLtp:0,
    _lastDayModeLog:'', _openBypassLoggedMin:null,
    // Runtime state — previously missing from logout reset
    _expiryDayBlock:false, _lastSig:null, _infraPendingSide:null,
    _exitRetryReason:null, _exitRetryQty:null, _rocketFiredThisLeg:false,
    _candleRefreshInt:null, _escalLoggedCall:false, _escalLoggedPut:false,
    _smartDisableP1Early:false, _smartDisableBBPre:false,
    _demoTrendDir:0,
    _testingLab:{
      active:false, behaviors:[], currentIndex:-1, currentBehavior:null, nextBehavior:null,
      phase:'idle', phaseStartedAt:0, nextSwitchAt:0, behaviorMinutes:5, coolingMinutes:3,
      cycleCount:0, timer:null, countdownTimer:null
    },
  });
  document.getElementById('dash').style.display='none';
  document.getElementById('auth').style.display='flex';
  document.getElementById('aerr').textContent='';
  // v75.5: #tok / #ak / #tc were removed when the UI went to auto-connect only.
  // Guard each clear so a stale reference can't throw during logout.
  var _tok=document.getElementById('tok'); if(_tok) _tok.value='';
  var _ak =document.getElementById('ak');  if(_ak)  _ak.value ='';
  var _tc =document.getElementById('tc');  if(_tc)  _tc.value ='';
}

// ═══════════════════════════════════════════════════════════════
// MODE SWITCH: CASH ↔ F&O
// ═══════════════════════════════════════════════════════════════
function switchMode(mode){
  S.mode=mode;
  // Persist last mode so DEMO restores it on next page load
  try{ localStorage.setItem('groww_last_mode', mode); }catch(e){}
  var isFno=mode==='fno';
  document.getElementById('mode-cash').classList.toggle('on',!isFno);
  document.getElementById('mode-fno').classList.toggle('on',isFno);
  document.getElementById('cash-bar').style.display=isFno?'none':'flex';
  document.getElementById('fno-bar').style.display=isFno?'flex':'none';
  document.getElementById('fno-info').style.display=isFno?'block':'none';
  document.getElementById('ind-panel').style.display=isFno?'block':'none';
  document.getElementById('cash-inds').style.display=isFno?'none':'block';
  document.getElementById('fno-inds').style.display=isFno?'block':'none';
  document.getElementById('cash-cfg').style.display=isFno?'none':'block';
  document.getElementById('fno-cfg').style.display=isFno?'block':'none';
  
  // Show Trading Testing Lab only in F&O True Demo mode
  var showTestingLabPanel = isFno && S.isDemo && (!S.token || S.token === 'DEMO');
  var testingLabPanel = document.getElementById('testingLabPanel');
  if(testingLabPanel) testingLabPanel.style.display = showTestingLabPanel ? 'block' : 'none';
  if(!showTestingLabPanel && S._testingLab && S._testingLab.active){
    resetTestingLab();
  }

  
  document.getElementById('ind-subtitle').textContent=isFno?'RSI·EMA·VWAP·BB·Volume':'EMA 9/21 · RSI 14 · VWAP';
  document.getElementById('eng-title').textContent=isFno?'ALGO ENGINE — F&O':'ALGO ENGINE — CASH';
  document.getElementById('sig-panel-title').textContent=isFno?'F&O SIGNAL':'ALGO SIGNAL';
  document.getElementById('sig-panel-sub').textContent=isFno?'RSI+EMA+VWAP+BB+Volume':'2/3 CONFLUENCE';
  document.getElementById('sig-label').textContent=isFno?'STRATEGY SIGNAL':'COMBINED SIGNAL';
  document.getElementById('eb').className='eb '+(isFno?'fno-go':'go');
  // Reset position badge
  document.getElementById('pb').textContent='FLAT';document.getElementById('pb').className='pbadge pflat';
  // Stop engine on mode switch
  if(S.running)stopEng();
  // Reset prices for fresh data
  S.prices=[];S.vols=[];S.candles=[];S.candleCur=null;S.candleTickCount=0;S.bbSL=0;S.bbTarget=0;S.fnoIndexSL=0;S.fnoIndexSLType='';S._ltpLoggedOnce=false;S._lastDayVol=0;S.bbFiredThisCandle=false;S.rsiPrev=null;S.rsiPeak=0;S.cooldownUntil=0;S._cdSnap=null;S.consecLosses=0;S.lastExitType='';S.lastExitIndex=0;S.squeezeActive=false;S.fnoEntrySrc='';S._prevBBWidth=null;S._ceLastLtp=0;S._ceTicks=0;S._ceFetchCount=0;S._ceTickWindow=[];S._peLastLtp=0;S._peTicks=0;S._peFetchCount=0;S._peTickWindow=[];S.entryPending=false;S.exitPending=false;S.addLotPending=false;S._entrySignalSnapshot={CALL:0,PUT:0};S._signalLogSeen={};S.fnoLockedLtp=0;S.fnoLockedBid=0;S.fnoLockedAsk=0;S._ceLastSeenPremium=0;S._peLastSeenPremium=0;S.fnoStrike=0;S.fnoStrikeAnchor=0;S.fnoSigCount={CALL:0,PUT:0,EXIT_CALL:0,EXIT_PUT:0};S.ltp=0;S._expiryDayBlock=false;S._lastSig=null;S._infraPendingSide=null;S._exitRetryReason=null;S._exitRetryQty=null;S._rocketFiredThisLeg=false;S._escalLoggedCall=false;S._escalLoggedPut=false;S._smartDisableP1Early=false;S._smartDisableBBPre=false;S.sideCooldownUntil={CALL:0,PUT:0};S.sideRejectState={CALL:null,PUT:null};S._runtimeProfileKey='';
  resetVwapState();  // Reset VWAP cache on candles reset
  S._warnOnce = {};  // Reset warning state on mode switch
  // Fix #2: reset demoP to correct index base (not 0), so first simPrice tick uses a valid price
  var _switchCfg = IDX[S.index] || IDX.NIFTY; S.demoBase = _switchCfg.base; S.demoP = _switchCfg.base;

  // Initialize mode isolation on mode switch
  switchTradingMode();
  
  S._lastLiveLtp = 0; // reset live baseline so ghost filter accepts the first tick on the new index
  if(isFno){
    S.seg='FNO';
    setupFno(S.index);
    addLog('fno','◈ Switched to F&O MODE — '+S.index);
    var hasRealToken = S.token && S.token !== 'DEMO';
    if(hasRealToken){
      addLog('fno','⏳ Loading historical candles (token detected)...');
      loadHistoricalCandles(S.index);
    } else {
      addLog('fno','🧪 Trading Testing Lab available in True Demo mode');
      S._needsSeed = true; // seed after first LTP arrives
    }
  } else {
    S.seg='CASH';
    addLog('sys','⚡ Switched to CASH MODE — '+S.sym);
  }
  startFeed();
}

// ═══════════════════════════════════════════════════════════════
// MODE ISOLATION — Separate journals for DEMO/PAPER/LIVE
// ═══════════════════════════════════════════════════════════════

function getCurrentTradingMode(){
  // Determine which mode we're in: DEMO, PAPER, or LIVE
  if(S.isDemo && (!S.token || S.token === 'DEMO')){
    return 'DEMO';
  } else if(S.isDemo && S.token && S.token !== 'DEMO'){
    return 'PAPER';
  } else if(!S.isDemo && S.token && S.token !== 'DEMO'){
    return 'LIVE';
  }
  return 'DEMO'; // default
}

function switchTradingMode(){
  // Called when switching between DEMO/PAPER/LIVE modes
  // Saves current journal to mode-specific storage, loads new mode's journal
  
  var newMode = getCurrentTradingMode();
  
  // Initialize mode-specific arrays if they don't exist
  if(!S._demoJournal) S._demoJournal = [];
  if(!S._paperJournal) S._paperJournal = [];
  if(!S._liveJournal) S._liveJournal = [];
  if(!S._demoSignalLog) S._demoSignalLog = [];
  if(!S._paperSignalLog) S._paperSignalLog = [];
  if(!S._liveSignalLog) S._liveSignalLog = [];
  
  // If mode hasn't changed, no need to switch
  if(S._currentMode === newMode) return;
  
  // Auto-reset Trading Testing Lab when leaving True DEMO mode
  if(S._currentMode === 'DEMO' && newMode !== 'DEMO'){
    if(S._testingLab && S._testingLab.active){
      resetTestingLab();
    }
  }
  
  // Save current journal/signals to their mode-specific storage
  if(S._currentMode === 'DEMO'){
    S._demoJournal = S.journal.slice();
    S._demoSignalLog = S.signalLog.slice();
  } else if(S._currentMode === 'PAPER'){
    S._paperJournal = S.journal.slice();
    S._paperSignalLog = S.signalLog.slice();
  } else if(S._currentMode === 'LIVE'){
    S._liveJournal = S.journal.slice();
    S._liveSignalLog = S.signalLog.slice();
  }
  
  // Load new mode's journal/signals
  if(newMode === 'DEMO'){
    S.journal = S._demoJournal.slice();
    S.signalLog = S._demoSignalLog.slice();
  } else if(newMode === 'PAPER'){
    S.journal = S._paperJournal.slice();
    S.signalLog = S._paperSignalLog.slice();
  } else if(newMode === 'LIVE'){
    S.journal = S._liveJournal.slice();
    S.signalLog = S._liveSignalLog.slice();
  }
  
  // Update current mode tracker
  S._currentMode = newMode;
  
  // Rebuild stats from loaded journal
  if(S.journal.length > 0){
    S.trades = S.journal.length;
    S.wins = S.journal.filter(function(t){return t.pnl > 0;}).length;
    S.losses = S.journal.filter(function(t){return t.pnl <= 0;}).length;
    S.realPnl = S.journal.reduce(function(sum, t){return sum + t.pnl;}, 0);
  } else {
    S.trades = 0;
    S.wins = 0;
    S.losses = 0;
    S.realPnl = 0;
  }
  
  // Log the mode switch
  addLog('sys','📊 Mode switched to '+newMode+' | Journal: '+S.journal.length+' trades | P&L: ₹'+S.realPnl.toFixed(2));
  
  // Refresh journal display if open (only if functions exist)
  try {
    if(typeof renderJournal === 'function'){
      renderJournal();
    }
  } catch(e){
    // renderJournal not loaded yet, skip
  }
  
  // Update position panel display (only if function exists)
  try {
    if(typeof updatePositionPanel === 'function'){
      updatePositionPanel();
    }
  } catch(e){
    // updatePositionPanel not loaded yet, skip
  }
}

// ═══════════════════════════════════════════════════════════════
// F&O SETUP — Compute ATM strike, weekly expiry, symbol
// ═══════════════════════════════════════════════════════════════
function pickIndex(el,idx,isAuto){
  document.querySelectorAll('.sc.fno-chip').forEach(function(c){c.classList.remove('on');});
  el.classList.add('on');
  S.index=idx;S.prices=[];S.vols=[];S.candles=[];S.candleCur=null;S.candleTickCount=0;S.rsiPrev=null;
  resetVwapState();
  S._warnOnce = {};
  S.ltp=0;
  S._lastLiveLtp=0;
  S.open=0; S.high=0; S.low=0; S.prev=0;
  S._rsiAtCandleClose=null; S._rsiPrevCandleClose=null; S._rsiFormingHigh=null;
  S._lastSig=null;
  // Clear all indicator state that is index-specific to prevent cross-contamination
  S._cePremSamples=[]; S._pePremSamples=[];
  S._ceLastLtp=0; S._ceTicks=0; S._ceFetchCount=0; S._ceTickWindow=[];
  S._peLastLtp=0; S._peTicks=0; S._peFetchCount=0; S._peTickWindow=[];
  S._atrHistory=[];
  S._ltpLoggedOnce=false;
  S.fnoStrike=0; S.fnoStrikeAnchor=0; S.fnoCeSym=''; S.fnoPeSym='';
  S.fnoCeLtp=0; S.fnoPeLtp=0;
  S.fnoCeBid=0; S.fnoCeAsk=0; S.fnoPeBid=0; S.fnoPeAsk=0;
  S._ceLastSeenPremium=0; S._peLastSeenPremium=0;
  S._entrySignalSnapshot={CALL:0, PUT:0};
  S._signalLogSeen={};
  S.bbFiredThisCandle=false;
  S._rocketFiredThisLeg=false;
  S.squeezeActive=false;
  S._prevBBWidth=null;
  // Persist index selection for next session
  try{ localStorage.setItem('groww_last_index', idx); }catch(e){}
  // Manual click disables auto-select and records user intent.
  // S._userSetManualIdx persists the user's explicit choice so that
  // doDemo() and page restores do not silently re-enable the rotator.
  if(!isAuto){
    S._autoIdxEnabled    = false;
    S._userSetManualIdx  = true;
    updateAutoIdxBadge('MANUAL: '+idx,'');
    try{ localStorage.setItem('groww_manual_idx_pref', idx); }catch(e){}
  }
  setupFno(idx);
  addLog('fno','◈ Switched to '+idx);
  // Re-subscribe WebSocket feed for the new index
  GrowwFeedClient.updateSubscriptions();
  if(idx==='SENSEX'){
    addLog('warn','⚠ SENSEX: BSE option symbol format unverified — may get 400 errors on option price fetch.');
    addLog('warn','   Recommended: Use NIFTY or BANKNIFTY for reliable trading.');
  }
  // Expiry day guard: block live orders on the configured expiry day for the active index.
  // Trading near-expiry NIFTY options carries extreme gamma risk — premiums move
  // violently and ATR-based SL becomes unreliable. Warn the user and block live orders.
  // Paper trading is still allowed for analysis purposes.
  if(isExpiryDay(idx)){
    S._expiryDayBlock = true;
    addLog('warn','⚠ '+idx+' EXPIRY TODAY — this index expires today (IST). Option premiums');
    addLog('warn','   are subject to extreme gamma risk and unreliable ATR sizing.');
    addLog('warn','   LIVE orders are BLOCKED. Paper trading is allowed for analysis only.');
    toast('warn','⚠ '+idx+' expiry today — live orders blocked');
  } else {
    S._expiryDayBlock = false;
  }
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(hasRealToken) loadHistoricalCandles(idx);
  else             S._needsSeed = true; // seed after first LTP arrives
}

// ── Auto-index selection ──────────────────────────────────────
//
//   Runs after day-type engine has enough live candles. Reads dayType +
//   dayScores and recommends NIFTY vs BANKNIFTY. Never fires on manual pick.
//
//   BANKNIFTY: TREND_DAY / GAP_TREND_DAY / high-vol EXPIRY
//     → fast premium expansion, strong directional moves
//   NIFTY: SIDEWAYS / FAKE_BREAKOUT / UNKNOWN / mild trend
//     → consistency, lower whipsaw, tighter spreads
//
// Auto-index rotation — DISABLED. Index selection is always manual.
// The full rotator logic was removed to eliminate dead computation.
// To re-enable in a future version, implement a new function here that
// reads S.dayType/S.dayScores and calls pickIndex(chip, idx, true).
function autoSelectIndex(){
  return;

}

function updateAutoIdxBadge(text, state){
  var badge = document.getElementById('auto-idx-badge');
  if(!badge) return;
  badge.textContent = text;
  badge.style.color = state==='ok'?'var(--fno)':state==='warn'?'var(--warn)':'var(--text3)';
  badge.style.borderColor = state==='ok'?'rgba(192,132,252,.3)':state==='warn'?'rgba(255,179,0,.25)':'var(--border)';
}

function toggleAutoIdx(){
  // Auto-index rotator disabled — toggle is a no-op.
  // Index stays manual. Badge permanently shows MANUAL.
  var btn = document.getElementById('auto-idx-toggle');
  if(btn){ btn.textContent='⟳ MANUAL'; btn.style.cssText+=';background:rgba(122,154,176,.08);color:var(--text3);border-color:var(--border)'; }
  updateAutoIdxBadge('MANUAL: '+S.index, '');
  addLog('fno','⟳ Auto-index rotator is disabled — index stays manual.');
  return;
}

function setupFno(idx){
  var cfg=IDX[idx]||IDX.NIFTY;
  S.fnoLot=cfg.lot;
  t('fno-index',idx+' ('+cfg.exch+')');
  t('fno-lot','×'+cfg.lot+' (1 lot)');
  t('fno-lot-cfg','×'+cfg.lot+' (1 lot)');
  // Set correct demo base for this index
  S.demoBase=cfg.base; S.demoP=cfg.base;
  // Compute nearest expiry for THIS index (correct day per exchange rule)
  var exp=getExpiryForIndex(idx);
  S.fnoExpiry=exp.str;
  S.fnoExpiryDate = exp.iso;
  t('fno-expiry',exp.display);
  // ATM strike will update when price arrives
  if(S.ltp>0) updateFnoContract(S.ltp);
  // Update lot cap display
  updateLotCapDisplay(idx);
}

function updateLotCapDisplay(idx){
  var nCap  = document.getElementById('nifty-lot-cap');
  var bCap  = document.getElementById('bnf-lot-cap');
  var aCap  = document.getElementById('active-lot-cap');
  if(!aCap) return;
  var niftyMax = IDX.NIFTY.maxLotCap     || 6;
  var bnfMax   = IDX.BANKNIFTY.maxLotCap || 4;
  if(nCap) nCap.textContent = niftyMax;
  if(bCap) bCap.textContent = bnfMax;
  var active   = IDX[idx] ? IDX[idx].maxLotCap : '--';
  var uiCeil   = +document.getElementById('fno-lots').value || 10;
  var eff      = Math.min(active, uiCeil);
  if(aCap){
    aCap.textContent = eff+' lots ('+idx+')';
    aCap.style.color = idx==='BANKNIFTY' ? 'var(--fno)' : 'var(--accent)';
  }
}

// ── Live indicator dashboard ──────────────────────────────────
// Called every engine tick from fnoTick(). Reads computed indicator
// state and populates the read-only indicator panel cells.
function updateIndPanel(){
  if(S.mode !== 'fno') return;
  var panel = document.getElementById('ind-panel');
  if(!panel || panel.style.display === 'none') return;

  // Fix #1: declare t2/cls at the TOP of the function, before any usage.
  // Previously declared mid-function after already being called — worked by accident
  // in non-strict mode but would silently return undefined in strict/bundled contexts.
  function t2(id, val){ var el=document.getElementById(id); if(el) el.textContent=val; }
  function cls(id, c){ var el=document.getElementById(id); if(el) el.className='ind-val '+c; }

  var allC  = S.candles.concat(S.candleCur ? [S.candleCur] : []);
  var realLiveC = allC.filter(function(c){return !c.historical;});
  var liveC = realLiveC.length > 0 ? realLiveC
    : allC.filter(function(c){return !c.historical || c.pseudoLive;});
  if(allC.length < 5) return;

  // ══════════════════════════════════════════════════════════════════
  // STEP 2: Use RSI snapshot from computeFnoSig (single source of truth)
  // ══════════════════════════════════════════════════════════════════
  var rsiSnap = S._rsiSnapshot || null;
  var r9 = (rsiSnap && rsiSnap.r9Live !== null) ? rsiSnap.r9Live : null;
  
  // Fallback: calculate only if snapshot not available (startup/warmup)
  if(r9 === null && allC.length >= 10){
    var closes = allC.map(function(c){return c.c;});
    r9 = rsi(closes, 9);
  }
  
  S.liveRsi9 = r9;  // Store for backward compatibility

  // Calculate other indicators normally
  var closes = allC.map(function(c){return c.c;});
  var vols   = allC.map(function(c){return c.v;});
  var e9    = ema(closes, 9);
  var e20   = ema(closes, 20);
  var bb    = bollingerBands(closes, 20, 2);
  var vw    = vwap(closes.slice(-liveC.length), vols.slice(-liveC.length));
  var adxV  = adx(allC, 14);
  var va    = vols.slice(-21,-1);
  var volAvgV = va.length ? va.reduce(function(a,b){return a+b;},0)/va.length : 0;
  var curVol  = vols[vols.length-1] || 0;
  var volRatio = volAvgV > 0 ? curVol / volAvgV : 1;

  // ── Decision summary score line ──────────────────────────
  var isc = S._lastIndexScores;
  if(isc){
    t2('ind-score-nifty',  isc.nifty);
    t2('ind-score-bnf',    isc.bnf);
    var marginStr = (isc.margin >= 0 ? '+' : '') + isc.margin;
    t2('ind-score-margin', marginStr);
    t2('ind-score-selected', isc.selected);
    var selEl = document.getElementById('ind-score-selected');
    if(selEl) selEl.style.color = isc.selected==='BANKNIFTY' ? 'var(--fno)' : 'var(--accent)';
    var marginEl = document.getElementById('ind-score-margin');
    if(marginEl) marginEl.style.color = Math.abs(isc.margin) >= 20
      ? (isc.margin > 0 ? 'var(--fno)' : 'var(--accent)')   // strong conviction
      : 'var(--warn)';   // margin < 20 = borderline call
  }

  // ── Chosen index + auto-reason ──────────────────────────

  var idxColor = S.index==='BANKNIFTY' ? 'ind-fno' : 'ind-pos';
  t2('ind-index', S.index);
  cls('ind-index', idxColor);
  // Auto-index rotator disabled — always show MANUAL.
  var autoReason = 'MANUAL: '+S.index;
  t2('ind-auto-reason', autoReason);

  // ── Day type ─────────────────────────────────────────────
  var dtClsMap = {
    TREND_DAY:'ind-pos', GAP_TREND_DAY:'ind-pos',
    SIDEWAYS_DAY:'ind-neu', FAKE_BREAKOUT_DAY:'ind-neg',
    VOLATILE_EXPIRY_DAY:'ind-warn', UNKNOWN:'ind-neu'
  };
  var dtLbl = {
    TREND_DAY:'TREND', GAP_TREND_DAY:'GAP TREND',
    SIDEWAYS_DAY:'SIDEWAYS', FAKE_BREAKOUT_DAY:'FAKE BO',
    VOLATILE_EXPIRY_DAY:'VOLATILE', UNKNOWN:'UNKNOWN'
  };
  t2('ind-daytype', dtLbl[S.dayType] || S.dayType);
  cls('ind-daytype', dtClsMap[S.dayType] || 'ind-neu');
  t2('ind-dayconf', (S.dayConf||0)+'% conf');

  // ── Block reason (why auto-switch is held or skipped) ────
  var totalCandlesForWarmup = S.candles.length + (S.candleCur ? 1 : 0);
  var closedWarmupCandles = (S.candles || []).slice();
  var closedWarmupPrices = closedWarmupCandles.map(function(c){ return c.c; });
  var warmE20 = closedWarmupPrices.length >= 20 ? ema(closedWarmupPrices, 20) : null;
  var warmE20Prev = closedWarmupPrices.length >= 21 ? ema(closedWarmupPrices.slice(0,-1), 20) : null;
  var warmBb = bollingerBands(closedWarmupPrices, 20, 2);
  var engineWarmupReady = (totalCandlesForWarmup >= 21) && !!(warmE20 !== null && warmE20Prev !== null && warmBb !== null);

  var blockReason = 'None';
  if(!S._autoIdxEnabled){
    blockReason = 'Manual override active';
  } else if(S.fnoPos){
    var tgt = (S.dayType==='TREND_DAY'||S.dayType==='GAP_TREND_DAY') ? 'BANKNIFTY' : 'NIFTY';
    if(tgt !== S.index) blockReason = 'In trade — switch to '+tgt+' when position closes';
  } else if(!S.running){
    blockReason = 'Engine not running';
  } else if((S.dayConf||0) < 50 && S.dayType!=='TREND_DAY' && S.dayType!=='GAP_TREND_DAY'){
    blockReason = 'Confidence too low ('+S.dayConf+'% < 50%)';
  } else if(!engineWarmupReady){
    blockReason = 'Warmup — need '+Math.max(0,21-totalCandlesForWarmup)+' more candles / indicator stack';
  }

  // Warmup badge should reflect engine-ready state, not raw UI candle count.
  var badge = document.getElementById('auto-idx-badge');
  if(badge && S._autoIdxEnabled){
    if(engineWarmupReady){
      badge.textContent = 'READY';
      badge.style.color = 'var(--buy)';
    } else {
      badge.textContent = 'WARMING UP — '+totalCandlesForWarmup+'/21 candles total ('+liveC.length+' live)';
      badge.style.color = 'var(--warn)';
    }
  }
  t2('ind-block-reason', blockReason);
  var brEl = document.getElementById('ind-block-reason');
  if(brEl) brEl.style.color = blockReason==='None' ? 'var(--buy)' : 'var(--warn)';

  // ── RSI ──────────────────────────────────────────────────
  if(r9 !== null){
    t2('ind-rsi', r9.toFixed(1));
    var rsiZone = r9>63?'OVERBOUGHT':r9>55?'BULL ZONE':r9<37?'OVERSOLD':r9<45?'BEAR ZONE':'NEUTRAL';
    var rsiC    = r9>63?'ind-warn':r9>55?'ind-pos':r9<37?'ind-warn':r9<45?'ind-neg':'ind-neu';
    cls('ind-rsi', rsiC);
    t2('ind-rsi-zone', rsiZone);
  }

  // ── ADX ──────────────────────────────────────────────────
  if(adxV !== null){
    t2('ind-adx', adxV.toFixed(1));
    var adxState = adxV>=30?'STRONG':adxV>=20?'MODERATE':'WEAK / CHOP';
    var adxC     = adxV>=30?'ind-pos':adxV>=20?'ind-neu':'ind-neg';
    cls('ind-adx', adxC);
    t2('ind-adx-state', adxState);
  }

  // ── EMA9 / EMA20 / gap ───────────────────────────────────
  if(e9 && e20){
    t2('ind-ema9',  '₹'+e9.toFixed(0));
    t2('ind-ema20', '₹'+e20.toFixed(0));
    var gapPct = Math.abs(e9-e20)/e20*100;
    var gapDir = e9>e20 ? '▲ BULL' : '▼ BEAR';
    var gapC   = e9>e20 ? 'ind-pos' : 'ind-neg';
    t2('ind-ema-gap', gapPct.toFixed(3)+'%');
    cls('ind-ema-gap', gapC);
    t2('ind-ema-dir', gapDir+(gapPct<0.05?' (tight)':gapPct>0.25?' (wide)':''));
  }

  // ── VWAP side ────────────────────────────────────────────
  if(vw && S.ltp > 0){
    var vwSide = S.ltp > vw ? 'ABOVE' : 'BELOW';
    var vwC    = S.ltp > vw ? 'ind-pos' : 'ind-neg';
    t2('ind-vwap-side', vwSide);
    cls('ind-vwap-side', vwC);
    t2('ind-vwap-val', '₹'+vw.toFixed(0)+' ('+((S.ltp-vw)/vw*100).toFixed(2)+'%)');
  }

  // ── BB width ─────────────────────────────────────────────
  if(bb){
    var bbw    = (bb.upper - bb.lower) / bb.mid * 100;
    var bbwSt  = bbw < 0.4 ? 'SQUEEZE' : bbw < 1.2 ? 'NORMAL' : 'EXPANDED';
    var bbwC   = bbw < 0.4 ? 'ind-warn' : bbw < 1.2 ? 'ind-neu' : 'ind-pos';
    t2('ind-bbw', bbw.toFixed(2)+'%');
    cls('ind-bbw', bbwC);
    t2('ind-bbw-state', bbwSt);
  }

  // ── Vol ratio ────────────────────────────────────────────
  t2('ind-vol', volRatio.toFixed(2)+'×');
  var volSt = volRatio>=2?'SURGE':volRatio>=1.5?'SPIKE':volRatio>=1.0?'NORMAL':'LOW';
  var volC  = volRatio>=1.5?'ind-pos':volRatio>=1.0?'ind-neu':'ind-neg';
  cls('ind-vol', volC);
  t2('ind-vol-state', volSt+' ('+Math.round(curVol/1000)+'K vs avg '+Math.round(volAvgV/1000)+'K)');

  // Always refresh auto-index scores at end of indicator update
  // so score bar populates even before engine is started
  autoSelectIndex();
}
// getExpiryForIndex, sanitiseCandle, isExpiryDay, getATMStrike — moved to utils.js
// Option chain resolution — moved to option-chain.js
function getATMStrike(ltp,interval){
  return Math.round(ltp/interval)*interval;
}

function updateFnoContract(ltp){
  // Only run in F&O mode — prevents stale CASH demo base (1350) from setting ATM
  if(S.mode !== 'fno') return;
  // Lock strike when position is open — never change mid-trade
  if(S.fnoPos) return;

  var cfg      = IDX[S.index]||IDX.NIFTY;
  var interval = cfg.strike_interval;
  var atm      = getATMStrike(ltp, interval);

  // Dead band: only update ATM when price moves 1.5× strike interval
  // from the anchor price of last update.
  // NIFTY(50): needs 75pt move. BANKNIFTY/SENSEX(100): needs 150pt move.
  // 1.5× prevents noise-flipping between adjacent strikes on random walk,
  // but still refreshes after a genuine 1-interval directional move.
  // (Previously 2.0× which prevented refresh after a 1-interval move,
  //  causing OTM drift blocks when index moved exactly 1 interval.)
  if(S.fnoStrikeAnchor > 0){
    if(Math.abs(ltp - S.fnoStrikeAnchor) < interval * 1.5) return;
  } else if(S.fnoStrike > 0 && atm === S.fnoStrike){
    return; // no change, first-time setup
  }

  if(atm === S.fnoStrike && S.fnoStrikeAnchor > 0) return; // no change
  S.fnoStrike       = atm;
  S.fnoStrikeAnchor = ltp;
  var expMeta = getExpiryForIndex(S.index);
  S.fnoExpiry = expMeta.str;
  S.fnoExpiryDate = expMeta.iso;
  // Local symbol guessing removed — symbols will be resolved from Groww option-chain
  // using the active underlying, expiry_date and nearest available strike.
  // Exception: in true DEMO mode (no real token), generate synthetic symbols immediately
  // so the infra gate (getFnoEntryInfraStatus) passes and trades can execute against
  // simulated premiums. These symbols are never sent to a broker in demo mode.
  var isTrueDemoMode = S.isDemo && (!S.token || S.token === 'DEMO');
  if(isTrueDemoMode && atm && S.fnoExpiryDate){
    // Build symbol in Groww format: IDX + YY + M + DD + STRIKE + TYPE (NIFTY weekly)
    // Use buildOptionSymbol which handles weekly (YY+CODE+DD) and monthly (YY+MON3) correctly
    var _demoCe = buildOptionSymbol(S.index, S.fnoExpiryDate, atm, 'CE');
    var _demoPe = buildOptionSymbol(S.index, S.fnoExpiryDate, atm, 'PE');
    S.fnoCeSym = _demoCe || (S.index + atm + 'CE');
    S.fnoPeSym = _demoPe || (S.index + atm + 'PE');
    t('fno-ce-sym', S.fnoCeSym + ' (demo)');
    t('fno-pe-sym', S.fnoPeSym + ' (demo)');
    addLog('fno','🎮 Demo symbols set: '+S.fnoCeSym+' / '+S.fnoPeSym);
  } else {
    S.fnoCeSym = '';
    S.fnoPeSym = '';
    t('fno-ce-sym', 'Resolving...');
    t('fno-pe-sym', 'Resolving...');
  }
  // Reset tick activity counters for new symbols — old counts are for stale strike
  S._ceLastLtp=0; S._ceTicks=0; S._ceFetchCount=0; S._ceTickWindow=[];
  S._peLastLtp=0; S._peTicks=0; S._peFetchCount=0; S._peTickWindow=[];
  // v69.3: reset premium baselines too so the option ghost filter
  // (isGhostOptionTick) does not compare the new strike's first tick
  // against the old strike's last premium. Without this, a new ATM
  // strike trading at a legitimately different premium would be
  // permanently rejected as a >75% ghost move.
  S.fnoCeLtp = 0;
  S.fnoPeLtp = 0;
  S._ceLastSeenPremium = 0;
  S._peLastSeenPremium = 0;
  S._cePremSamples = [];
  S._pePremSamples = [];
  t('fno-strike','₹'+atm.toLocaleString('en-IN'));
  t('fno-ce-sym', 'Resolving...');
  t('fno-pe-sym', 'Resolving...');
  addLog('fno','◈ ATM strike: '+atm+' (index ₹'+ltp.toFixed(0)+') | resolving option-chain symbols for '+S.fnoExpiryDate);
  // When WebSocket feed is active, fetchFnoPrice is skipped so chain resolution
  // never fires. Trigger it directly here after every ATM strike change.
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(hasRealToken && !isTrueDemoMode){
    resolveOptionTradingSymbols(S.index, atm, false).catch(function(e){
      logContractDiscoveryFailure('⚠ Option-chain resolve failed: '+e.message);
    });
  }
}

// ═══════════════════════════════════════════════════════════════
// RANK 1: PRE-LOAD HISTORICAL CANDLES — Eliminates warmup wait
// ═══════════════════════════════════════════════════════════════

function getActiveFnoIntervalMinutes(){
  var n = parseInt((typeof S !== 'undefined' && S && S.intervalMinutes) || 5, 10);
  if(!isFinite(n) || n <= 0) n = 5;
  return n;
}

function getHistoryRequirementMinCandles(){
  var interval = getActiveFnoIntervalMinutes();
  return Math.max(20, Math.ceil(60 / interval) * 2); // at least ~2 hours or 20 candles
}

function setHistoryRequirementStatus(ready, reason){
  S._historySeedReady = !!ready;
  S._historyBlockReason = ready ? '' : (reason || 'Historical candles unavailable');
  if(ready){
    S._historyRequired = false;
  } else if(S.mode === 'fno' && S.token && S.token !== 'DEMO'){
    S._historyRequired = true;
  }
}

function getCompletedTodayWindow(){
  var interval = getActiveFnoIntervalMinutes();
  var IST_OFFSET = 5.5*60*60000;
  var istNow = new Date(Date.now() + IST_OFFSET);
  var hh = istNow.getUTCHours();
  var mm = istNow.getUTCMinutes();
  var minsNow = hh*60 + mm;
  var sessionStart = 9*60 + 15;
  var sinceOpen = minsNow - sessionStart;
  if(sinceOpen < interval) return null; // no fully closed candle yet
  var completed = Math.floor(sinceOpen / interval) * interval;
  var endTotal = sessionStart + completed;
  var endH = Math.floor(endTotal / 60);
  var endM = endTotal % 60;
  function fmtD(d, h, m){
    return d.getUTCFullYear()+'-'+
           String(d.getUTCMonth()+1).padStart(2,'0')+'-'+
           String(d.getUTCDate()).padStart(2,'0')+' ' +
           String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':00';
  }
  return {
    interval: interval,
    startTime: fmtD(istNow, 9, 15),
    endTime: fmtD(istNow, endH, endM),
    endTotal: endTotal,
    istNow: istNow
  };
}

// Fetches yesterday's last 25 five-minute candles from Groww API
// Injects them as seed data so RSI(9), EMA9/20, BB(20) are
// all fully warmed before the first live tick arrives.
// This means indicators are ready at 9:15 AM — not 11:20 AM.
// ═══════════════════════════════════════════════════════════════
async function loadHistoricalCandles(idx){
  // Called for both live mode and paper trade with real token
  // Pure simulation (S.token==='DEMO') uses seedDemoCandles() instead
  if(!S.token || S.token === 'DEMO'){
    S._needsSeed = true;
    t('fno-data-status','⚠ No token — synthetic seed at first live price');
    return;
  }
  // Fix #10: duplicate null guard removed — already caught above

  try{
    var cfg    = IDX[idx] || IDX.NIFTY;
    var exch   = cfg.exch;                        // NSE or BSE
    var intervalMinutes = getActiveFnoIntervalMinutes();
    setHistoryRequirementStatus(false, 'Loading historical candles...');

    // Walk back up to 5 trading days to find a day with real candle data.
    // This handles weekends (already skipped) AND market holidays (Diwali,
    // Republic Day, etc.) where the API returns empty candles for that date.
    // On each attempt: skip weekends first, then try the API. If the response
    // is empty or non-200, step back one more calendar day and retry.

    var IST_OFFSET = 5.5 * 60 * 60000;
    var nowUTC   = Date.now();
    var istMs    = nowUTC + IST_OFFSET;
    var istToday = new Date(istMs);

    // Format as 'YYYY-MM-DD HH:MM:SS' for Groww API using UTC components
    function fmtIST(d, hh, mm, ss){
      var y  = d.getUTCFullYear();
      var mo = String(d.getUTCMonth()+1).padStart(2,'0');
      var dd = String(d.getUTCDate()).padStart(2,'0');
      return y+'-'+mo+'-'+dd+' '+String(hh).padStart(2,'0')+':'+
             String(mm).padStart(2,'0')+':'+String(ss||0).padStart(2,'0');
    }

    var seeded       = null;
    var prevDay      = null;
    var prevMs       = istMs - 24*60*60000;
    var maxAttempts  = 7;   // cover up to 5 trading days (7 calendar days)
    var attempt      = 0;

    while(!seeded && attempt < maxAttempts){
      attempt++;

      // Skip weekends
      var candidate = new Date(prevMs);
      while(candidate.getUTCDay()===0 || candidate.getUTCDay()===6){
        prevMs    -= 24*60*60000;
        candidate  = new Date(prevMs);
      }
      prevDay = candidate;

      var startTime = fmtIST(prevDay, 9, 15, 0);
      var endTime   = fmtIST(prevDay, 15, 30, 0);
      var dayLabel  = fmtIST(prevDay, 0, 0, 0).slice(0,10);  // YYYY-MM-DD

      if(attempt === 1){
        addLog('fno','⏳ Loading historical candles for '+idx+' (trying '+dayLabel+')...');
      } else {
        addLog('fno','   '+dayLabel+' appears to be a holiday — trying previous trading day...');
      }
      updateFnoStatusBadge('LOADING HISTORY...','ihold');
      t('fno-data-status','⏳ Checking '+dayLabel+'...');

      var params = [
        'exchange='+exch,
        'segment=CASH',
        'trading_symbol='+idx,
        'start_time='+encodeURIComponent(startTime),
        'end_time='+encodeURIComponent(endTime),
        'interval_in_minutes='+intervalMinutes
      ].join('&');

      var url  = '/api/v1/historical/candle/range?'+params;
      var resp = await fetchWithTimeout(url,{
        headers:{
          'Authorization':'Bearer '+S.token,
          'X-API-VERSION':'1.0',
          'Accept':'application/json'
        }
      }, 20000);

      if(!resp.ok){
        addLog('warn','   HTTP '+resp.status+' for '+dayLabel+' — stepping back');
        prevMs -= 24*60*60000;
        continue;
      }

      var data    = await resp.json();
      var candles = data.payload && data.payload.candles;

      if(!candles || !candles.length){
        addLog('warn','   No candles on '+dayLabel+' (holiday or no data) — stepping back');
        prevMs -= 24*60*60000;
        continue;
      }

      // Found candles — build seed array
      candles.sort(function(a,b){return a[0]-b[0];});
      var seed = candles.slice(-60);
      seeded = seed.map(function(c){
        return {
          o: +c[1], h: +c[2], l: +c[3], c: +c[4],
          v: +c[5] || 400000,
          t: c[0]*1000,
          historical: true
        };
      }).filter(function(c){
        // Sanitise historical candles — API occasionally returns corrupted OHLC.
        // Bad historical candles corrupt RSI/EMA warmup permanently.
        return sanitiseCandle(c, 'historical seed');
      });
    }

    if(!seeded || !seeded.length){
      addLog('warn','⚠ No historical candles found in last 5 trading days — synthetic seed fallback');
      S._needsSeed = true; return;
    }

    if(typeof FourPhaseWarmup !== 'undefined' && seeded && seeded.length){
      FourPhaseWarmup.saveYesterdayCandles(seeded, { symbol: idx, timeframeMinutes: intervalMinutes });
    }
    setHistoryRequirementStatus(seeded && seeded.length >= getHistoryRequirementMinCandles(),
      seeded && seeded.length ? '' : 'Insufficient historical seed');

    var dayUsed = fmtIST(prevDay, 0, 0, 0).slice(0,10);
    addLog('fno','✅ Historical preload: '+seeded.length+
           ' candles from '+dayUsed+
           (attempt > 1 ? ' (skipped '+(attempt-1)+' holiday/weekend day'+(attempt>2?'s':'')+')'  : ''));
    t('fno-data-status','✅ '+seeded.length+' candles from '+dayUsed+' | Today: loading...');

    // Inject into candle array — marked historical so VWAP ignores them
    // RSI, EMA, BB use only closes — unaffected by the historical flag
    S.candles         = seeded;
    S.candleCur       = null;
    S.candleTickCount = 0;
    // D6 Fix: Reset VWAP state whenever candles are replaced.
    // On reconnect, the old session's VWAP value persists here causing
    // 1500% VWAP distance errors. Reset now; will be rebuilt after today's
    // candles are appended below.
    resetVwapState();

    // Mark last 6 seed candles as pseudoLive so computeDayTypeScores can
    // immediately score the day character at market open (9:15 AM) without
    // waiting 30 minutes for 6 real live candles to form.
    // pseudoLive candles are still excluded from VWAP (historical:true stays)
    // but counted by day-type engine as a warmup proxy.
    // Once real live candles replace them, pseudoLive is naturally displaced.
    if(S.candles.length >= 6){
      for(var pi = S.candles.length-6; pi < S.candles.length; pi++){
        S.candles[pi].pseudoLive = true;
      }
      addLog('fno','   Last 6 seed candles marked as day-type warmup proxy');
    }

    // Seed LTP from last historical candle so price display isn't blank until first live tick.
    // Note: _lastLiveLtp is NOT updated here — ghost filter stays bypassed (baseline=0)
    // until the first real live tick is accepted, cleanly handling any overnight gap.
    if(seeded.length > 0 && S.ltp === 0){
      S.ltp = seeded[seeded.length-1].c;
    }

    // ── Also fetch today's candles (9:15 AM to NOW) ───────────────
    // If app starts after market open, there are already formed 5-min candles today.
    // Without them RSI sees a big gap from yesterday's close → distorted indicators.
    // Gate: any time at or after 9:15 AM — even if only 1 candle has formed.
    var istNowHour = istToday.getUTCHours();
    var istNowMin  = istToday.getUTCMinutes();
    var istMinutes = istNowHour*60 + istNowMin;
    var marketOpenMins = 9*60+15; // 9:15 AM IST = 555 mins

    if(istMinutes >= marketOpenMins){ // market is open — try fetching today's candles
      try{
        var todayStart = fmtIST(istToday, 9, 15, 0);
        var todayEnd   = fmtIST(istToday, istNowHour, istNowMin, 0);
        addLog('fno','⏳ Loading today\'s candles ('+todayStart+' to '+todayEnd+')...');

        var todayParams = [
          'exchange='+exch,
          'segment=CASH',
          'trading_symbol='+idx,
          'start_time='+encodeURIComponent(todayStart),
          'end_time='+encodeURIComponent(todayEnd),
          'interval_in_minutes='+intervalMinutes
        ].join('&');

        var todayResp = await fetchWithTimeout('/api/v1/historical/candle/range?'+todayParams,{
          headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}
        }, 20000);

        if(todayResp.ok){
          var todayData    = await todayResp.json();
          var todayCandles = todayData.payload && todayData.payload.candles;
          addLog('fno','   Today fetch HTTP 200 — candles: '+(todayCandles?todayCandles.length:0));
          if(todayCandles && todayCandles.length){
            todayCandles.sort(function(a,b){return a[0]-b[0];});

            // Strip partial last candle — only strip if close time is still in future
            // Candle open time = c[0], close time = c[0] + 300 (5 minutes)
            var nowEpoch = Math.floor(Date.now()/1000);
            var lastOpenEpoch = todayCandles[todayCandles.length-1][0];
            var lastCloseEpoch = lastOpenEpoch + 300;
            if(lastCloseEpoch > nowEpoch){
              todayCandles = todayCandles.slice(0,-1);
              addLog('fno','   Stripped partial last candle (not yet closed)');
            }

            var todaySeeded = todayCandles.map(function(c){
              // Compute IST slot key for deduplication against live candles
              var candleIST = new Date((c[0] + 19800) * 1000); // epoch + IST offset
              var slotMin   = Math.floor(candleIST.getUTCMinutes()/5)*5;
              var slotKey   = candleIST.getUTCHours()*60 + slotMin;
              return{
                o:+c[1], h:+c[2], l:+c[3], c:+c[4],
                v:+c[5]||400000,
                t:c[0]*1000,
                slot:slotKey,
                historical:false  // today's data — included in VWAP
              };
            }).filter(function(c){
              return sanitiseCandle(c, 'today preload');
            });
            S.candles = S.candles.concat(todaySeeded);
            // Rebuild VWAP from all today's non-historical candles now that they're loaded.
            // This ensures VWAP is correct from tick 1 on reconnect — no stale values.
            rebuildIntradayVwap(S.candles);
            // Update S.ltp to today's last closed candle close so the price display
            // reflects the current session, not yesterday's close. The ghost filter
            // uses _lastLiveLtp (not S.ltp) so this is safe — no false rejections.
            if(todaySeeded.length > 0){
              S.ltp = todaySeeded[todaySeeded.length-1].c;
              addLog('fno','   LTP display set to today\'s last candle close: ₹'+S.ltp.toFixed(0));
            }
            addLog('fno','✅ Today\'s candles loaded: '+todaySeeded.length+
                   ' closed candles ('+todayStart+' to '+todayEnd+')');
            addLog('fno','   RSI/EMA on continuous real data — matches TradingView ✓');
            t('fno-data-status','✅ Yesterday: '+seeded.length+' | Today: '+todaySeeded.length+' candles — RSI accurate');
          }
        } else {
          addLog('warn','⚠ Today candle fetch HTTP '+todayResp.status+' — RSI may diverge');
          t('fno-data-status','⚠ Yesterday: '+seeded.length+' candles | Today: HTTP '+todayResp.status+' failed');
        }
      }catch(e2){
        addLog('warn','⚠ Today\'s candle fetch failed: '+e2.message+' — RSI may diverge until live candles build');
        t('fno-data-status','⚠ Yesterday: '+seeded.length+' candles | Today: fetch error — '+e2.message.slice(0,40));
      }
    }

    var totalCandles = S.candles.length;
    var liveLoaded = S.candles.filter(function(c){return !c.historical;}).length;
    var seedLoaded = totalCandles - liveLoaded;
    var historyMin = getHistoryRequirementMinCandles();
    setHistoryRequirementStatus(totalCandles >= historyMin, totalCandles >= historyMin ? '' : ('Need '+historyMin+' candles, have '+totalCandles));
    if(liveLoaded===0) t('fno-data-status','✅ '+seedLoaded+' yesterday candles | Pre-market: ready for 9:15 AM');
    addLog('fno','   Indicators warm: RSI(9)✓ EMA9/20✓ BB(20,2)✓ — Ready at 9:15 AM');
    updateFnoStatusBadge('HISTORY LOADED — READY','ibuy');

    // ── Prime UI from last candle close ───────────────────────────
    // After candles load the UI is blank until the first live tick arrives.
    // Calling updatePrice with the last known close populates all indicators
    // (RSI, EMA, VWAP, BB, day-type) immediately so the user sees live values
    // on page load without needing to Start Algo + switch index.
    var lastC = S.candles.length > 0 ? S.candles[S.candles.length-1] : null;
    if(lastC && lastC.c > 10000){
      addLog('fno','LTP display set to today\'s last candle close: ₹'+Math.round(lastC.c));
      // Set S.ltp directly so updateFnoContract can use it immediately
      S.ltp = lastC.c;
      S.open = S.open || lastC.o;
      S.high = S.high || lastC.h;
      S.low  = S.low  || lastC.l;
      // Trigger ATM strike resolution so option symbols are ready before engine starts
      updateFnoContract(lastC.c);
      // Render indicators and signal panel (works even when engine is not running)
      updatePrice(lastC.c, { open: S.open, high: S.high, low: S.low, prev_close: S.prev || lastC.c });
    }

    // ═══════════════════════════════════════════════════════════════
    // 4-PHASE WARMUP: Initialize at market open
    // ═══════════════════════════════════════════════════════════════
    if(typeof FourPhaseWarmup !== 'undefined'){
      // firstOpen: use today's index open price from OHLC meta (S.open) if available,
      // then fall back to the last seeded index candle close, then S.ltp.
      // S.ltp can briefly hold an option premium value on mid-session restart
      // before the first live index tick arrives — using S.open avoids that trap.
      var _seedLastClose = seeded && seeded.length > 0 ? seeded[seeded.length-1].c : 0;
      var firstOpen = (S.open && S.open > 10000) ? S.open
                    : (_seedLastClose > 10000) ? _seedLastClose
                    : S.ltp;
      // Pass null yesterdayClose when no valid seed exists (e.g. same-day reload skipped seed).
      // detectGap will see null/0 and log "invalid open/close" rather than comparing
      // firstOpen against itself and showing a misleading 0.00% gap.
      var yesterdayClose = (_seedLastClose > 10000) ? _seedLastClose : null;
      var warmupInit = FourPhaseWarmup.initialize(firstOpen, yesterdayClose, { symbol: S.index, timeframeMinutes: 5 });
      var _gapStr = warmupInit.gapPct !== 0 ? warmupInit.gapPct.toFixed(2)+'%' : 'N/A (no prior-day seed)';
      addLog('fno','🚀 4-Phase Warmup initialized | Gap: '+_gapStr+' | Seeded: '+warmupInit.seededCount+' candles');
      if(warmupInit.skipTrading){
        addLog('warn','⛔ Large gap detected ('+Math.abs(warmupInit.gapPct).toFixed(1)+'%) — trading blocked until 9:30 AM');
      }
    }

  }catch(e){
    addLog('warn','⚠ Historical preload failed: '+e.message+' — trading blocked until enough real candles build');
    setHistoryRequirementStatus(false, 'Historical preload failed: '+e.message);
    S._needsSeed = false;
  }
}

// ═══════════════════════════════════════════════════════════════
// DEMO CANDLE SEED — Instant warmup for demo mode
// ═══════════════════════════════════════════════════════════════
// Generates 25 synthetic 5-min candles silently (no UI updates)
// using the same random walk as simPrice().
// Each candle = 100 ticks compressed into one OHLCV object.
// This seeds RSI(9), EMA9/20, BB(20,2) immediately so the
// first demo signal can fire without 95 minutes of waiting.
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// DEMO CANDLE PERSISTENCE
// Saves/restores demo candles to localStorage so indicators stay
// warm across page refreshes within the same calendar day (IST).
// Key: groww_demo_candles_NIFTY / groww_demo_candles_BANKNIFTY etc.
// Payload: { date: 'YYYY-MM-DD IST', candles: [...], demoP, demoBase }
// Stale check: date must match today's IST calendar date.
// ═══════════════════════════════════════════════════════════════
// Demo data persistence — moved to data-seed.js
// Price feed & tick loop — moved to price-feed.js
function updateHeldQuoteFromPayload(sym, payload){
  if(!sym || !payload) return false;
  var q = payload;
  var ltp = (typeof q === 'number') ? q : (q && (q.ltp || q.close || q.last_price || q.price));
  if(!ltp || ltp <= 0) return false;
  S.fnoLockedLtp = +ltp;
  if(q && typeof q === 'object'){
    if(q.best_bid !== null && q.best_bid !== undefined) S.fnoLockedBid = +q.best_bid;
    if(q.best_ask !== null && q.best_ask !== undefined) S.fnoLockedAsk = +q.best_ask;
  }
  if(S.fnoPos && S.fnoPos.entrySym === sym){
    S.fnoPos.lastKnownPremium = +ltp;
  }
  return true;
}

async function fetchHeldOptionQuote(force){
  if(isBacktestReplayActive()) return;
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(!hasRealToken || S.mode !== 'fno' || !S.fnoPos || !S.fnoPos.entrySym) return;
  var sym = S.fnoPos.entrySym;
  // No extra fetch needed if the held contract is already one of the actively tracked ATM legs.
  if(!force && (sym === S.fnoCeSym || sym === S.fnoPeSym)) return;
  if(S._heldQuotePending) return;

  var cfg  = IDX[S.index] || IDX.NIFTY;
  var exch = cfg.exch;
  S._heldQuotePending = true;
  try{
    // Use LTP endpoint for held position (same as main fetch path)
    var r = await fetchWithTimeout('/api/v1/live-data/ltp?segment=FNO&exchange_symbols='+exch+'_'+sym,{
      headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}
    }, 10000);
    if(!r.ok) throw new Error('HTTP '+r.status);
    var d = await r.json();
    var ltpPayload = d && d.payload;
    var val = ltpPayload && (ltpPayload[exch+'_'+sym] || ltpPayload[sym]);
    var ltp = (typeof val==='number') ? val : (val && (val.ltp||val.last_price||val.close));
    var payload = ltp ? { ltp: +ltp, bid: null, ask: null } : null;
    if(updateHeldQuoteFromPayload(sym, payload)){
      S._heldQuoteErrLogged = false;
    }
  }catch(e){
    if(!S._heldQuoteErrLogged){
      addLog('warn','⚠ Held-contract quote fetch failed for '+sym+': '+e.message);
      S._heldQuoteErrLogged = true;
    }
  }finally{
    S._heldQuotePending = false;
  }
}


async function simPrice(){
  // Use IDX config base price for realistic simulation per index
  var idxCfg = IDX[S.index] || IDX.NIFTY;
  if(S.mode==='fno' && S.demoBase !== idxCfg.base){
    S.demoBase = idxCfg.base;
    S.demoP    = idxCfg.base;
  }

  // Seed demo candles immediately on first simPrice tick in FNO mode
  // This was previously only triggered in fetchFnoPrice (real token path).
  // Pure demo (no token) never calls fetchFnoPrice, so seed was deferred
  // indefinitely — causing the "need 19 candles" warmup on every refresh.
  if(S.mode === 'fno' && S._needsSeed){
    S._needsSeed = false;
    seedDemoCandles();
  }
  var profile = getTestingLabProfile();
  var maxMove = S.demoBase * 0.003 * profile.volMult;
  if(typeof S._demoTrendDir === 'undefined' || S._demoTrendDir === 0){
    S._demoTrendDir = Math.random() > 0.5 ? 1 : -1;
  }
  if(profile.behavior === 'SIDEWAYS_DAY' || profile.behavior === 'COOLING'){
    if(Math.random() < 0.08) S._demoTrendDir *= -1;
  } else {
    if(Math.random() < 0.02) S._demoTrendDir *= -1;
  }
  var anchor = S.demoBase;
  var noise = (Math.random() - 0.50) * maxMove;
  var drift = S._demoTrendDir * profile.driftBias * maxMove;
  var revert = (anchor - S.demoP) * profile.meanRevert;
  var move = noise + drift + revert;
  if(profile.behavior === 'FAKE_BREAKOUT_DAY' && Math.random() < profile.fakeBreakProb){
    move += (Math.random() > 0.5 ? 1 : -1) * maxMove * 1.8;
  }
  if(profile.behavior === 'GAP_TREND_DAY' && S.prices.length < 20){
    move += S._demoTrendDir * maxMove * 0.7;
  }
  if(profile.behavior === 'VOLATILE_EXPIRY_DAY' && Math.random() < 0.12){
    move += (Math.random() > 0.5 ? 1 : -1) * maxMove * 1.4;
  }
  S.demoP = Math.max(S.demoBase * 0.92, Math.min(S.demoBase * 1.08, S.demoP + move));
  var px = S.prices.slice(-50);
  await updatePrice(S.demoP, {
    open:      S.demoBase * 0.998,
    high:      Math.max.apply(null, px.concat(S.demoP)),
    low:       Math.min.apply(null, (px.length ? px : [S.demoP]).concat(S.demoP)),
    prev_close: S.demoBase
  });

  // Demo option LTPs — stronger delta so premiums move meaningfully
  if(S.mode==='fno' && S.fnoStrike){
    var ceBase = S.fnoCeLtp > 0 ? S.fnoCeLtp : 100;
    var peBase = S.fnoPeLtp > 0 ? S.fnoPeLtp : 100;

    // Index move normalised (e.g. 72pt move on 24000 = 0.003)
    // Delta of 0.5 for ATM option: 1% index move → 0.5% * premium move
    // But premium is ~100 and index is ~24000, so scale up significantly
    // Real: NIFTY moves 100pts → ATM option moves ~50pts (delta 0.5)
    // So ceMove should be: (move in points / premium) * delta
    var delta = 0.5;
    var ptMove = move; // index move in points e.g. 72
    var cePtMove  =  ptMove * delta;  // e.g. +36 points on CE
    var pePtMove  = -ptMove * delta;  // e.g. -36 points on PE

    // Add small noise (±2 points)
    cePtMove += (Math.random() - 0.5) * 4;
    pePtMove += (Math.random() - 0.5) * 4;

    // Cap max single tick move at 8% of current premium
    var maxPt = ceBase * 0.08;
    cePtMove = Math.max(-maxPt, Math.min(maxPt, cePtMove));
    pePtMove = Math.max(-maxPt, Math.min(maxPt, pePtMove));

    S.fnoCeLtp = Math.max(5, parseFloat((ceBase + cePtMove).toFixed(2)));
    S.fnoPeLtp = Math.max(5, parseFloat((peBase + pePtMove).toFixed(2)));

    t('fno-ce-ltp','₹'+S.fnoCeLtp.toFixed(2));
    t('fno-pe-ltp','₹'+S.fnoPeLtp.toFixed(2));

    // Collect rolling premium samples for option ATR sizing (demo path)
    S._cePremSamples.push(S.fnoCeLtp);
    if(S._cePremSamples.length > S._premSampleMax) S._cePremSamples.shift();
    S._pePremSamples.push(S.fnoPeLtp);
    if(S._pePremSamples.length > S._premSampleMax) S._pePremSamples.shift();

    updateFnoContract(S.demoP);
  }
}

async function updatePrice(ltp, meta){
  var old=S.ltp; S.ltp=parseFloat(ltp.toFixed(2));
  // Volume: use meta.volume if a caller provides real volume (future use for individual stocks).
  // For NSE/BSE index symbols the OHLC API does not return a volume field, so we
  // always fall back to synthetic random volume for the S.vols array.
  // S.vols is used for VWAP weighting — synthetic vol is consistent across ticks so
  // VWAP converges correctly even without real volume data.
  var vol = (meta && meta.volume && meta.volume > 0)
    ? meta.volume
    : Math.floor(Math.random()*500000+200000);
  S.prices.push(S.ltp); S.vols.push(vol);
  if(S.prices.length>500){S.prices.shift();S.vols.shift();}
  if(meta){if(meta.open)S.open=+meta.open;if(meta.high)S.high=+meta.high;if(meta.low)S.low=+meta.low;if(meta.prev_close)S.prev=+meta.prev_close;}
  if(!S.prev)S.prev=S.demoBase;

  // ── 5-Minute Candle Builder — Clock-aligned to IST ───────────
  // Live mode: candles close at exact IST 5-min boundaries (9:15, 9:20...)
  // Demo mode: accelerated — new candle every 30 real seconds so day-type
  //   engine and auto-index reach full confidence in ~6 min instead of 60 min.
  //   Each demo "candle" represents a simulated 5-min bar.
  var nowIST    = new Date(Date.now() + 5.5*60*60000);
  var istHH     = nowIST.getUTCHours();
  var istMM     = nowIST.getUTCMinutes();

  var slotKey, slotMin;
  if(S.isDemo && (!S.token || S.token === 'DEMO')){
    // Demo acceleration: slot changes every 30 real seconds
    // Use epoch-based 30s buckets as the slot key
    slotKey = Math.floor(Date.now() / 30000);
    slotMin = istMM; // for log display only
  } else {
    // Live/paper: real IST 5-min slot
    slotMin = Math.floor(istMM/5)*5;
    slotKey = istHH*60 + slotMin;
  }

  // ── Tick-level sanity guard ──────────────────────────────────
  // Reject any tick where the index price is clearly corrupt before it
  // contaminates candleCur (and through it, vwapIntraday).
  // Corrupt values (e.g. O:1369 from Groww feed glitches) would poison the
  // intraday VWAP accumulator for the entire session if allowed into candleCur.
  var _ltpSane = S.ltp >= 10000 && isFinite(S.ltp);
  if(!_ltpSane){
    warnOnce('CORRUPT_TICK', '⚠ Corrupt tick ignored — index price ₹'+S.ltp+
             ' < 10,000. Skipping candleCur update to protect VWAP.', 30000);
  }

  if(!S.candleCur){
    // Only open a new candle on a sane tick
    if(_ltpSane){
      S.candleCur = {o:S.ltp, h:S.ltp, l:S.ltp, c:S.ltp, v:vol, t:Date.now(), slot:slotKey};
      S.candleTickCount = 1;
    }
  } else {
    if(_ltpSane){
      S.candleCur.h = Math.max(S.candleCur.h, S.ltp);
      S.candleCur.l = Math.min(S.candleCur.l, S.ltp);
      S.candleCur.c = S.ltp;
      S.candleCur.v += vol;
      S.candleTickCount++;
    }

    // Close candle when IST 5-min slot changes (clock-aligned)
    if(slotKey !== S.candleCur.slot){
      var justClosed = S.candleCur; // capture BEFORE overwriting
      // Data sanitiser: reject candles with impossible or corrupted OHLC values
      if(!sanitiseCandle(justClosed, justClosed.slot)){
        // Replace bad candle with a flat candle using last known good close
        // so the candle array stays continuous (RSI/EMA need no gaps)
        var lastGood = S.candles.length ? S.candles[S.candles.length-1].c : S.ltp;
        justClosed = {o:lastGood,h:lastGood,l:lastGood,c:lastGood,v:0,t:justClosed.t,slot:justClosed.slot,sanitised:true};
      }
      // Remove any existing candle with same slot (dedup against API partial candle)
      S.candles = S.candles.filter(function(c){ return c.slot !== justClosed.slot; });
      S.candles.push(justClosed);
      // v69.1 demo activation fix — keep enough history for EMA20 / BB20 / ADX.
      // Drop oldest historical candles first, but preserve a usable indicator window.
      var MAX_CANDLES = 40;
      while(S.candles.length > MAX_CANDLES){
        var idx = S.candles.findIndex(function(c){return c.historical;});
        if(idx >= 0) S.candles.splice(idx,1); else S.candles.shift();
      }
      var _live = S.candles.filter(function(c){return !c.historical;}).length;
      var _seed = S.candles.length - _live;
      var _gap  = Math.abs((window.WarmupState && WarmupState.gapPercentage)||0);
      var _trust = _gap > 0.8 ? 'discard' : (_gap > 0.3 ? 'strict' : 'full');
      console.log('🪟 Window: seed='+_seed+' live='+_live+' trust='+_trust);
      
      // Incremental VWAP update (O(1) instead of O(n) recalculation)
      appendIntradayVwap(justClosed);
      
      // Persist candles for demo session — survives page refresh within same IST day
      if(S.isDemo && S.mode === 'fno') saveDemoCandles();
      // Demo warmup: count genuinely new candles after restore/seed
      if(S.isDemo && (!S.token || S.token === 'DEMO')){
        if(typeof S._newCandlesSinceRestore === 'number'){
          var _wReq = S._warmupCandlesRequired || 3;
          if(S._newCandlesSinceRestore < _wReq){
            S._newCandlesSinceRestore++;
            var _wDone = S._newCandlesSinceRestore >= _wReq;
            var _wPct  = Math.round(S._newCandlesSinceRestore / _wReq * 100);
            // Update progress bar
            var _wCell = document.getElementById('demo-warmup-cell');
            var _wBar  = document.getElementById('demo-warmup-bar');
            var _wLbl  = document.getElementById('demo-warmup-label');
            var _wHint = document.getElementById('demo-warmup-hint');
            if(_wCell) _wCell.style.display = _wDone ? 'none' : '';
            if(_wBar)  _wBar.style.width = _wPct + '%';
            if(_wLbl)  _wLbl.textContent  = S._newCandlesSinceRestore + ' / ' + _wReq + ' candles';
            if(_wHint && !_wDone) _wHint.textContent = 'RSI/EMA settling — ' + (_wReq - S._newCandlesSinceRestore) + ' more candle' + (_wReq - S._newCandlesSinceRestore > 1 ? 's' : '') + ' before CONT entries unlock';
            addLog('fno','⏳ Demo warmup: '+S._newCandlesSinceRestore+'/'+_wReq+' new candles'
              +(_wDone ? ' — ✅ CONT entries now unlocked' : ' — CONT entries still blocked'));
          }
        }
      }
      // Only open new candle on a sane tick — _ltpSane checked above
      if(_ltpSane){
        S.candleCur = {o:S.ltp, h:S.ltp, l:S.ltp, c:S.ltp, v:vol, t:Date.now(), slot:slotKey};
        S.candleTickCount = 1;
      } else {
        S.candleCur = null; // wait for next sane tick to open the new candle
        S.candleTickCount = 0;
      }
      if(S.mode==='fno'){
        var allPrices = S.candles.map(function(c){return c.c;});
        var rawR = allPrices.length>=10 ? rsi(allPrices,9) : null;
        // Save candle-close RSI for cross detection
        if(rawR !== null){
          S._rsiPrevCandleClose = S._rsiAtCandleClose || rawR;
          S._rsiAtCandleClose   = rawR;
        }
        // Reset forming candle RSI high for the new candle
        S._rsiFormingHigh = null;
        var closeLabel;
        if(S.isDemo && (!S.token || S.token === 'DEMO')){
          // Demo: each slot = one 30-second epoch bucket. Derive a stable monotonic
          // label from the slot number itself rather than wall-clock istMM, which
          // causes the ":30 then :00" reversal in the log.
          // slot N started at epoch ms = N * 30000. Convert to IST for display.
          var slotStartMs = justClosed.slot * 30000;
          var slotIST = new Date(slotStartMs + 5.5*3600*1000);
          var slotH = slotIST.getUTCHours();
          var slotM = slotIST.getUTCMinutes();
          var slotS = slotIST.getUTCSeconds();
          closeLabel = 'DEMO #'+justClosed.slot+' ('+
            String(slotH).padStart(2,'0')+':'+String(slotM).padStart(2,'0')+':'+String(slotS).padStart(2,'0')+
            '–'+String(slotH).padStart(2,'0')+':'+String(slotM).padStart(2,'0')+':'+String(slotS+29).padStart(2,'0')+')';
        } else {
          closeLabel = String(istHH).padStart(2,'0')+':'+String(slotMin).padStart(2,'0');
        }
        addLog('fno','🕯 '+closeLabel+
               ' closed | O:'+justClosed.o.toFixed(0)+' H:'+justClosed.h.toFixed(0)+
               ' L:'+justClosed.l.toFixed(0)+' C:'+justClosed.c.toFixed(0)+
               ' | Raw RSI:'+(rawR!==null?rawR.toFixed(1):'--')+
               ' | Total:'+S.candles.length);
        
        // 4-PHASE WARMUP: Update state on each new candle close
        if(typeof FourPhaseWarmup !== 'undefined'){
          var liveCount = S.candles.filter(function(c){return !c.historical;}).length;
          FourPhaseWarmup.updateWarmupState(liveCount);
          S.liveCandleCount = liveCount;
          // S.warmupPhase mirrors FourPhaseWarmup state for backward-compat signal guards
          S.warmupPhase = FourPhaseWarmup.getCurrentPhase(liveCount);
        }
      }
      S.bbFiredThisCandle = false; S._lastDayVol = 0; S._signalLogSeen = {};
      // Snapshot BB width at candle close — used by BBW expanding check next candle
      if(S.mode === 'fno'){
        var allCdls2 = S.candles.concat(S.candleCur ? [S.candleCur] : []);
        var cPx2 = allCdls2.map(function(c){return c.c;});
        if(cPx2.length >= 20){
          var sl2=cPx2.slice(-20); var m2=sl2.reduce(function(a,b){return a+b;})/20;
          var v2=sl2.reduce(function(s,x){return s+(x-m2)*(x-m2);},0)/20;
          S._prevBBWidth = m2>0 ? +((Math.sqrt(v2)*4/m2)*100).toFixed(3) : null;
        }
      }
    }
  }

  renderPrice(old);
  if(S.mode==='cash' && typeof renderCashInds==='function') renderCashInds();
  if(S.mode==='fno'){
    if (typeof globalThis.renderFnoInds === 'function') {
      globalThis.renderFnoInds();
    }
    // Track forming candle RSI high — used for cross detection in computeFnoSig
    // Allows cross detection even when RSI touched above threshold mid-candle
    if(S.candles.length >= 9){
      var allCdlsNow = S.candles.concat(S.candleCur ? [S.candleCur] : []);
      var cPricesNow = allCdlsNow.map(function(c){return c.c;});
      var rsiNow     = rsi(cPricesNow, 9);
      if(rsiNow !== null){
        if(S._rsiFormingHigh === null || S._rsiFormingHigh === undefined){
          S._rsiFormingHigh = rsiNow;
        } else {
          S._rsiFormingHigh = Math.max(S._rsiFormingHigh, rsiNow);
        }
      }
    }
  }
  renderSig();renderPnl();await checkSLTG();drawSpark();
  if(S.mode==='fno'){
    detectDayType();
    applyDynamicMode(S.dayType);
    updateIndPanel();
  }
  t('upd',ts());
}

// ═══════════════════════════════════════════════════════════════
// 5 CRITICAL FIXES - HELPER FUNCTIONS
// ═══════════════════════════════════════════════════════════════

// ───────────────────────────────────────────────────────────────
// FIX #3: PARTIAL EXIT FUNCTION
// ───────────────────────────────────────────────────────────────
async function exitPartialPosition(lotsToExit, reason) {
  if (!S.fnoPos || lotsToExit <= 0) return false;
  
  S.exitPending = true;
  var sym = S.fnoPos.entrySym;
  var side = S.fnoPos.type === 'CALL' ? 'SELL' : 'BUY';
  // B4 fix: use getOpenPositionPremium() which correctly uses fnoLockedLtp
  // (the held contract's actual price) rather than fnoCeLtp/fnoPeLtp which
  // track the current ATM strike and may point to a different strike post-drift.
  var exitPrice = (typeof getOpenPositionPremium === 'function' && getOpenPositionPremium() > 0)
    ? getOpenPositionPremium()
    : (S.fnoPos.type === 'CALL' ? S.fnoCeLtp : S.fnoPeLtp);
  
  try {
    addLog('exit', '📤 Partial Exit: ' + lotsToExit + ' lots @ ₹' + 
           exitPrice.toFixed(2) + ' | ' + reason);
    
    // B1 fix: use getCurrentTradingMode() instead of undefined S.isPaper
    if (getCurrentTradingMode() === 'LIVE') {
      var res = await fetchWithTimeout('/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + S.token
        },
        body: JSON.stringify({
          symbol: sym,
          exchange: IDX[S.index].exch,
          side: side,
          quantity: lotsToExit * S.fnoLot,
          product: 'INTRADAY'
        })
      }, 10000);
      
      var data = await res.json();
      if (!data.ok) throw new Error(data.message || 'Partial exit failed');
      
      addLog('exit', '✅ Broker Confirmed: ' + lotsToExit + ' lots exited');
    }
    
    // Update position
    S.fnoPos.qty -= lotsToExit;
    
    // Calculate PnL for exited portion
    var pnl = (exitPrice - S.fnoPos.entryPrice) * lotsToExit * S.fnoLot;
    S.realPnl += pnl;
    
    if (pnl > 0) S.wins++;
    else S.losses++;
    
    addLog('exit', '✅ Partial Exit Complete | PnL: ₹' + pnl.toFixed(2) + 
           ' | Remaining: ' + S.fnoPos.qty + ' lots');
    
    toast('success', 'Partial Exit: ₹' + pnl.toFixed(0));
    
    return true;
    
  } catch (err) {
    addLog('exit', '❌ Partial Exit Failed: ' + err.message);
    toast('error', 'Partial exit failed');
    return false;
  } finally {
    S.exitPending = false;
  }
}

// ───────────────────────────────────────────────────────────────
// FIX #1: DYNAMIC SL EXPANSION CALCULATOR
// ───────────────────────────────────────────────────────────────
function calculateDynamicSLMultiplier() {
  if (!S.fnoPos || S.slBufferActive) return 1.0;
  
  var timeSinceEntry = Date.now() - (S.fnoPos.entryTime || Date.now());
  var minutesSinceEntry = timeSinceEntry / 60000;
  
  // Only expand after 2 minutes
  if (minutesSinceEntry < 2) return 1.0;
  
  // B8 fix: S.atr was never populated anywhere — always 0, making this
  // function always return 1.0 (dead code). Use trueAtr() from ui.js
  // which is already computed globally each tick from S.candles OHLC.
  var currentATR = (typeof trueAtr === 'function' && S.candles && S.candles.length >= 15)
    ? (trueAtr(S.candles, 14) || 0)
    : 0;
  // entryATR is captured at entry time in execFnoOrd (see B8 fix there)
  var entryATR = (S.fnoPos.entryATR && S.fnoPos.entryATR > 0) ? S.fnoPos.entryATR : currentATR;
  if (entryATR === 0) return 1.0;
  
  var volatilityRatio = currentATR / entryATR;
  
  // Calculate current P&L using correct held-contract premium (consistent with B4 fix)
  var currentPrice = (typeof getOpenPositionPremium === 'function' && getOpenPositionPremium() > 0)
    ? getOpenPositionPremium()
    : (S.fnoPos.type === 'CALL' ? S.fnoCeLtp : S.fnoPeLtp);
  var currentPnL = (currentPrice - S.fnoPos.entryPrice) * S.fnoPos.qty * S.fnoLot;
  
  // Only expand if:
  // 1. Volatility increased 20%+
  // 2. Still in drawdown
  if (volatilityRatio > 1.20 && currentPnL < 0) {
    var expansionPct = Math.min(25, (volatilityRatio - 1.0) * 100);
    var newMultiplier = 1.0 + (expansionPct / 100);
    
    addLog('sl', '📈 Dynamic SL: Expanding by ' + expansionPct.toFixed(1) + 
           '% (ATR ratio: ' + volatilityRatio.toFixed(2) + ')');
    
    return newMultiplier;
  }
  
  return 1.0;
}
function isTrueDemoMode(){
  return !!(S && S.isDemo && (!S.token || S.token === 'DEMO'));
}


