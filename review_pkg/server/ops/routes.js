
const store = require('./store');

function sendJson(res, code, payload) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function parseJson(body) {
  if (!body) return {};
  try { return JSON.parse(body); } catch (_) { return null; }
}

function handleOpsRoute(req, res, pathname, body, sessionRequired, getSession, sid) {
  const publicReadPath =
    pathname === '/ops/health' ||
    pathname === '/ops/ready' ||
    pathname === '/ops/metrics';

  const publicEventPath = pathname === '/ops/events';
  // /ops/events GET and POST are both public — they are telemetry endpoints
  // used by runtime-ops.js (heartbeats) and ui.js (signal audit, order fills)
  // in all modes including DEMO where no session exists. The store already
  // validates/normalizes event shape and caps array size. Config mutation
  // endpoints (/ops/config/*) remain authenticated.
  const sessionNeeded =
    sessionRequired &&
    !publicReadPath &&
    !(publicEventPath && (req.method === 'GET' || req.method === 'POST'));

  if (sessionNeeded) {
    const session = getSession(sid);
    if (!session) return sendJson(res, 401, { ok: false, message: 'Not authenticated' });
  }

  if (pathname === '/ops/health' || pathname === '/ops/ready') {
    return sendJson(res, 200, store.getHealth());
  }
  if (pathname === '/ops/metrics' && req.method === 'GET') {
    return sendJson(res, 200, store.getMetrics());
  }
  if (pathname === '/ops/events' && req.method === 'GET') {
    const url = new URL(req.url, 'http://localhost');
    return sendJson(res, 200, { ok: true, items: store.getRecentEvents(url.searchParams.get('limit')) });
  }
  if (pathname === '/ops/events' && req.method === 'POST') {
    const data = parseJson(body);
    if (!data) return sendJson(res, 400, { ok: false, message: 'Invalid JSON' });
    return sendJson(res, 200, { ok: true, item: store.recordEvent(data) });
  }
  if (pathname === '/ops/config' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, mode: store.state.mode, risk: store.state.risk });
  }
  if (pathname === '/ops/config/mode' && req.method === 'POST') {
    const data = parseJson(body);
    if (!data) return sendJson(res, 400, { ok: false, message: 'Invalid JSON' });
    return sendJson(res, 200, { ok: true, mode: store.updateMode(data.mode) });
  }
  if (pathname === '/ops/config/risk' && req.method === 'POST') {
    const data = parseJson(body);
    if (!data) return sendJson(res, 400, { ok: false, message: 'Invalid JSON' });
    return sendJson(res, 200, { ok: true, risk: store.updateRisk(data) });
  }
  return false;
}

module.exports = { handleOpsRoute };
