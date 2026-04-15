
const fs = require('fs');
const path = require('path');

const OPS_DIR = path.join(__dirname, '..', '..', 'ops_runtime');
const EVENTS_FILE = path.join(OPS_DIR, 'events.jsonl');
const MAX_EVENTS = 500;

function ensureDir() {
  try { fs.mkdirSync(OPS_DIR, { recursive: true }); } catch (_) {}
}
ensureDir();

const state = {
  startedAt: Date.now(),
  mode: 'SIM',
  risk: {
    dailyLossR: -3,
    dailyGainR: 5,
    maxTrades: 6,
    staleTickMs: 3000,
    executionLatchMs: 3000,
  },
  latestClientHeartbeat: 0,
  latestClientState: null,
  lastEventAt: 0,
  eventCounts: {},
  recentEvents: [],
};

function boundedPush(arr, item, max) {
  arr.push(item);
  if (arr.length > max) arr.splice(0, arr.length - max);
}

function appendEventFile(evt) {
  try {
    fs.appendFileSync(EVENTS_FILE, JSON.stringify(evt) + '\n');
  } catch (_) {}
}

function normalizeEvent(evt) {
  const now = Date.now();
  const type = String((evt && evt.type) || 'UNKNOWN').slice(0, 64);
  return {
    ts: now,
    iso: new Date(now).toISOString(),
    type,
    source: String((evt && evt.source) || 'ui').slice(0, 64),
    side: String((evt && evt.side) || '').slice(0, 16),
    symbol: String((evt && evt.symbol) || '').slice(0, 64),
    reason: String((evt && evt.reason) || '').slice(0, 300),
    setup: String((evt && evt.setup) || '').slice(0, 64),
    mode: String((evt && evt.mode) || '').slice(0, 16),
    payload: evt && evt.payload && typeof evt.payload === 'object' ? evt.payload : {},
  };
}

function recordEvent(evt) {
  const clean = normalizeEvent(evt);
  state.lastEventAt = clean.ts;
  state.eventCounts[clean.type] = (state.eventCounts[clean.type] || 0) + 1;
  boundedPush(state.recentEvents, clean, MAX_EVENTS);
  appendEventFile(clean);
  if (clean.type === 'HEARTBEAT') {
    state.latestClientHeartbeat = clean.ts;
    state.latestClientState = clean.payload || null;
  }
  return clean;
}

function updateMode(mode) {
  const next = String(mode || '').toUpperCase();
  if (next === 'SIM' || next === 'LIVE') state.mode = next;
  return state.mode;
}

function updateRisk(partial) {
  if (!partial || typeof partial !== 'object') return state.risk;
  const next = { ...state.risk };
  for (const k of Object.keys(next)) {
    if (partial[k] === undefined) continue;
    const v = Number(partial[k]);
    if (Number.isFinite(v)) next[k] = v;
  }
  state.risk = next;
  return state.risk;
}

function getMetrics() {
  return {
    uptimeSec: Math.round((Date.now() - state.startedAt) / 1000),
    mode: state.mode,
    risk: state.risk,
    lastEventAt: state.lastEventAt,
    latestClientHeartbeat: state.latestClientHeartbeat,
    eventCounts: state.eventCounts,
    recentEventCount: state.recentEvents.length,
  };
}

function getHealth() {
  const now = Date.now();
  const hbAgeMs = state.latestClientHeartbeat ? now - state.latestClientHeartbeat : null;
  return {
    ok: hbAgeMs === null ? true : hbAgeMs <= state.risk.staleTickMs * 3,
    serverTime: new Date(now).toISOString(),
    uptimeSec: Math.round((now - state.startedAt) / 1000),
    mode: state.mode,
    heartbeatAgeMs: hbAgeMs,
    lastEventAt: state.lastEventAt,
    latestClientState: state.latestClientState,
  };
}

function getRecentEvents(limit) {
  const n = Math.max(1, Math.min(Number(limit) || 50, 200));
  return state.recentEvents.slice(-n);
}

module.exports = {
  recordEvent,
  updateMode,
  updateRisk,
  getMetrics,
  getHealth,
  getRecentEvents,
  state,
};
