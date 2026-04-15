// GROWW ALGO — Utilities (pure helpers, no state dependencies)
// Loaded before all other modules. No DOM, no S.* writes.

// IST clock — system-timezone-agnostic. Uses fixed UTC+5:30 offset.
function getIST(){ return new Date(Date.now() + 19800000); }

function getISTDateKey(input){
  var d = input ? new Date(input) : new Date();
  var ist = new Date(d.getTime() + 19800000);
  return ist.getUTCFullYear()+'-'+String(ist.getUTCMonth()+1).padStart(2,'0')+'-'+String(ist.getUTCDate()).padStart(2,'0');
}

function istDateStr(){
  var ist = getIST();
  return ist.getUTCFullYear()+'-'+
    String(ist.getUTCMonth()+1).padStart(2,'0')+'-'+
    String(ist.getUTCDate()).padStart(2,'0');
}

function isBacktestReplayActive(){
  return (typeof BT !== 'undefined' && BT && !!BT.running) || !!(typeof S !== 'undefined' && S && S._btDataIsolation);
}

function isTrueDemoMode(){
  return typeof S !== 'undefined' && S.isDemo && (!S.token || S.token === 'DEMO');
}

// Fetch with AbortController timeout
function fetchWithTimeout(url, options, timeoutMs) {
  timeoutMs = timeoutMs || 30000;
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

// Candle validation — rejects corrupt OHLC before pushing to S.candles
function sanitiseCandle(c, label){
  label = label || 'candle';
  if(c.o < 10000 || c.h < 10000 || c.l < 10000 || c.c < 10000){
    if(typeof addLog === 'function') addLog('warn','🗑 '+label+' rejected — OHLC below 10,000 (O:'+c.o+' H:'+c.h+' L:'+c.l+' C:'+c.c+'). Feed artefact.');
    return false;
  }
  if(c.h < c.l){
    if(typeof addLog === 'function') addLog('warn','🗑 '+label+' rejected — inverted OHLC (H:'+c.h+' < L:'+c.l+'). Data corruption.');
    return false;
  }
  var body = Math.abs(c.o - c.c);
  var vol  = c.v || 0;
  if(body > 2000 && vol < 100000){
    if(typeof addLog === 'function') addLog('warn','🗑 '+label+' rejected — '+(body.toFixed(0))+'pt body without volume (vol:'+vol+'). Possible feed glitch.');
    return false;
  }
  return true;
}

// Expiry calculation — correct day per index (NIFTY Tue, BANKNIFTY Tue, SENSEX Thu)
function getExpiryForIndex(idx){
  var cfg       = IDX[idx] || IDX.NIFTY;
  var expiryDay = cfg.expiry_day;
  var now = getIST();
  var day = now.getUTCDay();
  var isExpiryDayPostClose = (
    day === expiryDay &&
    (now.getUTCHours() > 15 || (now.getUTCHours() === 15 && now.getUTCMinutes() >= 30))
  );
  var daysToExpiry;
  if(isExpiryDayPostClose){
    daysToExpiry = 7;
  } else {
    daysToExpiry = (expiryDay - day + 7) % 7;
  }
  var expDate = new Date(now);
  expDate.setUTCDate(now.getUTCDate() + daysToExpiry);
  if(!cfg.weekly){
    var tryMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()+1, 0));
    while(tryMonth.getUTCDay() !== expiryDay) tryMonth.setUTCDate(tryMonth.getUTCDate()-1);
    var isPastToday = tryMonth < now || (
      tryMonth.getUTCDate() === now.getUTCDate() &&
      tryMonth.getUTCMonth() === now.getUTCMonth() &&
      isExpiryDayPostClose
    );
    if(isPastToday){
      tryMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()+2, 0));
      while(tryMonth.getUTCDay() !== expiryDay) tryMonth.setUTCDate(tryMonth.getUTCDate()-1);
    }
    expDate = tryMonth;
  }
  var dd      = String(expDate.getUTCDate()).padStart(2,'0');
  var months3 = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  var yy       = String(expDate.getUTCFullYear()).slice(2);
  var expStr = dd + months3[expDate.getUTCMonth()] + yy;
  var dayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var display  = dd+'-'+months3[expDate.getUTCMonth()]+'-'+yy+' ('+dayNames[expDate.getUTCDay()]+')';
  var iso = expDate.getUTCFullYear()+'-'+String(expDate.getUTCMonth()+1).padStart(2,'0')+'-'+String(expDate.getUTCDate()).padStart(2,'0');
  return { str:expStr, display:display, date:expDate, iso:iso };
}

function isExpiryDay(idx){
  var cfg = IDX[idx] || IDX.NIFTY;
  var now = getIST();
  return now.getUTCDay() === cfg.expiry_day;
}

// Option premium ghost filter — rejects impossible single-tick moves
var GHOST_OPTION_MOVE_PCT = 75.0;
var GHOST_OPTION_MIN_BASELINE = 2.0;

function isGhostOptionTick(baseline, newLtp, symbolLabel) {
  if (!(baseline > GHOST_OPTION_MIN_BASELINE)) return false;
  if (!(newLtp > 0)) return true;
  var movePct = Math.abs(newLtp - baseline) / baseline * 100;
  if (movePct > GHOST_OPTION_MOVE_PCT) {
    try {
      if (typeof addLog === 'function') {
        addLog('warn', '⚠ OPT ghost rejected ' + (symbolLabel||'') +
               ': ₹' + newLtp.toFixed(2) + ' vs last ₹' + baseline.toFixed(2) +
               ' (' + movePct.toFixed(1) + '% move — impossible single-tick)');
      }
    } catch(e) {}
    return true;
  }
  return false;
}

// ATM strike rounding
function getATMStrike(ltp, interval){
  return Math.round(ltp/interval)*interval;
}
