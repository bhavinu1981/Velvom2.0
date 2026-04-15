// GROWW ALGO — VWAP Engine
// Cached intraday VWAP using today's non-historical candles only.
// O(1) incremental append on candle close, O(n) rebuild on bulk load.
// Depends on: S (global state), config.js

function ensureVwapState(){
  if(!S.vwapState){
    S.vwapState = {
      candleCount: 0,
      lastTs: 0,
      tvp: 0,
      tv: 0,
      value: null
    };
  }
  return S.vwapState;
}

function resetVwapState(){
  S.vwapState = {
    candleCount: 0,
    lastTs: 0,
    tvp: 0,
    tv: 0,
    value: null
  };
}

function rebuildIntradayVwap(candles){
  var st = ensureVwapState();
  st.candleCount = 0;
  st.lastTs = 0;
  st.tvp = 0;
  st.tv = 0;
  st.value = null;

  if(!candles || !candles.length) return null;

  for(var i = 0; i < candles.length; i++){
    var c = candles[i];
    if(!c || c.historical) continue;

    var h = +c.h, l = +c.l, close = +c.c, vol = +c.v;
    if(!isFinite(h) || !isFinite(l) || !isFinite(close) || !isFinite(vol) || vol <= 0) continue;
    if(h < 10000 || l < 10000 || close < 10000) continue;

    var tp = (h + l + close) / 3;
    st.tvp += tp * vol;
    st.tv += vol;
    st.candleCount++;
    st.lastTs = +c.t || st.lastTs;
  }

  st.value = st.tv > 0 ? +(st.tvp / st.tv).toFixed(2) : null;
  return st.value;
}

function appendIntradayVwap(candle){
  var st = ensureVwapState();
  if(!candle || candle.historical) return st.value;

  var ts = +candle.t || 0;
  if(ts && ts <= st.lastTs) return st.value;

  var h = +candle.h, l = +candle.l, close = +candle.c, vol = +candle.v;
  if(!isFinite(h) || !isFinite(l) || !isFinite(close) || !isFinite(vol) || vol <= 0) return st.value;
  if(h < 10000 || l < 10000 || close < 10000) return st.value;

  var tp = (h + l + close) / 3;
  st.tvp += tp * vol;
  st.tv += vol;
  st.candleCount++;
  st.lastTs = ts || st.lastTs;
  st.value = st.tv > 0 ? +(st.tvp / st.tv).toFixed(2) : null;
  return st.value;
}

function getIntradayVwap(){
  return S.vwapState ? S.vwapState.value : null;
}

// Backward-compatible public helper — used by ui.js (computeFnoSig, renderFnoInds)
function vwapIntraday(candles){
  var cached = getIntradayVwap();
  if(cached != null) return cached;
  return rebuildIntradayVwap(candles);
}
