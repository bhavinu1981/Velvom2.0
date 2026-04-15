/**
 * GROWW ALGO TRADER — Proxy Server v66 (security-hardened)
 *
 * v66 SECURITY CHANGES (see SECURITY_FIXES.md in this zip):
 *   • Server-side session store — Groww bearer never leaves the server after auth.
 *     Clients receive an HttpOnly, SameSite=Strict session cookie; the server
 *     injects the real bearer into upstream /api/* and NATS feed requests.
 *   • WebSocket `/ws`: Origin allow-list + cookie-bound session (CSWSH fix).
 *     `start` command ignores any client-supplied token and pulls the bearer
 *     from the session store. Per-IP connection cap + heartbeat + maxPayload.
 *   • /api/* proxy: explicit path allow-list (no open proxy).
 *   • Upstream timeouts on /api/*, /auth/token, /auth/validate.
 *   • Rate limiting uses socket.remoteAddress unless TRUST_PROXY is set.
 *   • Bounded rate-limit map with FIFO eviction (no memory DoS).
 *   • CORS restricted to loopback by default; ALLOWED_ORIGINS env to broaden.
 *   • Hardened CSP (object-src none, base-uri self, frame-ancestors none).
 *   • Path traversal fix using fs.realpath + canonical prefix check.
 *   • Structured auth-payload validation + length caps.
 *   • Redacted server logs — no token/key fragments or auth response bodies.
 *   • Refuses non-loopback bind unless ALLOW_INSECURE_BIND=1 or TLS_CERT_PATH
 *     and TLS_KEY_PATH are provided.
 *
 * Environment variables:
 *   PORT                 listening port          (default: 3000)
 *   HOST                 bind address            (default: 127.0.0.1)
 *   ALLOWED_ORIGINS      comma-separated extra origins (exact match)
 *   TRUST_PROXY          "1" to trust X-Forwarded-For (front proxy required)
 *   ALLOW_INSECURE_BIND  "1" to allow non-loopback bind over plain HTTP
 *   TLS_CERT_PATH        PEM cert for HTTPS
 *   TLS_KEY_PATH         PEM key for HTTPS
 *   SESSION_TTL_MINUTES  session lifetime        (default: 720 = 12 h)
 */

require('dotenv').config({ path: __dirname + '/.env' });

const http    = require('http');
const https   = require('https');
const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');
const WebSocketServer = require('ws').Server;
const feed    = require('./feed');
const { generateTotpWindow } = require('./totp');
const { handleOpsRoute } = require('./server/ops/routes');

// v75.5: Option B — server-stored TOTP secret for unattended auto-auth.
// When both GROWW_API_KEY and GROWW_TOTP_SECRET are set in .env, the UI can
// call /auth/totp-auto to authenticate with zero manual input. The real 6-digit
// TOTP is derived server-side (RFC 6238) from the base32 secret.
const ENV_GROWW_API_KEY     = (process.env.GROWW_API_KEY || '').trim();
const ENV_GROWW_TOTP_SECRET = (process.env.GROWW_TOTP_SECRET || '').trim();
const TOTP_AUTO_ENABLED     = !!(ENV_GROWW_API_KEY && ENV_GROWW_TOTP_SECRET);

const PORT       = parseInt(process.env.PORT, 10) || 3000;
const HOST       = process.env.HOST || '127.0.0.1';
const GROWW_HOST = 'api.groww.in';
const PUBLIC_DIR = fs.realpathSync(path.join(__dirname, 'public'));

// ── Security limits ─────────────────────────────────────────────
const MAX_BODY_BYTES           = 1 * 1024 * 1024;  // 1 MB proxy body cap
const MAX_AUTH_FIELD_LEN       = 4096;            // max length for api_key/totp/token raw fields (Groww JWTs are ~700 chars)
const UPSTREAM_TIMEOUT_MS      = 15000;            // /api/* upstream socket timeout
const AUTH_UPSTREAM_TIMEOUT_MS = 15000;            // /auth/* upstream socket timeout
const SESSION_TTL_MS           = (parseInt(process.env.SESSION_TTL_MINUTES, 10) || 720) * 60 * 1000;
const SESSION_MAX_ENTRIES      = 1000;
const WS_MAX_PAYLOAD           = 16 * 1024;        // 16 KB WS frame cap
const WS_MAX_CONNS_PER_IP      = 8;
const WS_HEARTBEAT_MS          = 30 * 1000;

