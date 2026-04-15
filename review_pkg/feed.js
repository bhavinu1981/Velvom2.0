/**
 * feed.js — Groww NATS WebSocket Feed
 *
 * Connects to wss://socket-api.groww.in using the NATS.ws protocol.
 * Subscribes to index LTP (NIFTY/BANKNIFTY) and FNO option LTP (CE/PE).
 * Broadcasts JSON tick messages to all connected browser clients via
 * the /ws WebSocket endpoint managed by server.js.
 *
 * Message types sent to browser:
 *   { type:'index', index:'NIFTY',     ltp:22650.5, ts:1234567890 }
 *   { type:'fno',   symbol:'NIFTY...CE', ltp:145.2,  ts:1234567890 }
 *   { type:'feed_status', connected:true/false, reason:'...' }
 *
 * Public API (used by server.js):
 *   feed.start(token)                   — connect with Groww Bearer token
 *   feed.stop()                         — disconnect cleanly
 *   feed.setSubscriptions(subs)         — update which symbols to stream
 *   feed.onTick(fn)                     — register tick callback
 *   feed.isConnected()                  — connection status
 */

'use strict';

const https   = require('https');
const crypto  = require('crypto');
const fs      = require('fs');
const path    = require('path');

// ── NATS.ws CJS build — nkeys exported directly from main entry ──
const {connect, jwtAuthenticator, nkeys} = require('nats.ws');

const SOCKET_URL       = 'wss://socket-api.groww.in';
const SOCKET_TOKEN_URL = 'https://api.groww.in/api/apex/v1/socket/token/create';
const INSTRUMENTS_URL  = 'https://growwapi-assets.groww.in/instruments/instrument.csv';

// v67: Optional pinned hash for the instruments CSV. Set INSTRUMENTS_SHA256 in
// .env to a known-good SHA-256 hex digest to enforce strict integrity. When
// pinned, a mismatch causes the load to FAIL CLOSED — the in-memory map stays
// empty (or whatever was previously loaded) rather than blindly accepting a
// potentially compromised mapping. Without the env var, we still run a sanity
// check (must contain plausible NIFTY/BANKNIFTY rows) before swapping the map.
const PINNED_CSV_SHA256 = (process.env.INSTRUMENTS_SHA256 || '').trim().toLowerCase();

// ── Instruments CSV cache ─────────────────────────────────────────
// Maps trading_symbol (e.g. "NIFTY2640722650CE") → exchange_token (numeric string)
let _instrumentMap = null;   // null = not loaded, Map = loaded
let _instrumentLoading = false;

