// GROWW ALGO — Option Chain & Symbol Resolution
// Self-contained module for discovering CE/PE trading symbols from Groww's option chain API.
// Depends on: utils.js (getExpiryForIndex, getIST, fetchWithTimeout, buildOptionSymbol → moved here),
//             config.js (S, IDX), GrowwFeedClient (for subscription updates)

function buildOptionSymbol(idx, isoExpiry, strike, optType){
  if(!idx || !isoExpiry || !strike || !optType) return '';
  var parts = isoExpiry.split('-');
  if(parts.length < 3) return '';
  var yy    = parts[0].slice(2);
  var mm    = parseInt(parts[1], 10);
  var dd    = parts[2];
  var cfg   = IDX[idx] || IDX.NIFTY;
  if(cfg.weekly){
    var weekCodes = ['1','2','3','4','5','6','7','8','9','O','N','D'];
    var mCode = weekCodes[mm - 1] || String(mm);
    return idx + yy + mCode + dd + strike + optType;
  } else {
    var mon3 = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][mm-1] || 'APR';
    return idx + yy + mon3 + strike + optType;
  }
}

function getFnoChainCacheKey(idx, expiryDate){
  return idx+'|'+expiryDate;
}

function getFnoExpiryCandidates(idx, primaryIso, liveExpiries){
  var cfg = IDX[idx] || IDX.NIFTY;
  var primary = primaryIso || S.fnoExpiryDate || (getExpiryForIndex(idx).iso);
  var out = [];

  function pushIso(iso){ if(!iso || out.indexOf(iso)>=0) return; out.push(iso); }
  function formatIso(d){ return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0'); }
  function parseIso(iso){ if(!iso) return null; var d=new Date(iso+'T00:00:00Z'); return isNaN(d.getTime())?null:d; }

  function nextConfiguredExpiryFrom(baseDate){
    var d = new Date(baseDate); d.setUTCDate(d.getUTCDate()+1);
    if(cfg.weekly){ while(d.getUTCDay()!==cfg.expiry_day) d.setUTCDate(d.getUTCDate()+1); return d; }
    var month=d.getUTCMonth(), year=d.getUTCFullYear();
    var last=new Date(Date.UTC(year,month+1,0));
    while(last.getUTCDay()!==cfg.expiry_day) last.setUTCDate(last.getUTCDate()-1);
    if(last<d){ last=new Date(Date.UTC(year,month+2,0)); while(last.getUTCDay()!==cfg.expiry_day) last.setUTCDate(last.getUTCDate()-1); }
    return last;
  }

  function monthlyExpiryFrom(baseDate){
    var year=baseDate.getUTCFullYear(), month=baseDate.getUTCMonth();
    var last=new Date(Date.UTC(year,month+1,0));
    while(last.getUTCDay()!==cfg.expiry_day) last.setUTCDate(last.getUTCDate()-1);
    if(last<baseDate){ last=new Date(Date.UTC(year,month+2,0)); while(last.getUTCDay()!==cfg.expiry_day) last.setUTCDate(last.getUTCDate()-1); }
    return last;
  }

  pushIso(primary);
  try{
    var base = parseIso(primary);
    if(base){
      var prevBase = new Date(base); prevBase.setUTCDate(prevBase.getUTCDate()-7);
      pushIso(formatIso(nextConfiguredExpiryFrom(prevBase)));
      var d = new Date(base);
      for(var wi=0;wi<4;wi++){ pushIso(formatIso(nextConfiguredExpiryFrom(d))); d=nextConfiguredExpiryFrom(d); }
      pushIso(formatIso(monthlyExpiryFrom(base)));
      var nm1=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+1,1)); pushIso(formatIso(monthlyExpiryFrom(nm1)));
      var nm2=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+2,1)); pushIso(formatIso(monthlyExpiryFrom(nm2)));
    }
  }catch(_){}
  try{ var defaultMeta=getExpiryForIndex(idx); if(defaultMeta&&defaultMeta.iso) pushIso(defaultMeta.iso); }catch(_){}
  if(Array.isArray(liveExpiries)&&liveExpiries.length){
    var p=parseIso(primary);
    var ordered=liveExpiries.slice().sort(function(a,b){ var da=parseIso(a),db=parseIso(b); var aa=da&&p?Math.abs(da-p):1e15; var bb=db&&p?Math.abs(db-p):1e15; return aa-bb; });
    for(var i=0;i<ordered.length;i++) pushIso(ordered[i]);
  }
  return out;
}