// ── Rate limiting ───────────────────────────────────────────────
const RATE_LIMIT_WINDOW      = 15 * 60 * 1000;
const MAX_AUTH_ATTEMPTS      = 5;
const RATE_LIMIT_MAX_ENTRIES = 5000;
const rateLimit = new Map();   // key -> {count, resetTime}

function getClientIp(req) {
  // Only trust X-Forwarded-For if explicitly configured (TRUST_PROXY=1).
  // Otherwise the header is attacker-controlled and must be ignored.
  if (process.env.TRUST_PROXY === '1') {
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  // Purge expired entries lazily before checking capacity
  if (rateLimit.size >= RATE_LIMIT_MAX_ENTRIES) {
    for (const [k, v] of rateLimit.entries()) {
      if (now > v.resetTime) rateLimit.delete(k);
    }
    // If still full after purge, evict oldest
    if (rateLimit.size >= RATE_LIMIT_MAX_ENTRIES) {
      const firstKey = rateLimit.keys().next().value;
      if (firstKey !== undefined) rateLimit.delete(firstKey);
    }
  }
  const record = rateLimit.get(ip);
  if (!record || now > record.resetTime) {
    rateLimit.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
    return true;
  }
  if (record.count >= MAX_AUTH_ATTEMPTS) return false;
  record.count++;
  return true;
}

// ── Session store ───────────────────────────────────────────────
// Map<sessionId, { bearer, createdAt, lastSeen, ip }>
const sessions = new Map();

function newSessionId() {
  return crypto.randomBytes(32).toString('base64url');
}

function createSession(bearer, ip) {
  if (sessions.size >= SESSION_MAX_ENTRIES) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey !== undefined) sessions.delete(oldestKey);
  }
  const sid = newSessionId();
  const now = Date.now();
  sessions.set(sid, { bearer, createdAt: now, lastSeen: now, ip });
  return sid;
}

function getSession(sid) {
  if (!sid) return null;
  const s = sessions.get(sid);
  if (!s) return null;
  if (Date.now() - s.createdAt > SESSION_TTL_MS) {
    sessions.delete(sid);
    return null;
  }
  s.lastSeen = Date.now();
  return s;
}

function destroySession(sid) { if (sid) sessions.delete(sid); }

// Periodic session cleanup
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (now - v.createdAt > SESSION_TTL_MS) sessions.delete(k);
  }
}, 5 * 60 * 1000).unref();

// Parse a single cookie value from the Cookie header
function parseCookie(header, name) {
  if (!header) return null;
  const parts = String(header).split(';');
  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx < 0) continue;
    const k = p.slice(0, idx).trim();
    const v = p.slice(idx + 1).trim();
    if (k === name) { try { return decodeURIComponent(v); } catch (_) { return v; } }
  }
  return null;
}

const SESSION_COOKIE = 'gs';
function setSessionCookie(res, sid) {
  // HttpOnly — JS cannot read it. SameSite=Strict — no cross-site attach.
  // Secure is added when served over TLS (TLS_CERT_PATH set).
  const secure = !!(process.env.TLS_CERT_PATH && process.env.TLS_KEY_PATH);
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    SESSION_COOKIE + '=' + encodeURIComponent(sid),
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    'Max-Age=' + maxAge
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie',
    SESSION_COOKIE + '=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
}

// ── Safe redaction for logs ─────────────────────────────────────
function redactToken(t) {
  if (!t) return '(none)';
  const h = crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 10);
  return 'sha256:' + h;
}

// ── Origin / CORS handling ──────────────────────────────────────
const DEFAULT_ALLOWED_ORIGIN_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const EXTRA_ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(function(s){ return s.trim(); }).filter(Boolean);

function isOriginAllowed(originHeader) {
  if (!originHeader) return true; // no Origin → same-origin / non-browser
  let u;
  try { u = new URL(originHeader); } catch (_) { return false; }
  if (EXTRA_ALLOWED_ORIGINS.indexOf(originHeader) >= 0) return true;
  return DEFAULT_ALLOWED_ORIGIN_HOSTS.has(u.hostname);
}

function cors(req, res) {
  const origin = req.headers.origin || '';
  res.setHeader('Vary', 'Origin');
  if (!origin) return;
  if (!isOriginAllowed(origin)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-API-VERSION');
}

// ── Security headers ────────────────────────────────────────────
function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // v67: 'unsafe-inline' removed from script-src after inline onclick handlers
  // were migrated to data-action attributes (handler-wiring.js).
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join('; '));
}

