// GROWW ALGO — Price Feed & Tick Loop
// REST-based price fetching, adaptive runtime timers, simulated pricing.
// Depends on: utils.js (fetchWithTimeout, isBacktestReplayActive, getIST, sanitiseCandle),
//             vwap.js (rebuildIntradayVwap), feed-client.js (GrowwFeedClient),
//             option-chain.js (resolveOptionTradingSymbols), config.js (S, IDX)

function getAdaptiveRuntimeProfile(){
  var dt = S.dayType || 'UNKNOWN';
  var conf = +S.dayConf || 0;
  var priceMs = 3000, engineMs = 5000, candleMs = 60000;

  if(dt === 'VOLATILE_EXPIRY_DAY'){
    priceMs = 1500; engineMs = 2500;
  } else if(dt === 'TREND_DAY' || dt === 'GAP_TREND_DAY'){
    priceMs = 2000; engineMs = 3000;
  } else if(dt === 'SIDEWAYS_DAY' || dt === 'FAKE_BREAKOUT_DAY'){
    priceMs = 3500; engineMs = 5500;
  }

  if(conf < 35){
    priceMs = Math.max(priceMs, 2500);
    engineMs = Math.max(engineMs, 4000);
  }

  return {
    priceMs: priceMs,
    engineMs: engineMs,
    candleMs: candleMs,
    key: [dt, conf >= 60 ? 'H' : conf >= 35 ? 'M' : 'L', priceMs, engineMs, candleMs].join('|')
  };
}

function ensureAdaptiveRuntimeTimers(force){
  if(!S.running) return;
  var prof = getAdaptiveRuntimeProfile();
  if(!force && S._runtimeProfileKey === prof.key) return;
  S._runtimeProfileKey = prof.key;

  if(S.tickInt) clearInterval(S.tickInt);
  if(S.heldQuoteInt) clearInterval(S.heldQuoteInt);
  S.tickInt = setInterval(fetchPrice, prof.priceMs);
  S.heldQuoteInt = setInterval(function(){ fetchHeldOptionQuote(false); }, prof.priceMs);

  if(typeof window.engTick === 'function'){
    if(S.engInt) clearInterval(S.engInt);
    S.engInt = setInterval(window.engTick, prof.engineMs);
  }
}
function startFeed(){
  if(isBacktestReplayActive()) return;
  if(S.tickInt) clearInterval(S.tickInt);
  if(S.heldQuoteInt) clearInterval(S.heldQuoteInt);
  // Start WebSocket feed (real token only — demo uses REST/sim)
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(hasRealToken) GrowwFeedClient.start();
  // Delay first REST fetch by 2s when using real token, giving WebSocket
  // time to connect first and avoid a stale pre-market REST tick racing the WS.
  // Demo/sim mode starts immediately as usual.
  if(hasRealToken){
    setTimeout(fetchPrice, 2000);
  } else {
    fetchPrice();
  }
  var prof = getAdaptiveRuntimeProfile();
  S._runtimeProfileKey = prof.key;
  S.tickInt = setInterval(fetchPrice, prof.priceMs);
  // Separate fetch loop for the actual held contract when ATM drifts to a new strike.
  // This keeps live MTM / exit logic tied to the contract we own, not the newly tracked ATM.
  S.heldQuoteInt = setInterval(function(){ fetchHeldOptionQuote(false); }, prof.priceMs);

  // Periodic today-candle refresh for real-token sessions.
  // Uses fetchTodayCandles() which MERGES new candles without wiping existing ones.
  // Fires every 60 seconds until 20 live candles exist, then stops.
  // First fire is immediate (1s delay) so pre-market connects get today's
  // candles as soon as market opens at 9:15 AM without waiting 5 minutes.
  if(S._candleRefreshInt) clearInterval(S._candleRefreshInt);
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(hasRealToken && S.mode === 'fno'){
    S._candleRefreshInt = setInterval(function(){
      var realLive = S.candles.filter(function(c){return !c.historical;});
  var liveC = realLive.length > 0 ? realLive
    : S.candles.filter(function(c){return !c.historical || c.pseudoLive;});
      if(liveC.length >= 20){
        clearInterval(S._candleRefreshInt);
        S._candleRefreshInt = null;
        return;
      }
      var istNow = new Date(Date.now() + 5.5*60*60000);
      var mins   = istNow.getUTCHours()*60 + istNow.getUTCMinutes();
      if(mins < 555 || mins > 930) return;  // only during market hours
      fetchTodayCandles(S.index);
    }, prof.candleMs); // adaptive candle refresh cadence
  }
}