function extractOptionSymbolsFromChain(strikesMap, strike, cacheKey){
  if(!strikesMap || typeof strikesMap !== 'object') return false;
  var exact = strikesMap[String(strike)] || strikesMap[Number(strike)] || null;
  if(!exact){
    var available = Object.keys(strikesMap).map(function(k){return +k;}).filter(function(n){return isFinite(n);}).sort(function(a,b){return a-b;});
    if(!available.length) return false;
    var nearest = available.reduce(function(best,cur){ return Math.abs(cur-strike)<Math.abs(best-strike)?cur:best; }, available[0]);
    exact = strikesMap[String(nearest)] || strikesMap[nearest] || null;
    if(exact){
      S.fnoStrike = nearest;
      t('fno-strike','₹'+nearest.toLocaleString('en-IN'));
      addLog('fno','◈ ATM strike adjusted to nearest chain strike: '+nearest+' (requested '+strike+')');
    }
  }
  var ceSym = exact && exact.CE && exact.CE.trading_symbol;
  var peSym = exact && exact.PE && exact.PE.trading_symbol;
  if(!ceSym || !peSym) return false;
  S.fnoCeSym = ceSym; S.fnoPeSym = peSym;
  S._fnoChainResolvedKey = cacheKey+'|'+S.fnoStrike;
  t('fno-ce-sym', S.fnoCeSym); t('fno-pe-sym', S.fnoPeSym);
  addLog('fno','🔗 FNO symbols resolved from option chain: '+S.fnoCeSym+' / '+S.fnoPeSym);
  GrowwFeedClient.updateSubscriptions();
  return true;
}

function logContractDiscoveryFailure(msg){
  var nowTs = Date.now(), throttleMs = 5000;
  if(!S._fnoContractLogTs || (nowTs-S._fnoContractLogTs)>=throttleMs || S._fnoContractLogMsg!==msg){
    S._fnoContractLogTs = nowTs; S._fnoContractLogMsg = msg; addLog('warn', msg);
  }
}

var _expiryDiscoveryWarnTs = 0;
function logExpiryDiscoveryWarning(msg){
  var now = Date.now();
  if(now - _expiryDiscoveryWarnTs > 15000){ addLog('warn', msg); _expiryDiscoveryWarnTs = now; }
}

function getLocalFallbackExpiries(idx, primaryIso){
  return getFnoExpiryCandidates(idx, primaryIso || (getExpiryForIndex(idx).iso), []);
}