async function loadInstruments() {
  if (_instrumentMap) return _instrumentMap;
  if (_instrumentLoading) {
    // Wait for the in-progress load
    await new Promise(r => setTimeout(r, 3000));
    return _instrumentMap || new Map();
  }
  _instrumentLoading = true;
  console.log('[FEED] Downloading instruments CSV...');
  try {
    const csv = await httpsGet(INSTRUMENTS_URL, 30000);

    // v67: integrity gate
    const digest = crypto.createHash('sha256').update(csv, 'utf-8').digest('hex');
    if (PINNED_CSV_SHA256) {
      if (digest !== PINNED_CSV_SHA256) {
        console.error('[FEED] INSTRUMENTS_SHA256 mismatch! expected=' + PINNED_CSV_SHA256 + ' got=' + digest);
        console.error('[FEED] Refusing to load instruments CSV — feed will run index-only.');
        _instrumentMap = _instrumentMap || new Map();
        return _instrumentMap;
      }
      console.log('[FEED] CSV hash verified (' + digest.slice(0,12) + '…)');
    } else {
      console.log('[FEED] CSV sha256=' + digest.slice(0,12) + '… (set INSTRUMENTS_SHA256 to pin)');
    }

    const map = new Map();
    const lines = csv.split('\n');
    if (!lines.length) throw new Error('Empty CSV');
    // Parse header to find column indices
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
    const iSym   = headers.indexOf('trading_symbol');
    const iTok   = headers.indexOf('exchange_token');
    const iSeg   = headers.indexOf('segment');
    if (iSym < 0 || iTok < 0) throw new Error('CSV columns not found: ' + headers.join(','));
    let count = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',');
      if (cols.length <= Math.max(iSym, iTok)) continue;
      const sym = cols[iSym] && cols[iSym].trim();
      const tok = cols[iTok] && cols[iTok].trim();
      const seg = iSeg >= 0 ? (cols[iSeg] && cols[iSeg].trim()) : '';
      if (sym && tok && (seg === 'FNO' || seg === 'fno' || !seg)) {
        map.set(sym, tok);
        count++;
      }
    }

    // v67: sanity check — refuse to swap in a map that lacks the index families
    // we trade. Catches both upstream format changes and partial/corrupt downloads.
    let hasNifty = false, hasBank = false;
    for (const k of map.keys()) {
      if (!hasNifty && k.startsWith('NIFTY'))     hasNifty = true;
      if (!hasBank  && k.startsWith('BANKNIFTY')) hasBank  = true;
      if (hasNifty && hasBank) break;
    }
    if (!hasNifty || !hasBank) {
      console.error('[FEED] Sanity check failed: NIFTY=' + hasNifty + ' BANKNIFTY=' + hasBank);
      console.error('[FEED] Refusing to swap in instruments map. Keeping previous (or empty).');
      _instrumentMap = _instrumentMap || new Map();
      return _instrumentMap;
    }

    _instrumentMap = map;
    console.log(`[FEED] Instruments loaded: ${count} FNO symbols mapped`);
    return map;
  } catch (e) {
    console.error('[FEED] Instruments CSV load failed:', e.message);
    _instrumentMap = new Map(); // empty — fall back to index-only mode
    return _instrumentMap;
  } finally {
    _instrumentLoading = false;
  }
}

function lookupToken(tradingSymbol) {
  if (!_instrumentMap) return null;
  return _instrumentMap.get(tradingSymbol) || null;
}

// ── Simple HTTPS GET helper ───────────────────────────────────────
function httpsGet(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error('HTTP ' + res.statusCode));
        } else {
          resolve(Buffer.concat(chunks).toString('utf-8'));
        }
      });
    });
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

// ── Socket token auth (POST to Groww with our public key) ─────────
// Path from official growwapi SDK:
//   API_URL = 'https://api.groww.in/v1'
//   SOCKET_TOKEN_URL = API_URL + '/api/apex/v1/socket/token/create'
//   → https://api.groww.in/v1/api/apex/v1/socket/token/create
async function fetchSocketToken(growwBearerToken, publicKey) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ socketKey: publicKey });
    const opts = {
      hostname: 'api.groww.in',
      port:     443,
      path:     '/v1/api/apex/v1/socket/token/create',
      method:   'POST',
      headers:  {
        'Authorization':  'Bearer ' + growwBearerToken,
        'Content-Type':   'application/json',
        'Content-Length': Buffer.byteLength(body),
        'X-API-VERSION':  '1.0',
      }
    };
    const req = https.request(opts, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        const parsed2 = (() => { try { return JSON.parse(data); } catch(_) { return null; } })();
        const tokenPreview = parsed2 && parsed2.token ? parsed2.token.slice(0, 12) + '...[masked]' : '(no token)';
        console.log('[FEED] Socket token response:', res.statusCode, tokenPreview);
        if (res.statusCode !== 200) {
          reject(new Error('Socket token HTTP ' + res.statusCode + ': ' + data.slice(0, 200)));
          return;
        }
        try {
          const parsed = JSON.parse(data);
          // Groww returns { token: '...jwt...' }
          if (!parsed.token) reject(new Error('No token in response: ' + data.slice(0, 200)));
          else resolve(parsed.token);
        } catch (e) {
          reject(new Error('JSON parse: ' + e.message));
        }
      });
    });
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ── Protobuf decoders ─────────────────────────────────────────
// Schema: StocksSocketResponseProtoDto (liveFeed.proto)
//   field 4 (wire 2) → StocksLivePriceProto  → field 13 (price, double)
//   field 6 (wire 2) → StocksLiveIndicesProto → field 2  (value, double)
//
// Tag bytes:
//   outer indexData  = (6<<3)|2 = 0x32
//   outer priceData  = (4<<3)|2 = 0x22
//   inner value/f2   = (2<<3)|1 = 0x11
//   inner price/f13  = (13<<3)|1 = 0x69