// ── Fetch today's closed candles and MERGE into S.candles ────────────────
// Unlike loadHistoricalCandles, this does NOT reset S.candles.
// It fetches from 9:15 AM to now, deduplicates by slot key, and appends
// any candles not already present. Safe to call repeatedly.
// Used by the periodic refresh so pre-market connects get today's data
// as soon as the first candle closes at 9:20 AM.
async function fetchTodayCandles(idx){
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(!hasRealToken || S.mode !== 'fno') return;
  try{
    var cfg    = IDX[idx] || IDX.NIFTY;
    var exch   = cfg.exch;
    var IST_OFFSET = 5.5*60*60000;
    var istNow = new Date(Date.now() + IST_OFFSET);
    var hh     = istNow.getUTCHours();
    var mm     = istNow.getUTCMinutes();

    function fmtD(d, h, m){
      return d.getUTCFullYear()+'-'+
             String(d.getUTCMonth()+1).padStart(2,'0')+'-'+
             String(d.getUTCDate()).padStart(2,'0')+' '+
             String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':00';
    }

    var startTime = fmtD(istNow, 9, 15);
    // endTime must be at least 5 min after startTime — Groww rejects zero-width ranges.
    // At exactly 9:15 AM hh=9,mm=15 → start===end → 400. Use current minute +5 minimum.
    var endHh = hh, endMm = mm;
    if(hh * 60 + mm <= 9 * 60 + 15) { endHh = 9; endMm = 20; }
    var endTime = fmtD(istNow, endHh, endMm);

    var params = [
      'exchange='+exch, 'segment=CASH', 'trading_symbol='+idx,
      'start_time='+encodeURIComponent(startTime),
      'end_time='+encodeURIComponent(endTime),
      'interval_in_minutes=5'
    ].join('&');

    var resp = await fetchWithTimeout('/api/v1/historical/candle/range?'+params,{
      headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}
    }, 20000);
    if(!resp.ok) return;

    var data    = await resp.json();
    var candles = data.payload && data.payload.candles;
    if(!candles || !candles.length) return;

    candles.sort(function(a,b){return a[0]-b[0];});

    // Strip partial last candle (not yet closed)
    var nowEpoch = Math.floor(Date.now()/1000);
    if(candles.length && candles[candles.length-1][0]+300 > nowEpoch){
      candles = candles.slice(0,-1);
    }
    if(!candles.length) return;

    // Build set of existing slot keys to avoid duplicates
    var existingSlots = {};
    S.candles.forEach(function(c){ if(c.slot) existingSlots[c.slot] = true; });

    var added = 0;
    candles.forEach(function(c){
      var candleIST = new Date((c[0]+19800)*1000);
      var slotMin   = Math.floor(candleIST.getUTCMinutes()/5)*5;
      var slotKey   = candleIST.getUTCHours()*60 + slotMin;
      if(existingSlots[slotKey]) return; // already have this candle
      S.candles.push({
        o:+c[1], h:+c[2], l:+c[3], c:+c[4],
        v:+c[5]||400000,
        t:c[0]*1000,
        slot:slotKey,
        historical:false  // today's data — included in VWAP and day-type
      });
      existingSlots[slotKey] = true;
      added++;
    });

    if(added > 0){
      // Keep candles sorted by time
      S.candles.sort(function(a,b){return a.t - b.t;});
      
      // Rebuild VWAP cache after bulk merge
      rebuildIntradayVwap(S.candles);
      
      var liveNow = S.candles.filter(function(c){return !c.historical;}).length;
      addLog('fno','📅 Today: +'+added+' candle'+(added>1?'s':'')+' fetched → '+liveNow+' live total');
      t('fno-data-status','✅ '+liveNow+' live candles today | Day-type '+(liveNow>=6?'ready':'needs '+(6-liveNow)+' more'));
      
      // 4-PHASE WARMUP: Update state with new live candle count
      if(typeof FourPhaseWarmup !== 'undefined'){
        FourPhaseWarmup.updateWarmupState(liveNow);
      }
    }
  } catch(e){
    // Silent fail — live candles will build naturally
  }
}