async function fetchFnoAvailableExpiries(idx, primaryIso, force){
  var cfg = IDX[idx] || IDX.NIFTY;
  var exch = cfg.exch || 'NSE';
  var cache = S._fnoExpiryListCache || (S._fnoExpiryListCache = {});
  var ttlMs = 15 * 60 * 1000;
  var blockedMap = S._fnoExpiryDiscoveryBlockedMap || (S._fnoExpiryDiscoveryBlockedMap = {});
  var blockedKey = idx + '|' + exch;
  var nowTs = Date.now();

  function ymKey(y,m){ return idx+'|'+y+'-'+String(m).padStart(2,'0'); }
  function parseIso(iso){ if(!iso) return null; var d=new Date(iso+'T00:00:00'); return isNaN(d.getTime())?null:d; }
  function monthStart(d,delta){ return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+delta,1)); }

  if(!force && blockedMap[blockedKey] && blockedMap[blockedKey] > nowTs) return getLocalFallbackExpiries(idx, primaryIso);

  var base = parseIso(primaryIso) || getIST();
  var monthsToFetch = [monthStart(base,0), monthStart(base,1), monthStart(base,2)];
  var out = [];

  var knownScopeBlocked = {NIFTY:1,BANKNIFTY:1,FINNIFTY:1,MIDCPNIFTY:1,SENSEX:1,BANKEX:1};
  if(!force && knownScopeBlocked[String(idx||'').toUpperCase()]) return getLocalFallbackExpiries(idx, primaryIso);

  for(var i=0;i<monthsToFetch.length;i++){
    var d=monthsToFetch[i], y=d.getUTCFullYear(), m=d.getUTCMonth()+1;
    var key=ymKey(y,m), cached=cache[key];
    if(!force && cached && (nowTs-cached.ts)<ttlMs && Array.isArray(cached.expiries)){
      for(var c=0;c<cached.expiries.length;c++) if(out.indexOf(cached.expiries[c])<0) out.push(cached.expiries[c]);
      continue;
    }
    var url='/api/v1/historical/expiries?exchange='+encodeURIComponent(exch)+'&underlying_symbol='+encodeURIComponent(idx)+'&year='+encodeURIComponent(y)+'&month='+encodeURIComponent(m);
    try{
      var r = await fetchWithTimeout(url,{headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}},10000);
      if(r.status===401||r.status===403){
        var blockMs = r.status===403 ? (10*60*1000) : (3*60*1000);
        blockedMap[blockedKey] = nowTs + blockMs;
        S._fnoExpiryDiscoveryLastStatus = r.status;
        logExpiryDiscoveryWarning(r.status===403
          ? '⚠ Expiry API (403 Forbidden) — using local NSE/BSE calendar fallback. No action needed.'
          : '⚠ Expiry API (401 Unauthorized) — token may be expired. Using local fallback.');
        return getLocalFallbackExpiries(idx, primaryIso);
      }
      if(!r.ok){ logExpiryDiscoveryWarning('⚠ Expiry list fetch failed: HTTP '+r.status+' ['+idx+' '+y+'-'+String(m).padStart(2,'0')+']'); continue; }
      var djson = await r.json();
      var payload = djson && djson.payload;
      var expiries = (payload && payload.expiries) || djson.expiries || [];
      expiries = Array.isArray(expiries) ? expiries.filter(Boolean) : [];
      cache[key] = {ts:nowTs, expiries:expiries};
      if(expiries.length) addLog('fno','📅 Live expiries '+idx+' '+y+'-'+String(m).padStart(2,'0')+' → '+expiries.slice(0,8).join(','));
      for(var e=0;e<expiries.length;e++) if(out.indexOf(expiries[e])<0) out.push(expiries[e]);
    }catch(err){
      logExpiryDiscoveryWarning('⚠ Expiry list fetch failed: '+err.message+' ['+idx+' '+y+'-'+String(m).padStart(2,'0')+']');
    }
  }
  out.sort();
  return out;
}

async function safeAsync(tag, fn){
  try{ return await fn(); }catch(e){
    var msg = e&&e.message?e.message:String(e);
    console.error('❌ '+tag+':', e);
    try{ addLog('err', '❌ '+tag+': '+msg); }catch(_){}
    return null;
  }
}