function _readVarint(buf, pos) {
  let result = 0, shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= (b & 0x7F) << shift;
    shift += 7;
    if (shift > 35) break; // overflow guard: protobuf varints are at most 5 bytes for uint32
    if (!(b & 0x80)) break;
  }
  return { value: result >>> 0, pos };
}

// Decode index value from StocksLiveIndicesProto tick
// Proto: StocksSocketResponseProtoDto
//   field 1 (string, wire 2) → symbol
//   field 2 (enum,   wire 0) → segment
//   field 3 (enum,   wire 0) → exchange
//   field 6 (msg,    wire 2) → indexData → field 2 (double) = value
function decodeIndexLtp(data) {
  try {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    let pos = 0;
    // Walk outer fields to find field 6 (tag = 0x32)
    while (pos < buf.length) {
      const tag = buf[pos];
      const fieldNum = tag >> 3;
      const wireType = tag & 0x07;
      pos++;
      if (fieldNum === 6 && wireType === 2) {
        // Found indexData: read length-prefixed inner message
        const r = _readVarint(buf, pos);
        pos = r.pos;
        const innerEnd = pos + r.value;
        // Inside StocksLiveIndicesProto: find field 2 (value, double) = tag 0x11
        let j = pos;
        while (j < innerEnd) {
          const itag = buf[j];
          const ifn = itag >> 3;
          const iwt = itag & 0x07;
          j++;
          if (ifn === 2 && iwt === 1 && j + 8 <= innerEnd) {
            const v = buf.readDoubleLE(j);
            if (v > 1000 && v < 200000) return v; // sane index range
          }
          // Skip this inner field
          if (iwt === 0) { while (j < innerEnd && (buf[j] & 0x80)) j++; j++; }
          else if (iwt === 1) j += 8;
          else if (iwt === 2) { const lr = _readVarint(buf, j); j = lr.pos + lr.value; }
          else break;
        }
        return null;
      }
      // Skip this outer field
      if (wireType === 0) { while (pos < buf.length && (buf[pos] & 0x80)) pos++; pos++; }
      else if (wireType === 1) pos += 8;
      else if (wireType === 2) { const r = _readVarint(buf, pos); pos = r.pos + r.value; }
      else break;
    }
  } catch (e) { /* ignore */ }
  return null;
}

// Decode option LTP from StocksLivePriceProto tick (field 13 = price)
// Proto: StocksSocketResponseProtoDto → field 4 (priceData) → field 13 (price, double)
function decodeFnoLtp(data) {
  try {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    let pos = 0;
    while (pos < buf.length) {
      const tag = buf[pos];
      const fieldNum = tag >> 3;
      const wireType = tag & 0x07;
      pos++;
      if (fieldNum === 4 && wireType === 2) {
        // Found priceData: read inner StocksLivePriceProto
        const r = _readVarint(buf, pos);
        pos = r.pos;
        const innerEnd = pos + r.value;
        let j = pos;
        while (j < innerEnd) {
          const itag = buf[j];
          const ifn = itag >> 3;
          const iwt = itag & 0x07;
          j++;
          if (ifn === 13 && iwt === 1 && j + 8 <= innerEnd) {
            const v = buf.readDoubleLE(j);
            if (v > 0 && v < 100000) return v; // sane option premium range
          }
          // Skip this inner field
          if (iwt === 0) { while (j < innerEnd && (buf[j] & 0x80)) j++; j++; }
          else if (iwt === 1) j += 8;
          else if (iwt === 2) { const lr = _readVarint(buf, j); j = lr.pos + lr.value; }
          else break;
        }
        return null;
      }
      // Skip this outer field
      if (wireType === 0) { while (pos < buf.length && (buf[pos] & 0x80)) pos++; pos++; }
      else if (wireType === 1) pos += 8;
      else if (wireType === 2) { const r = _readVarint(buf, pos); pos = r.pos + r.value; }
      else break;
    }
  } catch (e) { /* ignore */ }
  return null;
}