function setNoStore(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

// ── /api/* allow-list ───────────────────────────────────────────
// Only these upstream paths may be proxied. Methods restricted per path.
const API_ALLOWLIST = [
  { re: /^\/v1\/order\/create$/,              methods: ['POST'] },
  { re: /^\/v1\/order\/detail$/,              methods: ['GET']  },
  { re: /^\/v1\/order\/status$/,              methods: ['GET']  },
  { re: /^\/v1\/order\/cancel$/,              methods: ['POST'] },
  { re: /^\/v1\/order\/list$/,                methods: ['GET']  },
  { re: /^\/v1\/live-data\/ltp$/,             methods: ['GET']  },
  { re: /^\/v1\/live-data\/quote$/,           methods: ['GET']  },
  { re: /^\/v1\/live-data\/ohlc$/,            methods: ['GET']  },
  { re: /^\/v1\/historical\/candle\/range$/,  methods: ['GET']  },
  { re: /^\/v1\/holdings\/user$/,             methods: ['GET']  },
  { re: /^\/v1\/margins\/detail\/user$/,      methods: ['GET']  },
  { re: /^\/v1\/instruments\/.+$/,            methods: ['GET']  },
  { re: /^\/v1\/positions\/user$/,            methods: ['GET']  },
  // v68.6: option-chain + expiries — required for FNO symbol resolution.
  // Were missing from v66 hardening, surfaced when option-symbol code began calling these endpoints.
  { re: /^\/v1\/historical\/expiries$/,                                methods: ['GET']  },
  { re: /^\/v1\/option-chain\/exchange\/[A-Z]+\/underlying\/[A-Z0-9]+$/, methods: ['GET']  },
];

function isApiPathAllowed(pathnameNoPrefix, method) {
  for (const rule of API_ALLOWLIST) {
    if (rule.re.test(pathnameNoPrefix) && rule.methods.indexOf(method) >= 0) return true;
  }
  return false;
}

// ── MIME + static serving ───────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.ico':  'image/x-icon',
};

function serveStatic(urlPath, res) {
  if (urlPath.indexOf('\0') >= 0) { res.writeHead(400); res.end('Bad request'); return; }
  const target = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const candidate = path.join(PUBLIC_DIR, target);

  // Resolve symlinks and verify the canonical path is still within PUBLIC_DIR.
  fs.realpath(candidate, (err, real) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    if (real !== PUBLIC_DIR && !real.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    fs.readFile(real, (err2, data) => {
      if (err2) { res.writeHead(404); res.end('Not found'); return; }
      const ext  = path.extname(real);
      const mime = MIME[ext] || 'application/octet-stream';
      setSecurityHeaders(res);
      res.writeHead(200, { 'Content-Type': mime });
      res.end(data);
    });
  });
}

// ── Upstream request helper with timeout ────────────────────────
function upstreamRequest(opts, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const pr = https.request(opts, (remote) => {
      const chunks = [];
      remote.on('data', c => chunks.push(c));
      remote.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({ statusCode: remote.statusCode, body: Buffer.concat(chunks).toString('utf-8') });
      });
      remote.on('error', (e) => {
        if (settled) return;
        settled = true;
        reject(e);
      });
    });
    pr.setTimeout(timeoutMs, () => {
      if (settled) return;
      settled = true;
      pr.destroy(new Error('upstream timeout'));
      reject(new Error('upstream timeout'));
    });
    pr.on('error', (e) => {
      if (settled) return;
      settled = true;
      reject(e);
    });
    if (body) pr.write(body);
    pr.end();
  });
}

// ── /api/* proxy ────────────────────────────────────────────────
// Uses the bearer from the cookie-bound session. Client Authorization
// header is IGNORED to prevent token smuggling.
async function proxyGroww(req, res, method, apiPath, bodyStr, session) {
  const opts = {
    hostname: GROWW_HOST,
    port:     443,
    path:     apiPath,
    method:   method,
    headers: {
      'Accept':        'application/json',
      'Content-Type':  'application/json',
      'X-API-VERSION': '1.0',
      'Authorization': 'Bearer ' + session.bearer,
    }
  };
  if (bodyStr) opts.headers['Content-Length'] = Buffer.byteLength(bodyStr);

  // Redacted access log — path + method only, never bodies
  console.log('[GROWW]', method, apiPath.split('?')[0]);

  try {
    const result = await upstreamRequest(opts, bodyStr, UPSTREAM_TIMEOUT_MS);
    cors(req, res); setNoStore(res);
    res.writeHead(result.statusCode || 502, { 'Content-Type': 'application/json' });
    res.end(result.body);
  } catch (e) {
    console.error('[GROWW ERROR]', e.code || e.message);
    cors(req, res); setNoStore(res);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: true, message: 'Upstream unavailable' }));
  }
}