function stopFeed(){
  if(S.tickInt) clearInterval(S.tickInt);
  if(S.heldQuoteInt){ clearInterval(S.heldQuoteInt); S.heldQuoteInt = null; }
  if(S._candleRefreshInt){ clearInterval(S._candleRefreshInt); S._candleRefreshInt = null; }
  GrowwFeedClient.stop();
}

// Fix #12: in-flight guard — prevents concurrent fetchPrice calls stacking up
// when a slow API response takes longer than the 3s tick interval
var _fetchInFlight = false;

async function fetchPrice(){
  // Fix #12: skip this tick if previous fetch is still running
  if(_fetchInFlight) return;
  _fetchInFlight = true;
  try{
    await _fetchPriceInner();
  } finally {
    _fetchInFlight = false;
  }
}

async function _fetchPriceInner(){
  if(isBacktestReplayActive()) return;
  // PAPER TRADING MODE:
  //   isDemo=true  AND  token='DEMO' (no real token) → random walk simulation
  //   isDemo=true  AND  token=real Groww token       → real prices, no real orders
  // LIVE TRADING MODE:
  //   isDemo=false AND  token=real Groww token       → real prices, real orders
  var hasRealToken = S.token && S.token !== 'DEMO';
  if(S.isDemo && !hasRealToken){ await simPrice(); return; }  // pure simulation
  // WebSocket feed active — ticks arrive via GrowwFeedClient, skip REST for index+FNO
  if(hasRealToken && GrowwFeedClient.isConnected()){
    // Still run fetchHeldOptionQuote for SL/target monitoring of live position
    // (belt-and-suspenders — WS ticks also update held quote via _onMessage)
    return;
  }
  if(S.mode==='fno'){
    await fetchFnoPrice(); return;
  }
  try{
    var r=await fetchWithTimeout('/api/v1/live-data/ltp?segment=CASH&exchange_symbols='+encodeURIComponent('NSE_'+S.sym),{
      headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}
    }, 10000);
    if(!r.ok)throw new Error('HTTP '+r.status);
    var d=await r.json();
    var key='NSE_'+S.sym, payload=d.payload&&d.payload[key];
    var livePrice=(typeof payload==='number')?payload:(payload&&(payload.ltp||payload.close));
    if(livePrice){
      // Fix #8: ghost price filter — uses S._lastLiveLtp same as FNO path.
      // Skipped when _lastLiveLtp is 0 (first tick after switch/load) so no false rejections.
      var cashMove = S._lastLiveLtp > 0
        ? Math.abs(+livePrice - S._lastLiveLtp) / S._lastLiveLtp * 100
        : 0;
      if(S._lastLiveLtp > 0 && cashMove > 2.0){
        addLog('warn','⚠ CASH ghost price rejected: ₹'+livePrice.toFixed(0)+
               ' vs last live ₹'+S._lastLiveLtp.toFixed(0)+' ('+cashMove.toFixed(1)+'% move)');
        return;
      }
      S._lastLiveLtp = +livePrice;
      updatePrice(+livePrice,{open:S.open||+livePrice,high:S.high||+livePrice,low:S.low||+livePrice,prev_close:S.prev||+livePrice});
    }
    else await simPrice();
  }catch(e){await simPrice();}
}