// ── Topic builders ────────────────────────────────────────────────
// From growwapi Parser.js:
//   Index:  /ld/indices/{exchange}/price.{token}
//   FNO:    /ld/fo/{exchange}/price.{token}
function indexTopic(exchange, token) {
  return `/ld/indices/${exchange.toLowerCase()}/price.${token}`;
}
function fnoTopic(exchange, exchangeToken) {
  return `/ld/fo/${exchange.toLowerCase()}/price.${exchangeToken}`;
}

// ── v75.6.1: NSE market-hours helper ──────────────────────────────
// Returns true if `now` is within NSE equity/F&O regular session
// (Mon–Fri, 09:15–15:30 IST). The Groww NATS feed only publishes ticks
// during these hours; outside the window the connection sits idle and
// the 20s startup watchdog would otherwise misfire as a fake failure.
//
// IST = UTC+5:30, fixed (no DST). We compute IST minutes-of-day directly
// from UTC to avoid Node's host-timezone dependency.
function isMarketOpenIST(now) {
  const t = (typeof now === 'number') ? now : Date.now();
  const istMs = t + (5 * 60 + 30) * 60 * 1000;
  const d = new Date(istMs);
  const dow = d.getUTCDay(); // 0=Sun, 6=Sat (in IST-shifted clock)
  if (dow === 0 || dow === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= (9 * 60 + 15) && mins <= (15 * 60 + 30);
}

// ── GrowwFeed class ───────────────────────────────────────────────
class GrowwFeed {
  constructor() {
    this._token      = null;   // Groww Bearer token
    this._nc         = null;   // NATS connection
    this._subs       = [];     // active NATS subscription objects
    this._tickCbs    = [];     // tick callback functions
    this._connected  = false;  // true only after first real upstream activity
    this._connecting = false;
    this._connectPromise = null;
    this._stopping   = false;
    this._retryTimer = null;
    this._retryCount = 0;
    this._hasSeenActivity = false;
    this._lastActivityTs = 0;
    this._startupTimer = null;
    this._activityTimer = null;
    this._startIssuedAt = 0;
    this._connGen = 0;   // connection generation — incremented on each connect, checked by async loops

    // Current desired subscriptions
    // Each entry: { type:'index'|'fno', index:'NIFTY'|'BANKNIFTY', symbol:'...', exchange:'NSE'|'BSE' }
    this._desired = [];
  }

  onTick(fn) { this._tickCbs.push(fn); }

  isConnected() { return this._connected; }

  _clearTimers() {
    if (this._startupTimer) { clearTimeout(this._startupTimer); this._startupTimer = null; }
    if (this._activityTimer) { clearInterval(this._activityTimer); this._activityTimer = null; }
  }

  _markActivity(kind) {
    this._lastActivityTs = Date.now();
    if (!this._hasSeenActivity) {
      this._hasSeenActivity = true;
      this._connected = true;
      console.log('[FEED] First upstream activity:', kind);
      this._emit({ type: 'feed_status', connected: true, reason: 'connected' });
    }
  }

  _armStartupWatchdog() {
    this._clearTimers();
    this._startIssuedAt = Date.now();
    // v75.6.1: market-hours awareness. During NSE regular session (09:15–
    // 15:30 IST Mon–Fri) Groww publishes ticks within seconds, so 20s is a
    // valid liveness gate. Outside that window the feed connection accepts
    // and subscribes correctly but stays quiet because nothing is trading
    // — so we extend the gate to 5 minutes (still detects a truly broken
    // connection) and label the status `market_closed` rather than
    // `start_timeout` so the UI can render an accurate message.
    const marketOpen   = isMarketOpenIST();
    const startupMs    = marketOpen ?  20000 : 300000;
    const failReason   = marketOpen ? 'start_timeout' : 'market_closed';
    if (!marketOpen) {
      console.log('[FEED] Market closed (NSE) — startup watchdog extended to 5min, ticks not expected until next open');
      this._emit({ type: 'feed_status', connected: false, reason: 'market_closed' });
    }
    this._startupTimer = setTimeout(() => {
      if (this._stopping || this._hasSeenActivity) return;
      console.error('[FEED] ' + failReason.toUpperCase() + ' — no upstream activity within ' + (startupMs/1000) + 's');
      this._emit({ type: 'feed_status', connected: false, reason: failReason });
      this._disconnect();
      this._scheduleReconnect();
    }, startupMs);
    this._activityTimer = setInterval(() => {
      if (this._stopping || !this._hasSeenActivity) return;
      // v75.6.1: same logic for the post-first-tick activity timer. If the
      // market closed mid-session (e.g. at 15:30) we should NOT treat the
      // sudden silence as a feed failure and trigger a reconnect storm.
      if (!isMarketOpenIST()) return;
      if (Date.now() - this._lastActivityTs > 15000) {
        console.error('[FEED] ACTIVITY_TIMEOUT — no upstream activity within 15s');
        this._emit({ type: 'feed_status', connected: false, reason: 'activity_timeout' });
        this._disconnect();
        this._scheduleReconnect();
      }
    }, 3000);
    if (this._activityTimer && this._activityTimer.unref) this._activityTimer.unref();
  }

  _emit(msg) {
    for (const fn of this._tickCbs) {
      try { fn(msg); } catch (e) { /* ignore handler errors */ }
    }
  }

  // Called by server.js with the user's Groww bearer token
  async start(token) {
    // Idempotent start: same bearer + already connected/connecting should not
    // trigger a second NATS auth/token/connect cycle.
    if (token) this._token = token;
    this._stopping = false;

    // Kick off instrument CSV load in background once (don't block start)
    if (!this._instrumentsReady) {
      this._instrumentsReady = loadInstruments().catch(e => {
        console.error('[FEED] FATAL: instruments pre-warm failed:', e && e.message);
        return new Map();
      });
    }

    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = null; }

    // v75.6.1: tighten idempotency. Previously a rapid second cmd:start would
    // race past the `_connecting` check (because the first call had finished
    // its async connect block by then) and trigger a second NATS auth/token/
    // connect roundtrip. Symptom in logs was paired "Generating NKey keypair"
    // entries with the second resubscribe being a no-op. Now: if we already
    // have a live `_nc`, short-circuit regardless of _connected — that flag
    // is held false until first tick by design, so we can't gate on it.
    if (this._nc) {
      await this._resubscribe();
      return;
    }
    if (this._connecting && this._connectPromise) {
      return this._connectPromise;
    }

    // We're actually about to (re)connect — only now reset the activity
    // tracker. Resetting at the top of start() would clobber state for the
    // idempotent no-op path above.
    this._hasSeenActivity = false;
    this._lastActivityTs = 0;
    this._retryCount = 0;
    return this._connect();
  }

  stop() {
    this._stopping = true;
    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = null; }
    this._disconnect();
  }

  // Update which instruments to stream.
  // subs = array of { type, index, symbol, exchange }
  //   type:'index' → subscribe index value
  //   type:'fno'   → subscribe option LTP (requires exchange_token lookup)
  async setSubscriptions(subs) {
    this._desired = subs || [];
    if (this._connected && this._nc) {
      await this._resubscribe();
    }
  }

  async _connect() {
    if (this._stopping) return;
    if (this._connected && this._nc) return;
    if (this._connecting && this._connectPromise) return this._connectPromise;

    this._connecting = true;
    this._connectPromise = (async () => {
    try {
      console.log('[FEED] Generating NKey keypair...');
      const kp        = nkeys.createUser();
      const publicKey = Buffer.from(kp.getPublicKey()).toString('utf-8');

      console.log('[FEED] Fetching socket token from Groww...');
      const jwt = await fetchSocketToken(this._token, publicKey);

      console.log('[FEED] Connecting to NATS:', SOCKET_URL);
      const nc = await connect({
        servers:       SOCKET_URL,
        authenticator: jwtAuthenticator(jwt, kp.getSeed()),
        reconnect:     false,   // we handle reconnect ourselves
        maxReconnectAttempts: 0,
      });

      this._nc        = nc;
      this._connected = false; // advertise connected only after first real activity
      this._hasSeenActivity = false;
      this._lastActivityTs = 0;
      this._retryCount = 0;
      console.log('[FEED] ✅ Connected to Groww feed — awaiting first activity');
      this._emit({ type: 'feed_status', connected: false, reason: 'starting' });

      // Subscribe to current desired instruments
      await this._resubscribe();
      this._armStartupWatchdog();

      // Watch for connection close
      nc.closed().then(() => {
        if (!this._stopping) {
          console.log('[FEED] Connection closed — scheduling reconnect');
          this._connected = false;
          this._connecting = false;
          this._connectPromise = null;
          this._subs = [];
          this._clearTimers();
          this._emit({ type: 'feed_status', connected: false, reason: 'closed' });
          this._scheduleReconnect();
        }
      }).catch(() => {});

    } catch (e) {
      console.error('[FEED] Connection failed:', e.message);
      this._connected = false;
      this._clearTimers();
      this._emit({ type: 'feed_status', connected: false, reason: e.message });
      this._scheduleReconnect();
    } finally {
      this._connecting = false;
      this._connectPromise = null;
    }
    })();
    return this._connectPromise;
  }

  _scheduleReconnect() {
    if (this._stopping) return;
    this._retryCount++;
    // Stop retrying after 5 attempts — likely a token or auth issue
    if (this._retryCount > 5) {
      console.error('[FEED] Max retries reached — stopping. Check token validity.');
      this._emit({ type: 'feed_status', connected: false, reason: 'max_retries_exceeded' });
      return;
    }
    const delay = Math.min(2000 * Math.pow(1.5, this._retryCount - 1), 30000);
    console.log(`[FEED] Reconnect in ${(delay/1000).toFixed(0)}s (attempt ${this._retryCount}/5)`);
    this._retryTimer = setTimeout(() => this._connect(), delay);
  }

  _disconnect() {
    this._connected = false;
    this._connecting = false;
    this._connectPromise = null;
    this._hasSeenActivity = false;
    this._lastActivityTs = 0;
    this._subs = [];
    this._connGen++;  // invalidate all in-flight async topic loops
    this._clearTimers();
    if (this._nc) {
      try { this._nc.close(); } catch (e) {}
      this._nc = null;
    }
  }

  async _resubscribe() {
    if (!this._nc) return;

    // Re-entrancy lock — coalesce concurrent calls using a counter so no
    // requests are lost. A boolean flag loses 3rd+ calls; a counter guarantees
    // one trailing retry fires after the in-flight operation completes.
    if (this._resubInFlight) {
      this._resubPendingCount = (this._resubPendingCount || 0) + 1;
      return;
    }
    this._resubInFlight = true;

    // Dedupe — skip if _desired hasn't changed since last successful sub.
    const desiredHash = JSON.stringify(this._desired);
    if (desiredHash === this._lastDesiredHash && this._subs.length > 0) {
      console.log('[FEED] _resubscribe skipped — desired unchanged (' + this._subs.length + ' topics already active)');
      this._resubInFlight = false;
      return;
    }

    try {
    // Drain existing subscriptions
    for (const sub of this._subs) {
      try { sub.unsubscribe(); }
      catch (e) { console.warn('[FEED] unsubscribe failed (ghost sub possible):', e && e.message); }
    }
    this._subs = [];

    // v68.3: await tracked pre-warm instead of issuing a fresh call
    const instrMap = await (this._instrumentsReady || loadInstruments());
    const hasFno = this._desired.some(d => d.type === 'fno');
    if (hasFno && (!instrMap || instrMap.size === 0)) {
      console.error('[FEED] FATAL: instruments map empty — refusing to subscribe (would yield 0 topics). desired=', JSON.stringify(this._desired));
      this._emit({ type: 'feed_error', code: 'INSTR_EMPTY', ts: Date.now() });
      return;
    }
    const subTopics = [];

    for (const desired of this._desired) {
      try {
        if (desired.type === 'index') {
          const topic = indexTopic(desired.exchange || 'NSE', desired.index);
          console.log('[FEED] Subscribe index:', topic);
          const sub = this._nc.subscribe(topic);
          this._subs.push(sub); subTopics.push(topic);
          const index = desired.index;
          const gen = this._connGen;
          (async () => {
            for await (const msg of sub) {
              if (this._connGen !== gen) break; // connection changed — stop zombie loop
              const ltp = decodeIndexLtp(msg.data);
              if (ltp !== null && ltp > 1000) {
                this._markActivity('index_tick');
                this._emit({ type: 'index', index, ltp, ts: Date.now() });
              }
            }
          })().catch(() => {});

        } else if (desired.type === 'fno') {
          const sym = desired.symbol;
          const tok = instrMap.get(sym);
          if (!tok) {
            console.warn('[FEED] No exchange_token for', sym, '— FNO LTP unavailable');
            continue;
          }
          const topic = fnoTopic(desired.exchange || 'NSE', tok);
          console.log('[FEED] Subscribe FNO:', sym, '→', topic);
          const sub = this._nc.subscribe(topic);
          this._subs.push(sub); subTopics.push(topic);
          const symbol = sym;
          const gen = this._connGen;
          (async () => {
            for await (const msg of sub) {
              if (this._connGen !== gen) break; // connection changed — stop zombie loop
              const ltp = decodeFnoLtp(msg.data);
              if (ltp !== null && ltp > 0) {
                this._markActivity('fno_tick');
                this._emit({ type: 'fno', symbol, ltp, ts: Date.now() });
              }
            }
          })().catch(() => {});
        }
      } catch (e) {
        console.error('[FEED] Subscribe error for', desired, ':', e.message);
      }
    }

    this._subTopics = subTopics;
    console.log('[FEED] Topic array before commit:', JSON.stringify(subTopics));
    if (this._subs.length === 0) {
      console.error('[FEED] FATAL: Subscribed to 0 topics. desired=', JSON.stringify(this._desired), 'instrMap.size=', instrMap.size);
      this._emit({ type: 'feed_error', code: 'ZERO_TOPICS', ts: Date.now() });
    } else {
      console.log(`[FEED] Subscribed to ${this._subs.length} topics`);
    }
    this._lastDesiredHash = desiredHash;
    } finally {
      this._resubInFlight = false;
      if (this._resubPendingCount > 0) {
        this._resubPendingCount = 0;
        setImmediate(() => { this._resubscribe().catch(()=>{}); });
      }
    }
  }
}

module.exports = new GrowwFeed();
