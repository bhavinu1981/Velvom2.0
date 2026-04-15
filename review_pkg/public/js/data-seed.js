// GROWW ALGO — Demo Data Persistence & Seed
// Manages demo candle save/restore to localStorage, synthetic candle generation.
// Depends on: utils.js (getIST, istDateStr→here, isTrueDemoMode), vwap.js (rebuildIntradayVwap),
//             config.js (S, IDX), option-chain.js (buildOptionSymbol→via updateFnoContract)

function istDateStr(){
  // Returns 'YYYY-MM-DD' in IST — used as staleness key
  var ist = getIST(); // UTC+5:30 — use getUTC* methods
  return ist.getUTCFullYear()+'-'+
    String(ist.getUTCMonth()+1).padStart(2,'0')+'-'+
    String(ist.getUTCDate()).padStart(2,'0');
}

function saveDemoCandles(){
  // Pure demo only (no token) — never save when using a real Groww token,
  // even in paper trading / isDemo mode, because those candles come from
  // real market data and must not be mixed with synthetic demo candles.
  if(!S.isDemo || S.token !== 'DEMO' || S.mode !== 'fno') return;
  try{
    var payload = JSON.stringify({
      date:      istDateStr(),
      index:     S.index,
      candles:   S.candles,
      demoP:     S.demoP,
      demoBase:  S.demoBase,
      // Mode-specific journal storage
      demoJournal:   S._demoJournal,
      paperJournal:  S._paperJournal,
      liveJournal:   S._liveJournal,
      demoSignalLog: S._demoSignalLog,
      paperSignalLog: S._paperSignalLog,
      liveSignalLog: S._liveSignalLog,
      currentMode:   S._currentMode
    });
    localStorage.setItem('groww_demo_candles_'+S.index, payload);
  } catch(e){
    // localStorage full or unavailable — fail silently
  }
}