// ── Auth handlers ───────────────────────────────────────────────
function parseAuthBody(body) {
  let parsed;
  try { parsed = JSON.parse(body); }
  catch (_) { return { err: 'Invalid request body' }; }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { err: 'Invalid request body shape' };
  }
  return { ok: parsed };
}

function validAuthField(v) {
  return typeof v === 'string' &&
         v.length > 0 &&
         v.length <= MAX_AUTH_FIELD_LEN &&
         !/[\r\n]/.test(v);
}

async function handleTotpAuth(req, body, res) {
  const ip = getClientIp(req);

  const p = parseAuthBody(body);
  if (p.err) {
    cors(req, res); setNoStore(res);
    res.writeHead(400, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:p.err })); return;
  }
  const apiKey = (p.ok.api_key || '').trim();
  const totp   = (p.ok.totp    || '').trim();

  if (!validAuthField(apiKey) || !validAuthField(totp)) {
    cors(req, res); setNoStore(res);
    res.writeHead(400, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false,
      message:'api_key and totp required (api_key up to ' + MAX_AUTH_FIELD_LEN + ' chars, totp 6 digits)' })); return;
  }
  if (!/^\d{6}$/.test(totp)) {
    cors(req, res); setNoStore(res);
    res.writeHead(400, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:'TOTP must be exactly 6 digits' })); return;
  }

  // v68.2: rate limit AFTER local validation passes
  if (!checkRateLimit(ip)) {
    cors(req, res); setNoStore(res);
    res.writeHead(429, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:'Too many auth attempts. Try again in 15 minutes.' }));
    return;
  }

  const reqBody = JSON.stringify({ key_type: 'totp', totp: totp });
  const opts = {
    hostname: GROWW_HOST, port: 443,
    path: '/v1/token/api/access', method: 'POST',
    headers: {
      'Authorization':  'Bearer ' + apiKey,
      'Content-Type':   'application/json',
      'Accept':         'application/json',
      'X-API-VERSION':  '1.0',
      'Content-Length': Buffer.byteLength(reqBody),
    }
  };

  console.log('[AUTH] TOTP key=' + redactToken(apiKey));

  try {
    const result = await upstreamRequest(opts, reqBody, AUTH_UPSTREAM_TIMEOUT_MS);
    cors(req, res); setNoStore(res);
    let json = null;
    try { json = JSON.parse(result.body); } catch (_) {}
    const token = json && (json.token || (json.payload && json.payload.token) || (json.data && json.data.token));
    if (result.statusCode === 200 && token) {
      const sid = createSession(token, ip);
      console.log('[AUTH] TOTP OK session=' + sid.slice(0, 8) + '… bearer=' + redactToken(token));
      setSessionCookie(res, sid);
      res.writeHead(200, {'Content-Type':'application/json'});
      // Note: we intentionally do NOT return the bearer to the client.
      res.end(JSON.stringify({ ok:true, mode:'live' }));
    } else {
      const msg = (json && ((json.error && json.error.message) || json.message || json.error)) ||
                  ('TOTP auth failed (HTTP ' + result.statusCode + ')');
      console.log('[AUTH] TOTP FAIL status=' + result.statusCode);
      res.writeHead(401, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ ok:false, message: String(msg).slice(0, 200) }));
    }
  } catch (e) {
    console.error('[AUTH] TOTP network err', e.code || 'timeout');
    cors(req, res); setNoStore(res);
    res.writeHead(502, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:'Upstream unavailable' }));
  }
}