async function resolveOptionTradingSymbols(idx, strike, force){
  var cfg = IDX[idx] || IDX.NIFTY;
  var exch = cfg.exch || 'NSE';

  if(!force){
    var _istNow=getIST(), _dayOfWeek=_istNow.getUTCDay(), _istMins=_istNow.getUTCHours()*60+_istNow.getUTCMinutes();
    var _isWeekend=(_dayOfWeek===0||_dayOfWeek===6), _beforeOpen=_istMins<9*60, _afterClose=_istMins>=15*60+35;
    if(_isWeekend||_beforeOpen||_afterClose){
      var _backoffMs=_isWeekend?30*60*1000:2*60*1000;
      var _backoffKey='offmarket|'+idx;
      var _backoffMap=S._chainOffMarketBackoff||(S._chainOffMarketBackoff={});
      var _nowTs=Date.now();
      if(_backoffMap[_backoffKey]&&_backoffMap[_backoffKey]>_nowTs) throw new Error('Market closed / off-hours — chain resolve paused');
      _backoffMap[_backoffKey]=_nowTs+_backoffMs;
      var _why=_isWeekend?'Weekend':_beforeOpen?'Pre-market':'Post-market';
      logContractDiscoveryFailure('⏸ Option chain resolve skipped — '+_why+'. Retrying in '+(_backoffMs/60000)+'min.');
      throw new Error('Market closed / off-hours — chain resolve paused');
    }
  }

  var primaryExpiryDate = S.fnoExpiryDate || (getExpiryForIndex(idx).iso);
  var liveExpiries = [];
  try{ liveExpiries = await fetchFnoAvailableExpiries(idx, primaryExpiryDate, force); }catch(_){}

  var expiryCandidates = getFnoExpiryCandidates(idx, primaryExpiryDate, liveExpiries);
  addLog('fno','🗓 Expiry candidates ['+idx+']: '+expiryCandidates.join(', '));

  var nowTs=Date.now(), cache=S._fnoChainCache||(S._fnoChainCache={}), goodTtlMs=60*1000, emptyTtlMs=25*1000;
  var lastErr='', attempted=[];

  if(force){ expiryCandidates.forEach(function(exp){ var k=getFnoChainCacheKey(idx,exp); if(cache[k]&&cache[k].empty) delete cache[k]; }); }

  for(var i=0;i<expiryCandidates.length;i++){
    var expiryDate=expiryCandidates[i]; attempted.push(expiryDate);
    addLog('fno','🔁 Trying expiry: '+expiryDate);

    var cacheKey=getFnoChainCacheKey(idx,expiryDate), cached=cache[cacheKey];
    if(!force && cached){
      var ageMs=nowTs-cached.ts;
      if(cached.empty&&ageMs<emptyTtlMs){ logContractDiscoveryFailure('⚠ Option-chain still empty for '+idx+' '+expiryDate+' — using cooldown'); lastErr='Option chain empty'; continue; }
      if(!cached.empty&&ageMs<goodTtlMs&&extractOptionSymbolsFromChain(cached.strikes,strike,cacheKey)){ S.fnoExpiryDate=expiryDate; S._fnoChainLastFetchTs=cached.ts; S._fnoChainExpiryDate=expiryDate; return true; }
    }

    var url='/api/v1/option-chain/exchange/'+encodeURIComponent(exch)+'/underlying/'+encodeURIComponent(idx)+'?expiry_date='+encodeURIComponent(expiryDate);
    var r=await fetchWithTimeout(url,{headers:{'Authorization':'Bearer '+S.token,'X-API-VERSION':'1.0','Accept':'application/json'}},10000);
    if(!r.ok){
      if(r.status===500||r.status===503||r.status===502){
        cache[cacheKey]={ts:nowTs-(emptyTtlMs-8000),empty:true,strikes:{},serverError:r.status};
        lastErr='Option chain server error HTTP '+r.status; logContractDiscoveryFailure('⚠ Option chain HTTP '+r.status+' for '+idx+' '+expiryDate+' — retrying in ~8s');
      } else { lastErr='Option chain HTTP '+r.status+' ['+idx+' '+expiryDate+']'; }
      continue;
    }

    var d=await r.json(), payload=d&&d.payload, strikesMap=payload&&payload.strikes;
    if(!strikesMap||typeof strikesMap!=='object'){ lastErr='Option chain missing strikes'; continue; }

    var keys=Object.keys(strikesMap);
    addLog('fno','🔎 Chain debug | '+idx+' | exp:'+expiryDate+' | req:'+strike+' | keys:'+keys.length+(keys.length?' | sample:'+keys.slice(0,5).join(','):''));

    if(!keys.length){ cache[cacheKey]={ts:nowTs,empty:true,strikes:{}}; lastErr='Option chain empty'; logContractDiscoveryFailure('⚠ Option-chain empty for '+idx+' '+expiryDate); continue; }

    cache[cacheKey]={ts:nowTs,empty:false,strikes:strikesMap};
    S._fnoChainLastFetchTs=nowTs; S._fnoChainExpiryDate=expiryDate;
    if(extractOptionSymbolsFromChain(strikesMap,strike,cacheKey)){ S.fnoExpiryDate=expiryDate; return true; }
    lastErr='Option chain missing CE/PE trading_symbol';
  }

  // Local symbol fallback
  var _fbExpiry=attempted.length>0?attempted[0]:primaryExpiryDate;
  if(_fbExpiry&&strike){
    var _fbCe=buildOptionSymbol(idx,_fbExpiry,strike,'CE'), _fbPe=buildOptionSymbol(idx,_fbExpiry,strike,'PE');
    if(_fbCe&&_fbPe){
      S.fnoCeSym=_fbCe; S.fnoPeSym=_fbPe; S.fnoExpiryDate=_fbExpiry; S._fnoChainExpiryDate=_fbExpiry;
      t('fno-ce-sym',S.fnoCeSym+' (local)'); t('fno-pe-sym',S.fnoPeSym+' (local)');
      addLog('fno','🔧 Option symbols built locally (chain API empty): '+_fbCe+' / '+_fbPe+' | Expiry: '+_fbExpiry);
      return true;
    }
  }
  throw new Error((lastErr||'Contract discovery failed')+(attempted.length?' | tried: '+attempted.join(' → '):''));
}
