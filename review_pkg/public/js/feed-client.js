// GROWW ALGO — WebSocket Feed Client
// Connects to server.js /ws endpoint which proxies the Groww NATS feed.
// When connected, incoming ticks replace REST polling for both index LTP and FNO option LTP.
// Falls back to REST if the WebSocket is unavailable.
// Depends on: utils.js (isBacktestReplayActive, isGhostOptionTick), config.js (S, IDX)

var GrowwFeedClient = (function() {
  var _ws          = null;
  var _connected   = false;
  var _started     = false;
  var _retryTimer  = null;
  var _retryDelay  = 2000;

  function _log(msg) { console.log('[FEED-WS]', msg); }

  function _onMessage(data) {
    if (isBacktestReplayActive()) return;
    var msg;
    try { msg = JSON.parse(data); } catch(e) { return; }

    if (msg.type === 'feed_status') {
      var prevConnected = _connected;
      _connected = msg.connected;
      if (prevConnected !== _connected || !msg.connected) {
        _log(msg.connected ? '✅ Feed connected' : ('Feed disconnected: ' + (msg.reason||'')));
        addLog('log', msg.connected
          ? 'ℹ 🔌 Live feed connected — WebSocket ticks active (index + FNO)'
          : 'ℹ 🔌 Live feed disconnected — falling back to REST polling');
      }
      return;
    }

    if (msg.type === 'index' && msg.index && msg.ltp) {
      if (msg.index !== S.index) return;
      var ltp = parseFloat(msg.ltp);
      if (!ltp || ltp < 10000) return;
      var move = S._lastLiveLtp > 0 ? Math.abs(ltp - S._lastLiveLtp) / S._lastLiveLtp * 100 : 0;
      if (S._lastLiveLtp > 0 && move > 2.0) return;
      S._lastLiveLtp = ltp;
      updatePrice(ltp, { open: S.open||ltp, high: S.high||ltp, low: S.low||ltp, prev_close: S.prev||ltp });
      if (S.mode === 'fno' && S.running) updateFnoContract(ltp);
      return;
    }

    if (msg.type === 'fno' && msg.symbol && msg.ltp) {
      var ltp = parseFloat(msg.ltp);
      if (!ltp || ltp <= 0) return;
      if (msg.symbol === S.fnoCeSym) {
        if (isGhostOptionTick(S.fnoCeLtp, ltp, 'CE ' + msg.symbol)) return;
        var moved = ltp !== S._ceLastLtp;
        if (moved || S._ceLastLtp === 0) S._ceLastLtp = ltp;
        S._ceTickWindow = S._ceTickWindow || [];
        S._ceTickWindow.push(moved ? 1 : 0);
        if (S._ceTickWindow.length > 10) S._ceTickWindow.shift();
        S._ceTicks = S._ceTickWindow.reduce(function(a,b){return a+b;},0);
        S.fnoCeLtp = ltp;
        var el = document.getElementById('fno-ce-ltp');
        if (el) el.textContent = '₹' + ltp.toFixed(2);
        S._ceLastSeenPremium = ltp;
        S._cePremSamples = S._cePremSamples || [];
        S._cePremSamples.push(ltp);
        if (S._cePremSamples.length > (S._premSampleMax||120)) S._cePremSamples.shift();
        if (S.fnoPos && S.fnoPos.entrySym === S.fnoCeSym) {
          updateHeldQuoteFromPayload(S.fnoCeSym, { ltp: ltp });
          if (S.fnoLockedLtp <= 0) {
            S.fnoLockedLtp = ltp;
            S.fnoPos.lastKnownPremium = ltp;
          }
        }
      }
      if (msg.symbol === S.fnoPeSym) {
        if (isGhostOptionTick(S.fnoPeLtp, ltp, 'PE ' + msg.symbol)) return;
        var moved = ltp !== S._peLastLtp;
        if (moved || S._peLastLtp === 0) S._peLastLtp = ltp;
        S._peTickWindow = S._peTickWindow || [];
        S._peTickWindow.push(moved ? 1 : 0);
        if (S._peTickWindow.length > 10) S._peTickWindow.shift();
        S._peTicks = S._peTickWindow.reduce(function(a,b){return a+b;},0);
        S.fnoPeLtp = ltp;
        var el = document.getElementById('fno-pe-ltp');
        if (el) el.textContent = '₹' + ltp.toFixed(2);
        S._peLastSeenPremium = ltp;
        S._pePremSamples = S._pePremSamples || [];
        S._pePremSamples.push(ltp);
        if (S._pePremSamples.length > (S._premSampleMax||120)) S._pePremSamples.shift();
        if (S.fnoPos && S.fnoPos.entrySym === S.fnoPeSym) {
          updateHeldQuoteFromPayload(S.fnoPeSym, { ltp: ltp });
          if (S.fnoLockedLtp <= 0) {
            S.fnoLockedLtp = ltp;
            S.fnoPos.lastKnownPremium = ltp;
          }
        }
      }
    }
  }

  function _send(obj) {
    if (_ws && _ws.readyState === WebSocket.OPEN) {
      try { _ws.send(JSON.stringify(obj)); } catch(e) {}
    }
  }

  function _connect() {
    if (_ws && (_ws.readyState === WebSocket.OPEN || _ws.readyState === WebSocket.CONNECTING)) return;
    var wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    _log('Connecting to ' + wsUrl);
    try {
      _ws = new WebSocket(wsUrl);
    } catch(e) {
      _log('WebSocket unavailable: ' + e.message);
      return;
    }
    _ws.onopen = function() {
      _log('Socket open');
      _retryDelay = 2000;
      if (_started && S.token && S.token !== 'DEMO') {
        try { GrowwFeedClient.updateSubscriptions(); } catch(_){}
        _send({ cmd: 'start' });
      }
    };
    _ws.onmessage = function(e) { _onMessage(e.data); };
    _ws.onclose = function() {
      _connected = false;
      _ws = null;
      if (_started) {
        _retryDelay = Math.min(_retryDelay * 1.5, 30000);
        _log('Closed — retry in ' + (_retryDelay/1000).toFixed(0) + 's');
        clearTimeout(_retryTimer);
        _retryTimer = setTimeout(_connect, _retryDelay);
      }
    };
    _ws.onerror = function() {};
  }

  return {
    start: function() {
      if (isBacktestReplayActive()) return;
      _started = true;
      _connect();
      if (_ws && _ws.readyState === WebSocket.OPEN && S.token && S.token !== 'DEMO') {
        try { GrowwFeedClient.updateSubscriptions(); } catch(_){}
        _send({ cmd: 'start' });
      }
    },
    updateSubscriptions: function() {
      if (isBacktestReplayActive()) return;
      if (!S.token || S.token === 'DEMO') return;
      var subs = [];
      var idx = S.index || 'NIFTY';
      var cfg = (typeof IDX !== 'undefined' && IDX[idx]) || {};
      var exch = cfg.exch || 'NSE';
      subs.push({ type: 'index', index: idx, exchange: exch });
      if (S.fnoCeSym) subs.push({ type: 'fno', symbol: S.fnoCeSym, exchange: exch });
      if (S.fnoPeSym) subs.push({ type: 'fno', symbol: S.fnoPeSym, exchange: exch });
      _send({ cmd: 'subscribe', subs: subs });
    },
    stop: function() {
      _started = false;
      _send({ cmd: 'stop' });
      clearTimeout(_retryTimer);
    },
    isConnected: function() { return _connected; }
  };
})();