async function fetchFnoPrice(){
  if(isBacktestReplayActive()) return;
  var idx    = S.index;
  var cfg    = IDX[idx] || IDX.NIFTY;
  var exch   = cfg.exch;
  var spotSym= exch+'_'+idx;
  // Snapshot the index at fetch-start. If the user switches index while this async
  // fetch is in flight (e.g. auto-switch or manual chip click), the response will
  // contain prices for the OLD index. We check this snapshot before updating any
  // state that drives the ghost filter or price display.
  var fetchStartIndex = idx;

  // ── Step 1: Fetch index LTP (real-time last traded price) ────
  try{
    var url = '/api/v1/live-data/ltp?segment=CASH&exchange_symbols='+spotSym;
    var r   = await fetchWithTimeout(url,{headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}}, 10000);
    if(!r.ok) throw new Error('Index HTTP '+r.status);
    var d   = await r.json();
    var payload = d.payload && d.payload[spotSym];
    var livePrice = (typeof payload === 'number') ? payload
                  : payload && (payload.ltp || payload.close || payload.last_price || payload.price);
    if(livePrice){
      // Stale-response guard: if the index changed while this fetch was in-flight,
      // discard the response entirely. Applying a NIFTY price to a BANKNIFTY session
      // (or vice-versa) would corrupt _lastLiveLtp and cause all subsequent ticks to
      // be rejected by the ghost filter as "impossible moves".
      if(S.index !== fetchStartIndex){
        return; // index switched mid-flight — discard silently
      }

      // Ghost price sanity check — rejects impossible single-3s-tick moves (API glitches).
      //
      // S._lastLiveLtp is the baseline — it is ONLY updated when a live API tick is
      // accepted here. It is NEVER written by seed/candle loading code, so overnight gaps
      // and auto-index switches never cause false rejections:
      //   - On first tick after any index switch: S._lastLiveLtp was reset to 0 → check skipped
      //   - On first tick after historical load: same — S._lastLiveLtp still 0 → check skipped
      //   - From second tick onwards: 2% filter enforced against last confirmed live price
      var priceMove = S._lastLiveLtp > 5000
        ? Math.abs(+livePrice - S._lastLiveLtp) / S._lastLiveLtp * 100
        : 0;
      if(S._lastLiveLtp > 5000 && priceMove > 2.0){
        addLog('warn','⚠ Ghost price rejected: ₹'+livePrice.toFixed(0)+
               ' vs last live ₹'+S._lastLiveLtp.toFixed(0)+' ('+priceMove.toFixed(1)+'% move — impossible tick)');
        return; // skip this tick entirely
      }
      S._lastLiveLtp = +livePrice; // update live baseline with this confirmed tick
      // Use S.open/S.high/S.low/S.prev which are populated by the OHLC fetch above (step 1b).
      // The LTP payload for index symbols is a plain number — no OHLC fields are embedded.
      updatePrice(+livePrice, {
        open:       S.open  || +livePrice,
        high:       S.high  || +livePrice,
        low:        S.low   || +livePrice,
        prev_close: S.prev  || +livePrice
      });
      updateFnoContract(S.ltp);

      // Seed candles NOW using real live price — accurate EMA/RSI base
      // _needsSeed is set when historical API fails or in pure demo mode
      // S.ltp is now set to real NIFTY price so seed is at correct level
      if(S._needsSeed && S.ltp > 0){
        S._needsSeed = false;
        seedDemoCandles();
        addLog('fno','🎲 Seed candles generated at real NIFTY price ₹'+S.ltp.toFixed(0));
      }
    } else {
      if(!S._ltpLoggedOnce){
        S._ltpLoggedOnce = true;
        addLog('warn','⚠ LTP field not found. Raw: '+JSON.stringify(payload).slice(0,120));
      }
      await simPrice();
      return; // C3 fix: do not fall through to OHLC/option fetch after LTP failure
    }
  }catch(e){
    addLog('warn','⚠ Index price fetch failed: '+e.message);
    await simPrice();
    return; // C3 fix: do not fall through to OHLC/option fetch after index price failure
  }

  // ── Step 1b: Fetch OHLC for today's intraday open/high/low and prev close ──
  // The LTP endpoint returns only the last traded price as a plain number — no OHLC fields.
  // The OHLC endpoint returns the full day bar:
  //   open  = today's opening price
  //   high  = today's intraday high so far
  //   low   = today's intraday low so far
  //   close = PREVIOUS day's closing price (the "reference close" for NSE indices)
  //   volume = NOT returned for NSE/BSE index symbols (only for individual stocks)
  //
  // We update S.open / S.high / S.low / S.prev from this so the price panel
  // displays real intraday range instead of staying blank (0) all session.
  // Note: Fix #9 (real volume) is effectively a no-op for index OHLC since the
  // API does not return a volume field for index symbols. Synthetic volume is used.
  if(S.index !== fetchStartIndex) return; // stale — index switched mid-flight
  try{
    var ourl = '/api/v1/live-data/ohlc?segment=CASH&exchange_symbols='+spotSym;
    var or2  = await fetchWithTimeout(ourl,{headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}}, 10000);
    if(or2.ok){
      var od2 = await or2.json();
      var op2 = od2.payload && od2.payload[spotSym];
      if(op2 && S.index === fetchStartIndex){ // re-check after await
        // Populate intraday OHLC on S so the price display bar shows real values
        if(op2.open)  S.open = +op2.open;
        if(op2.high)  S.high = +op2.high;
        if(op2.low)   S.low  = +op2.low;
        // "close" in OHLC for index = previous session's close (used as reference/prev_close)
        if(op2.close) S.prev = +op2.close;
      }
    }
  }catch(e){
    // OHLC fetch failed — open/high/low/prev will remain at last known values
  }

  // ── Step 2: Fetch CE and PE option premiums (FNO segment) ────
  // Runs independently — index fetch failure does not block this
  if(S.index !== fetchStartIndex) return; // stale — index switched mid-flight
  if(!S.fnoStrike || !S.fnoExpiryDate){
    return;
  }
  if(!S.fnoCeSym || !S.fnoPeSym){
    try{
      await resolveOptionTradingSymbols(S.index, S.fnoStrike, false);
    }catch(e){
      logContractDiscoveryFailure('⚠ Option-chain resolve failed: '+e.message);
      return;
    }
  }
  try{
    // Groww docs confirm get_ltp supports FNO segment via exchange_symbols format:
    // NSE_NIFTY2640922600CE (exchange_NSE + _ + trading_symbol)
    // Fetch CE and PE in a single call (up to 50 symbols supported).
    var oSym = exch+'_'+S.fnoCeSym+','+exch+'_'+S.fnoPeSym;
    var ltpUrl = '/api/v1/live-data/ltp?segment=FNO&exchange_symbols='+oSym;
    var hdr = {headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}};
    var ltpResp = await fetchWithTimeout(ltpUrl, hdr, 10000);

    var ceLtp, peLtp, ce, pe;
    if(ltpResp.ok){
      var ltpData = await ltpResp.json();
      var ltpPayload = ltpData && ltpData.payload;
      // LTP API returns payload keyed by exchange_symbol e.g. NSE_NIFTY2640922600CE
      var ceVal = ltpPayload && (ltpPayload[exch+'_'+S.fnoCeSym] || ltpPayload[S.fnoCeSym]);
      var peVal = ltpPayload && (ltpPayload[exch+'_'+S.fnoPeSym] || ltpPayload[S.fnoPeSym]);
      ceLtp = (typeof ceVal==='number') ? ceVal : (ceVal && (ceVal.ltp||ceVal.last_price||ceVal.close));
      peLtp = (typeof peVal==='number') ? peVal : (peVal && (peVal.ltp||peVal.last_price||peVal.close));
      ce = ceLtp ? { ltp: +ceLtp, bid: null, ask: null } : null;
      pe = peLtp ? { ltp: +peLtp, bid: null, ask: null } : null;
    } else {
      // LTP failed — try get_quote for each symbol (richer response, one at a time)
      addLog('warn','⚠ Option LTP HTTP '+ltpResp.status+' — falling back to get_quote | '+S.fnoCeSym);
      async function tryQuote(sym){
        var r = await fetchWithTimeout('/api/v1/live-data/quote?exchange='+exch+'&segment=FNO&trading_symbol='+sym, hdr, 10000);
        if(!r.ok) return null;
        var d = await r.json();
        var p = d && d.payload;
        if(!p) return null;
        var ltp = p.last_price || p.ltp || p.close || null;
        return ltp ? { ltp: +ltp, bid: p.bid_price||null, ask: p.offer_price||null } : null;
      }
      var qResults = await Promise.all([tryQuote(S.fnoCeSym), tryQuote(S.fnoPeSym)]);
      ce = qResults[0]; pe = qResults[1];
      ceLtp = ce && ce.ltp;
      peLtp = pe && pe.ltp;
    }
    // C2 fix: re-check stale index after all async option fetches complete
    if(S.index !== fetchStartIndex) return;
    if(ceLtp){
      // v69.3: option ghost filter — parity with WS path.
      if(isGhostOptionTick(S.fnoCeLtp, +ceLtp, 'CE ' + S.fnoCeSym)){
        ceLtp = 0; // mark as rejected so downstream blocks are skipped
      }
    }
    if(ceLtp){
      S._ceFetchCount++;
      var ceMoved = (+ceLtp !== S._ceLastLtp);
      if(ceMoved || S._ceLastLtp === 0){ S._ceLastLtp=+ceLtp; }
      S._ceTickWindow.push(ceMoved ? 1 : 0);
      if(S._ceTickWindow.length > 10) S._ceTickWindow.shift();
      S._ceTicks = S._ceTickWindow.reduce(function(a,b){ return a+b; }, 0);
      S.fnoCeLtp=+ceLtp; t('fno-ce-ltp','₹'+S.fnoCeLtp.toFixed(2));
      // Capture bid/ask if the payload object carries them
      if(ce && typeof ce === 'object'){
        if(ce.bid !== null) S.fnoCeBid = +ce.bid;
        if(ce.ask !== null) S.fnoCeAsk = +ce.ask;
      }
      // Snapshot last-seen premium continuously (signal logic will read this just before execFnoOrd)
      S._ceLastSeenPremium = S.fnoCeLtp;
      // Collect rolling premium sample for option ATR sizing
      S._cePremSamples.push(S.fnoCeLtp);
      if(S._cePremSamples.length > S._premSampleMax) S._cePremSamples.shift();
      if(S.fnoPos && S.fnoPos.entrySym === S.fnoCeSym){
        updateHeldQuoteFromPayload(S.fnoCeSym, ce);
        if(S.fnoLockedLtp <= 0){
          S.fnoLockedLtp = S.fnoCeLtp;
          S.fnoLockedBid = S.fnoCeBid || 0;
          S.fnoLockedAsk = S.fnoCeAsk || 0;
          S.fnoPos.lastKnownPremium = S.fnoCeLtp;
        }
      }
    }
    if(peLtp){
      // v69.3: option ghost filter — parity with WS path.
      if(isGhostOptionTick(S.fnoPeLtp, +peLtp, 'PE ' + S.fnoPeSym)){
        peLtp = 0;
      }
    }
    if(peLtp){
      S._peFetchCount++;
      var peMoved = (+peLtp !== S._peLastLtp);
      if(peMoved || S._peLastLtp === 0){ S._peLastLtp=+peLtp; }
      S._peTickWindow.push(peMoved ? 1 : 0);
      if(S._peTickWindow.length > 10) S._peTickWindow.shift();
      S._peTicks = S._peTickWindow.reduce(function(a,b){ return a+b; }, 0);
      S.fnoPeLtp=+peLtp; t('fno-pe-ltp','₹'+S.fnoPeLtp.toFixed(2));
      // Capture bid/ask if the payload object carries them
      if(pe && typeof pe === 'object'){
        if(pe.bid !== null) S.fnoPeBid = +pe.bid;
        if(pe.ask !== null) S.fnoPeAsk = +pe.ask;
      }
      // Snapshot last-seen premium continuously
      S._peLastSeenPremium = S.fnoPeLtp;
      // Collect rolling premium sample for option ATR sizing
      S._pePremSamples.push(S.fnoPeLtp);
      if(S._pePremSamples.length > S._premSampleMax) S._pePremSamples.shift();
      if(S.fnoPos && S.fnoPos.entrySym === S.fnoPeSym){
        updateHeldQuoteFromPayload(S.fnoPeSym, pe);
        if(S.fnoLockedLtp <= 0){
          S.fnoLockedLtp = S.fnoPeLtp;
          S.fnoLockedBid = S.fnoPeBid || 0;
          S.fnoLockedAsk = S.fnoPeAsk || 0;
          S.fnoPos.lastKnownPremium = S.fnoPeLtp;
        }
      }
    }
  }catch(e){
    addLog('warn','⚠ Option price fetch failed: '+e.message);
  }

  // If the live position is on an older strike while ATM tracking has moved on,
  // fetch the held contract separately so MTM/SL logic stays anchored to reality.
  await fetchHeldOptionQuote(false);
}