function restoreDemoCandles(){
  // Returns true if valid same-day candles were restored, false otherwise.
  // Pure demo only — never restore synthetic candles when a real token is present,
  // even in paper trading mode. Real token sessions always use live market data.
  if(S.mode !== 'fno') return false;
  if(S.token && S.token !== 'DEMO') return false;  // real token — skip restore
  try{
    var raw = localStorage.getItem('groww_demo_candles_'+S.index);
    if(!raw) return false;
    var saved = JSON.parse(raw);
    // Stale check — must be same IST calendar day
    if(saved.date !== istDateStr()){
      localStorage.removeItem('groww_demo_candles_'+S.index);
      addLog('fno','🗑 Demo candle cache expired (new day) — generating fresh seed');
      return false;
    }
    // Must have enough candles to warm indicators
    if(!saved.candles || saved.candles.length < 20){
      return false;
    }
    // Restore
    // Mark all restored candles as live (not historical) so the day-type engine
    // and auto-index selector count them immediately. These candles were built
    // from this same demo session so they represent real simulated price action.
    S.candles = saved.candles.map(function(c){
      if(c.historical){ var nc=Object.assign({},c); delete nc.historical; return nc; }
      return c;
    });
    S.candleCur       = null;
    S.candleTickCount = 0;
    S.demoBase        = saved.demoBase || (IDX[S.index]||IDX.NIFTY).base;
    S.demoP           = saved.demoP   || S.demoBase;
    
    // Rebuild VWAP cache from restored candles
    rebuildIntradayVwap(S.candles);
    
    // Restore mode-specific journals
    S._demoJournal    = saved.demoJournal || [];
    S._paperJournal   = saved.paperJournal || [];
    S._liveJournal    = saved.liveJournal || [];
    S._demoSignalLog  = saved.demoSignalLog || [];
    S._paperSignalLog = saved.paperSignalLog || [];
    S._liveSignalLog  = saved.liveSignalLog || [];
    S._currentMode    = saved.currentMode || 'DEMO';
    
    // Load current mode's journal
    if(S._currentMode === 'DEMO'){
      S.journal = S._demoJournal.slice();
      S.signalLog = S._demoSignalLog.slice();
    } else if(S._currentMode === 'PAPER'){
      S.journal = S._paperJournal.slice();
      S.signalLog = S._paperSignalLog.slice();
    } else if(S._currentMode === 'LIVE'){
      S.journal = S._liveJournal.slice();
      S.signalLog = S._liveSignalLog.slice();
    }
    
    // Rebuild session stats from journal (Bug Fix: Position panel sync)
    if(S.journal.length > 0){
      S.trades = S.journal.length;
      S.wins = S.journal.filter(function(t){return t.pnl > 0;}).length;
      S.losses = S.journal.filter(function(t){return t.pnl <= 0;}).length;
      S.realPnl = S.journal.reduce(function(sum, t){return sum + t.pnl;}, 0);
    }
    
    var live  = S.candles.filter(function(c){return !c.historical;}).length;
    var total = S.candles.length;
    addLog('fno','💾 Demo session restored: '+total+' candles (all marked live) | Last close: ₹'+
           S.candles[S.candles.length-1].c.toFixed(0));
    if(S.journal.length > 0){
      addLog('fno','   '+S._currentMode+' journal restored: '+S.journal.length+' trades | P&L: ₹'+S.realPnl.toFixed(2));
    }
    if(S.signalLog.length > 0){
      addLog('fno','   '+S._currentMode+' signal log restored: '+S.signalLog.length+' signals');
    }
    addLog('fno','   Day-type engine ready immediately · New candle every 30s');
    updateFnoStatusBadge('SESSION RESTORED — '+total+' live candles','ibuy');
    t('fno-data-status','💾 '+total+' candles restored | New candles every 30s...');
    // Demo startup warmup: block CONT entries until N genuinely new candles
    // have closed after this restore. N is dynamic based on RSI and EMA state
    // at restore time — extreme RSI or fresh EMA cross = more candles needed.
    var _restoreRsi  = null;
    var _restoreE9   = null;
    var _restoreE20  = null;
    try {
      var _rp = S.candles.map(function(c){ return c.c; });
      if(_rp.length >= 10) _restoreRsi = rsi(_rp, 9);
      _restoreE9  = ema(_rp, 9);
      _restoreE20 = ema(_rp, 20);
    } catch(_){}
    var _restoreEmaGap = (_restoreE9 && _restoreE20) ? Math.abs(_restoreE9 - _restoreE20) : 15;
    var _trueDemoWarmup = isTrueDemoMode();
    var _warmupN = _trueDemoWarmup ? 1 : 3; // true demo: faster scenario testing, live/paper: normal caution
    if(_restoreRsi !== null){
      if(_restoreRsi < 35 || _restoreRsi > 65) _warmupN += 1;  // extreme RSI
      else if(!_trueDemoWarmup && _restoreRsi >= 45 && _restoreRsi <= 55 && _restoreEmaGap > 20) _warmupN -= 1; // stable trend
    }
    // Fresh EMA cross (+1) only when RSI is NEUTRAL (45-55).
    // When RSI already confirms the EMA direction (RSI<45 with bear EMA, or
    // RSI>55 with bull EMA), both indicators agree — no ambiguity, no penalty.
    // Previous rule always added +1 for EMAg<10 regardless of RSI, which cost
    // a full candle unnecessarily and buried CALL/PUT windows inside warmup.
    var _rsiNeutral = _restoreRsi !== null && _restoreRsi >= 45 && _restoreRsi <= 55;
    var _rsiAgreesWithEma = _restoreRsi !== null && (
      (_restoreEmaGap < 10 && _restoreE9 !== null && _restoreE20 !== null &&
        ((_restoreE9 < _restoreE20 && _restoreRsi < 45) ||  // bear EMA, bear RSI
         (_restoreE9 > _restoreE20 && _restoreRsi > 55)))   // bull EMA, bull RSI
    );
    if(_restoreEmaGap < 10 && _rsiNeutral) _warmupN += (_trueDemoWarmup ? 0 : 1); // genuine ambiguity
    // No penalty when RSI confirms EMA direction (_rsiAgreesWithEma) or when gap is wide
    _warmupN = _trueDemoWarmup ? Math.max(1, Math.min(2, _warmupN))
                               : Math.max(2, Math.min(5, _warmupN));
    S._newCandlesSinceRestore  = 0;
    S._warmupCandlesRequired   = _warmupN;
    addLog('fno','⏳ Demo warmup: CONT entries blocked for first '+_warmupN+' new candles'
      +' (RSI:'+(Math.round(_restoreRsi||50))+' EMAg:'+_restoreEmaGap.toFixed(1)+'pts → N='+_warmupN+')'
      +(_trueDemoWarmup ? ' [TRUE DEMO FAST PROFILE]' : ''));
    // Show warmup progress bar immediately
    var _wCellR = document.getElementById('demo-warmup-cell');
    var _wBarR  = document.getElementById('demo-warmup-bar');
    var _wLblR  = document.getElementById('demo-warmup-label');
    var _wHintR = document.getElementById('demo-warmup-hint');
    if(_wCellR) _wCellR.style.display = '';
    if(_wBarR)  _wBarR.style.width    = '0%';
    if(_wLblR)  _wLblR.textContent    = '0 / '+_warmupN+' candles';
    if(_wHintR) _wHintR.textContent   = 'RSI:'+(Math.round(_restoreRsi||50))+' EMAg:'+_restoreEmaGap.toFixed(1)+'pts — waiting '+_warmupN+' fresh candles to trust indicators';
    // Initialize option symbols for restored session
    updateFnoContract(S.demoP);
    // Refresh journal display if tab is open
    if(document.getElementById('jpane-trades')){
      renderJournal();
    }
    return true;
  } catch(e){
    return false;
  }
}

