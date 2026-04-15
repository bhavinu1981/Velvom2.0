/**
 * totp.js — RFC 6238 TOTP code generator (HMAC-SHA1, 30s step, 6 digits).
 *
 * Zero-dependency: uses only Node's built-in `crypto`.
 * Accepts base32-encoded secrets (RFC 4648 alphabet A–Z, 2–7, optional `=`
 * padding, case-insensitive, whitespace ignored) — this is what Groww's QR
 * code encodes and what Google Authenticator expects.
 *
 * Exposes:
 *   generateTotpWindow(secretBase32)
 *     → [prevCode, currCode, nextCode] as 6-digit strings, for ±1 window
 *       retry against the upstream to absorb clock drift.
 *
 * Used by server.js /auth/totp-auto to derive the rotating 6-digit code
 * from a stored secret instead of asking the user to type it each login.
 */

'use strict';

const crypto = require('crypto');

// Decode RFC 4648 base32 (upper or lower case, strip whitespace and `=`).
// Returns a Buffer, or throws if input has characters outside the alphabet.
function base32Decode(input) {
  if (typeof input !== 'string') throw new Error('base32: input must be string');
  const clean = input.replace(/\s+/g, '').replace(/=+$/g, '').toUpperCase();
  if (clean.length === 0) throw new Error('base32: empty input');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = alphabet.indexOf(clean[i]);
    if (idx < 0) throw new Error('base32: invalid character at position ' + i);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  const buf = Buffer.from(out);
  // TOTP HMAC-SHA1 requires at least 10 bytes (80 bits) for security.
  // A truncated secret silently generates wrong codes that never match.
  if (buf.length < 10) {
    throw new Error('base32: decoded key too short (' + buf.length + ' bytes, minimum 10). Check GROWW_TOTP_SECRET is complete.');
  }
  return buf;
}

// Compute a TOTP code for a given step counter.
function totpAt(secretBuf, stepCounter) {
  // 8-byte big-endian counter
  const counter = Buffer.alloc(8);
  // Node Buffer doesn't do 64-bit BE natively prior to v12; split into hi/lo.
  // stepCounter fits in 32 bits for any realistic date, but do it properly anyway.
  const hi = Math.floor(stepCounter / 0x100000000);
  const lo = stepCounter >>> 0;
  counter.writeUInt32BE(hi, 0);
  counter.writeUInt32BE(lo, 4);

  const hmac = crypto.createHmac('sha1', secretBuf).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
      ((hmac[offset]     & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) <<  8) |
       (hmac[offset + 3] & 0xff);
  const code = (binCode % 1000000).toString().padStart(6, '0');
  return code;
}

// Return [prev, curr, next] 6-digit codes centered on the current 30s window.
// Used for ±1 step retry against the upstream — absorbs ≤30s clock drift.
function generateTotpWindow(secretBase32, nowMs) {
  const now  = typeof nowMs === 'number' ? nowMs : Date.now();
  const step = Math.floor(now / 1000 / 30);
  const key  = base32Decode(secretBase32);
  return [totpAt(key, step - 1), totpAt(key, step), totpAt(key, step + 1)];
}

module.exports = { generateTotpWindow, base32Decode, totpAt };