async function handleValidate(req, body, res) {
  const ip = getClientIp(req);

  const p = parseAuthBody(body);
  if (p.err) {
    cors(req, res); setNoStore(res);
    res.writeHead(400, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:p.err })); return;
  }
  const token = (p.ok.token || '').trim();
  if (!validAuthField(token)) {
    cors(req, res); setNoStore(res);
    res.writeHead(400, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false,
      message:'Token field invalid: must be a non-empty string up to ' + MAX_AUTH_FIELD_LEN + ' chars with no CR/LF' }));
    return;
  }

  // v68.2: rate limit only AFTER passing local validation, so a malformed
  // request doesn't burn the attempt budget.
  if (!checkRateLimit(ip)) {
    cors(req, res); setNoStore(res);
    res.writeHead(429, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:'Too many validation attempts. Try again in 15 minutes.' }));
    return;
  }

  const opts = {
    hostname: GROWW_HOST, port: 443,
    path: '/v1/holdings/user', method: 'GET',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept':        'application/json',
      'X-API-VERSION': '1.0',
    }
  };

  console.log('[VALIDATE] token=' + redactToken(token));

  try {
    const result = await upstreamRequest(opts, null, AUTH_UPSTREAM_TIMEOUT_MS);
    cors(req, res); setNoStore(res);
    if (result.statusCode === 200) {
      const sid = createSession(token, ip);
      console.log('[VALIDATE] OK session=' + sid.slice(0, 8) + '…');
      setSessionCookie(res, sid);
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ ok:true, mode:'live' }));
    } else {
      console.log('[VALIDATE] FAIL status=' + result.statusCode);
      res.writeHead(401, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ ok:false,
        message: 'Token expired or invalid. Generate a fresh token from groww.in → Settings → Trading APIs.' }));
    }
  } catch (e) {
    console.error('[VALIDATE] network err', e.code || 'timeout');
    cors(req, res); setNoStore(res);
    res.writeHead(502, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:'Upstream unavailable' }));
  }
}

// v75.5: auto-auth handler. No body required. Reads api_key + totp_secret from
// env, derives three candidate 6-digit codes (prev/curr/next 30s window), and
// tries them in order against /v1/token/api/access to absorb ≤30s clock drift.
// Falls through to the next candidate only on 401/403 (auth failure) so we
// never hammer the upstream on transient network errors.
async function handleTotpAutoAuth(req, body, res) {
  const ip = getClientIp(req);
  cors(req, res); setNoStore(res);

  if (!TOTP_AUTO_ENABLED) {
    res.writeHead(503, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false,
      message:'Auto-auth not configured. Set GROWW_API_KEY and GROWW_TOTP_SECRET in .env and restart the server.' }));
    return;
  }

  if (!checkRateLimit(ip)) {
    res.writeHead(429, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false, message:'Too many auth attempts. Try again in 15 minutes.' }));
    return;
  }

  let codes;
  try {
    codes = generateTotpWindow(ENV_GROWW_TOTP_SECRET);
  } catch (e) {
    console.error('[AUTH-AUTO] TOTP generation failed:', e.message);
    res.writeHead(500, {'Content-Type':'application/json'});
    res.end(JSON.stringify({ ok:false,
      message:'TOTP secret invalid — check GROWW_TOTP_SECRET is base32 (A–Z, 2–7).' }));
    return;
  }

  console.log('[AUTH-AUTO] key=' + redactToken(ENV_GROWW_API_KEY) + ' attempting ±1 TOTP window');

  let lastStatus = 0, lastBody = '';
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    const reqBody = JSON.stringify({ key_type: 'totp', totp: code });
    const opts = {
      hostname: GROWW_HOST, port: 443,
      path: '/v1/token/api/access', method: 'POST',
      headers: {
        'Authorization':  'Bearer ' + ENV_GROWW_API_KEY,
        'Content-Type':   'application/json',
        'Accept':         'application/json',
        'X-API-VERSION':  '1.0',
        'Content-Length': Buffer.byteLength(reqBody),
      }
    };

    let result;
    try {
      result = await upstreamRequest(opts, reqBody, AUTH_UPSTREAM_TIMEOUT_MS);
    } catch (e) {
      console.error('[AUTH-AUTO] network err', e.code || 'timeout');
      res.writeHead(502, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ ok:false, message:'Upstream unavailable' }));
      return;
    }

    let json = null;
    try { json = JSON.parse(result.body); } catch (_) {}
    const token = json && (json.token || (json.payload && json.payload.token) || (json.data && json.data.token));

    if (result.statusCode === 200 && token) {
      const sid = createSession(token, ip);
      const label = ['prev','curr','next'][i];
      console.log('[AUTH-AUTO] OK window=' + label + ' session=' + sid.slice(0, 8) + '… bearer=' + redactToken(token));
      setSessionCookie(res, sid);
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ ok:true, mode:'live' }));
      return;
    }

    lastStatus = result.statusCode;
    lastBody   = result.body;

    // Only retry on auth-style failures. Anything else (5xx, weird status) —
    // stop immediately; retrying won't help and may trigger lockout.
    if (result.statusCode !== 401 && result.statusCode !== 403) break;
  }

  let msg = 'TOTP auto-auth failed (HTTP ' + lastStatus + ')';
  try {
    const j = JSON.parse(lastBody);
    msg = (j && ((j.error && j.error.message) || j.message || j.error)) || msg;
  } catch (_) {}
  console.log('[AUTH-AUTO] FAIL status=' + lastStatus);
  res.writeHead(401, {'Content-Type':'application/json'});
  res.end(JSON.stringify({ ok:false, message: String(msg).slice(0, 200) }));
}