function getTestingLabProfile(){
  var behavior = (typeof getActiveTestingLabBehavior === 'function') ? getActiveTestingLabBehavior() : null;
  switch(behavior){
    case 'TREND_DAY': return { behavior: behavior, driftBias: 0.22, volMult: 0.90, meanRevert: 0.01, fakeBreakProb: 0.04 };
    case 'GAP_TREND_DAY': return { behavior: behavior, driftBias: 0.28, volMult: 1.10, meanRevert: 0.01, fakeBreakProb: 0.05 };
    case 'SIDEWAYS_DAY': return { behavior: behavior, driftBias: 0.00, volMult: 0.75, meanRevert: 0.08, fakeBreakProb: 0.06 };
    case 'FAKE_BREAKOUT_DAY': return { behavior: behavior, driftBias: 0.05, volMult: 1.05, meanRevert: 0.10, fakeBreakProb: 0.20 };
    case 'VOLATILE_EXPIRY_DAY': return { behavior: behavior, driftBias: 0.08, volMult: 1.60, meanRevert: 0.05, fakeBreakProb: 0.14 };
    case 'COOLING': return { behavior: behavior, driftBias: 0.00, volMult: 0.85, meanRevert: 0.06, fakeBreakProb: 0.03 };
    default: return { behavior: null, driftBias: 0.00, volMult: 1.00, meanRevert: 0.03, fakeBreakProb: 0.05 };
  }
}

function seedDemoCandles(){
  // Used in two cases:
  //   1. Pure demo/simulation mode — always
  //   2. Paper/live mode when historical API fails — fallback
  if(S.mode !== 'fno') return;

  // Try to restore saved candles from today's session first
  // If successful, skip generation entirely
  if(restoreDemoCandles()) return;

  var idxCfg  = IDX[S.index] || IDX.NIFTY;
  var base    = (S.ltp > idxCfg.base * 0.5) ? S.ltp : idxCfg.base;
  var profile = getTestingLabProfile();
  var maxMove = base * 0.003 * profile.volMult;
  var price   = base;
  var anchor  = base;
  var dir     = Math.random() > 0.5 ? 1 : -1;

  var seedCandles = [];

  // Generate 25 synthetic 5-min candles silently
  for(var c=0; c<25; c++){
    var open   = price;
    var high   = price;
    var low    = price;
    var close  = price;
    var volume = 0;

    // Simulate 100 ticks per candle (same logic as simPrice)
    for(var ti=0; ti<100; ti++){
      var noise = (Math.random() - 0.5) * maxMove;
      var drift = dir * profile.driftBias * maxMove;
      var revert = (anchor - price) * profile.meanRevert;
      if(profile.behavior === 'FAKE_BREAKOUT_DAY' && Math.random() < profile.fakeBreakProb){
        noise += (Math.random() > 0.5 ? 1 : -1) * maxMove * 1.8;
        revert += (anchor - price) * 0.12;
      }
      if(profile.behavior === 'GAP_TREND_DAY' && c < 3){
        drift *= 1.6;
      }
      price = price + noise + drift + revert;
      price = Math.max(base*0.92, Math.min(base*1.08, price));
      if(price > high) high = price;
      if(price < low)  low  = price;
      close  = price;
      volume += Math.floor((Math.random()*500000+200000) * profile.volMult);
    }

    seedCandles.push({
      o: +open.toFixed(2),
      h: +high.toFixed(2),
      l: +low.toFixed(2),
      c: +close.toFixed(2),
      v: volume,
      t: Date.now() - (25-c)*300000,
      historical: true
    });
  }

  S.candles         = seedCandles;
  S.candleCur       = null;
  S.candleTickCount = 0;
  S.demoBase        = base;
  S.demoP           = price;

  // Rebuild VWAP cache from seed candles
  rebuildIntradayVwap(S.candles);

  // Save immediately so first refresh already has something to restore
  saveDemoCandles();

  addLog('fno','🎲 Demo seed: 25 synthetic candles generated | New candle every 30s');
  addLog('fno','   RSI(9)✓ EMA9/20✓ BB(20,2)✓ — day-type ready in ~6 min');
  updateFnoStatusBadge('DEMO SEED READY — candle every 30s','ibuy');
  t('fno-data-status','🎲 25 seed candles | Live candles building every 30s...');
  // Fresh seed: also start warmup counter from 0.
  // In true demo, keep this intentionally short so scenario testing is not blocked.
  S._newCandlesSinceRestore  = 0;
  S._warmupCandlesRequired   = isTrueDemoMode() ? 1 : 3;
}
// VWAP engine — moved to vwap.js