function handleLogout(req, res) {
  const sid = parseCookie(req.headers.cookie, SESSION_COOKIE);
  if (sid) destroySession(sid);
  cors(req, res); setNoStore(res);
  clearSessionCookie(res);
  res.writeHead(200, {'Content-Type':'application/json'});
  res.end(JSON.stringify({ ok:true }));
}

// ── Main request handler ────────────────────────────────────────
function handleRequest(req, res) {
  // Origin check for state-changing requests (CSRF guard).
  // POST/PUT/DELETE MUST send an Origin header from an allowed origin.
  // Missing Origin on state-changing requests is rejected to prevent
  // CSRF via <form> submissions which browsers may send without Origin.
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const origin = req.headers.origin;
    if (!origin || !isOriginAllowed(origin)) {
      cors(req, res); setNoStore(res);
      res.writeHead(403, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ error:true, message:'Origin not allowed' }));
      return;
    }
  }

  if (typeof req.url !== 'string' || req.url[0] !== '/') {
    res.writeHead(400); res.end('Bad request'); return;
  }

  let parsed;
  try { parsed = new URL(req.url, 'http://localhost'); }
  catch (_) { res.writeHead(400); res.end('Bad request'); return; }
  const pathname = parsed.pathname;

  if (req.method === 'OPTIONS') {
    cors(req, res); res.writeHead(204); res.end(); return;
  }

  // Static files
  if (req.method === 'GET' && !pathname.startsWith('/api/') && !pathname.startsWith('/auth/') && !pathname.startsWith('/ops/')) {
    serveStatic(pathname, res); return;
  }

  let body = '';
  let bodyBytes = 0;
  let bodyLimitExceeded = false;
  req.on('data', chunk => {
    if (bodyLimitExceeded) return;
    bodyBytes += chunk.length;
    if (bodyBytes > MAX_BODY_BYTES) {
      bodyLimitExceeded = true;
      cors(req, res); setNoStore(res);
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error:true, message:'Request body too large (max 1 MB)' }));
      req.destroy();
      return;
    }
    body += chunk;
  });
  req.on('end', async () => {
    if (bodyLimitExceeded) return;


    if (pathname.startsWith('/ops/')) {
      cors(req, res); setNoStore(res);
      const sid = parseCookie(req.headers.cookie, SESSION_COOKIE);
      const handled = handleOpsRoute(req, res, pathname, body, true, getSession, sid);
      if (handled !== false) return;
    }

    if (pathname === '/auth/token'     && req.method === 'POST') return handleTotpAuth(req, body, res);
    if (pathname === '/auth/totp-auto' && req.method === 'POST') return handleTotpAutoAuth(req, body, res);
    if (pathname === '/auth/validate'  && req.method === 'POST') return handleValidate(req, body, res);
    if (pathname === '/auth/logout'    && req.method === 'POST') return handleLogout(req, res);

    if (pathname.startsWith('/api/')) {
      const sid = parseCookie(req.headers.cookie, SESSION_COOKIE);
      const session = getSession(sid);
      if (!session) {
        cors(req, res); setNoStore(res);
        res.writeHead(401, {'Content-Type':'application/json'});
        res.end(JSON.stringify({ error:true, message:'Not authenticated' }));
        return;
      }
      const upstreamPathname = pathname.replace(/^\/api/, '');
      if (!isApiPathAllowed(upstreamPathname, req.method)) {
        cors(req, res); setNoStore(res);
        res.writeHead(403, {'Content-Type':'application/json'});
        res.end(JSON.stringify({ error:true, message:'Path not allowed: ' + upstreamPathname }));
        console.warn('[GROWW] BLOCKED', req.method, upstreamPathname);
        return;
      }
      const apiPath = upstreamPathname + parsed.search;
      return proxyGroww(req, res, req.method, apiPath, body || null, session);
    }

    res.writeHead(404); res.end('Not found');
  });
  req.on('error', () => { /* swallow; response already sent or client gone */ });
}

// ── TLS / bind-safety gate ──────────────────────────────────────
function isLoopbackHost(h) {
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

const TLS_CERT = process.env.TLS_CERT_PATH;
const TLS_KEY  = process.env.TLS_KEY_PATH;

let server;
if (TLS_CERT && TLS_KEY) {
  let cert, key;
  try {
    cert = fs.readFileSync(TLS_CERT);
    key  = fs.readFileSync(TLS_KEY);
  } catch (e) {
    console.error('[FATAL] Cannot read TLS cert/key:', e.message);
    process.exit(1);
  }
  server = https.createServer({ cert: cert, key: key }, handleRequest);
  console.log('[BOOT] TLS enabled');
} else {
  if (!isLoopbackHost(HOST) && process.env.ALLOW_INSECURE_BIND !== '1') {
    console.error('\n[FATAL] Refusing to bind to non-loopback host without TLS.');
    console.error('        HOST=' + HOST + ' but no TLS_CERT_PATH/TLS_KEY_PATH set.');
    console.error('        Either provide TLS cert + key, or set ALLOW_INSECURE_BIND=1');
    console.error('        (NOT recommended — plaintext credentials over the network).\n');
    process.exit(1);
  }
  server = http.createServer(handleRequest);
}

server.listen(PORT, HOST, () => {
  console.log('\n╔══════════════════════════════════════════════════════╗');
  console.log('║   GROWW ALGO TRADER — Server v68.10 (backtest parity)   ║');
  console.log('╠══════════════════════════════════════════════════════╣');
  console.log(('║   Local  →  http' + (TLS_CERT?'s':'') + '://' + HOST + ':' + PORT).padEnd(55) + '║');
  if (!isLoopbackHost(HOST)) {
    console.log('║   ⚠  Non-loopback bind — ensure firewall is tight   ║');
  }
  console.log('╚══════════════════════════════════════════════════════╝\n');
  if (TOTP_AUTO_ENABLED) {
    console.log('[AUTH-AUTO] armed — GROWW_API_KEY=' + redactToken(ENV_GROWW_API_KEY) +
                ' GROWW_TOTP_SECRET=(' + ENV_GROWW_TOTP_SECRET.length + ' chars)');
  } else {
    console.log('[AUTH-AUTO] NOT configured — set GROWW_API_KEY and GROWW_TOTP_SECRET in .env to enable auto-auth');
  }
});

// ── WebSocket server — browser feed relay ───────────────────────
// v66 changes:
//   • verifyClient: Origin allow-list + required session cookie
//   • `start` reads bearer from session store, NOT from client message
//   • per-IP connection cap
//   • heartbeat (ping/pong) with dead-peer termination
//   • maxPayload clamp
const wsConnsByIp = new Map();

const wss = new WebSocketServer({
  server: server,
  path: '/ws',
  maxPayload: WS_MAX_PAYLOAD,
  verifyClient: (info, cb) => {
    try {
      const origin = info.req.headers.origin || '';
      if (!isOriginAllowed(origin)) {
        console.warn('[WS] REJECT origin=' + origin);
        return cb(false, 403, 'Origin not allowed');
      }
      const sid = parseCookie(info.req.headers.cookie, SESSION_COOKIE);
      const session = getSession(sid);
      if (!session) {
        console.warn('[WS] REJECT no-session');
        return cb(false, 401, 'Not authenticated');
      }
      info.req._gs_session = session;
      info.req._gs_sid     = sid;

      const ip = info.req.socket.remoteAddress || 'unknown';
      const cur = wsConnsByIp.get(ip) || 0;
      if (cur >= WS_MAX_CONNS_PER_IP) {
        console.warn('[WS] REJECT conn-cap ip=' + ip);
        return cb(false, 429, 'Too many connections');
      }
      info.req._gs_ip = ip;
      return cb(true);
    } catch (_) {
      return cb(false, 500, 'verifyClient error');
    }
  }
});

function wsBroadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const client of wss.clients) {
    if (client.readyState === 1 /* OPEN */) {
      try { client.send(msg); } catch (_) {}
    }
  }
}

feed.onTick(function(tick) { wsBroadcast(tick); });

wss.on('connection', (ws, req) => {
  const ip = req._gs_ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  const session = req._gs_session;
  wsConnsByIp.set(ip, (wsConnsByIp.get(ip) || 0) + 1);
  ws._isAlive = true;
  ws.on('pong', () => { ws._isAlive = true; });
  console.log('[WS] connected ip=' + ip + ' session=' + (req._gs_sid||'').slice(0,8) + '…');

  try {
    ws.send(JSON.stringify({
      type: 'feed_status',
      connected: feed.isConnected(),
      reason: feed.isConnected() ? 'already_connected' : 'not_started'
    }));
  } catch (_) {}

  ws.on('message', async (raw) => {
    try {
    if (raw && raw.length > WS_MAX_PAYLOAD) {
      try { ws.send(JSON.stringify({ type:'error', message:'Message too large' })); } catch(_) {}
      return;
    }
    let msg;
    try { msg = JSON.parse(raw); }
    catch (_) { try { ws.send(JSON.stringify({ type:'error', message:'Invalid JSON' })); } catch(__){} return; }

    if (msg && msg.cmd === 'start') {
      const bearer = session && session.bearer;
      if (!bearer) {
        try { ws.send(JSON.stringify({ type:'error', message:'No active session' })); } catch(_){}
        return;
      }
      console.log('[WS] cmd:start (session bearer)');
      if (!ws._sawSubscribe) {
        console.warn('[WS] WARN: cmd:start before cmd:subscribe — client ordering bug?');
      }
      try { await feed.start(bearer); }
      catch (e) { console.error('[WS] feed.start error:', e.message); }

    } else if (msg && msg.cmd === 'subscribe') {
      if (!Array.isArray(msg.subs)) {
        try { ws.send(JSON.stringify({ type:'error', message:'subscribe requires subs array' })); } catch(_){}
        return;
      }
      const clean = [];
      for (const s of msg.subs) {
        if (!s || typeof s !== 'object') continue;
        if (s.type !== 'index' && s.type !== 'fno') continue;
        if (s.exchange && !/^[A-Z]{2,10}$/.test(String(s.exchange))) continue;
        if (s.symbol && !/^[A-Z0-9_.-]{1,40}$/i.test(String(s.symbol))) continue;
        if (s.index  && !/^[A-Z0-9_]{1,20}$/i.test(String(s.index))) continue;
        clean.push({
          type: s.type,
          index: s.index ? String(s.index).slice(0,20) : undefined,
          symbol: s.symbol ? String(s.symbol).slice(0,40) : undefined,
          exchange: s.exchange ? String(s.exchange).slice(0,10) : undefined,
        });
        if (clean.length > 50) break;
      }
      ws._sawSubscribe = true;
      console.log('[WS] cmd:subscribe —', clean.length, 'instruments');
      try { await feed.setSubscriptions(clean); }
      catch (e) { console.error('[WS] setSubscriptions error:', e.message); }

    } else if (msg && msg.cmd === 'stop') {
      console.log('[WS] cmd:stop');
      try { feed.stop(); } catch (_) {}

    } else {
      try { ws.send(JSON.stringify({ type:'error', message:'Unknown cmd' })); } catch(_){}
    }
    } catch (topErr) {
      console.error('[WS] Unhandled error in message handler:', topErr && topErr.message);
      try { ws.send(JSON.stringify({ type:'error', message:'Internal server error' })); } catch(_){}
    }
  });

  ws.on('close', () => {
    const left = (wsConnsByIp.get(ip) || 1) - 1;
    if (left <= 0) wsConnsByIp.delete(ip);
    else           wsConnsByIp.set(ip, left);
    console.log('[WS] disconnected ip=' + ip);
  });

  ws.on('error', () => { /* handled by close */ });
});

// Heartbeat — drop dead peers
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._isAlive === false) { try { ws.terminate(); } catch(_){}; continue; }
    ws._isAlive = false;
    try { ws.ping(); } catch (_) {}
  }
}, WS_HEARTBEAT_MS).unref();
