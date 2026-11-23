const crypto = require('crypto');

const COOKIE_NAME = 'recipe_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest();
}

function parseCookies(header) {
  const cookies = {};
  (header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) cookies[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return cookies;
}

// Shared-password auth. With no password configured, everything is open (so
// local development is unchanged). Sessions are stateless HMAC-signed cookies
// keyed off the password, so changing the password signs everyone out.
function createAuth(password, { now = Date.now } = {}) {
  const enabled = Boolean(password);
  const key = sha256(`recipe-session:${password}`);
  const failures = new Map(); // ip -> { count, resetAt }

  const mac = (payload) => crypto.createHmac('sha256', key).update(payload).digest('hex');

  function issueToken() {
    const expires = String(now() + SESSION_MS);
    return `${expires}.${mac(expires)}`;
  }

  function tokenIsValid(token) {
    if (!token) return false;
    const [expires, sig] = token.split('.');
    if (!expires || !sig || !/^\d+$/.test(expires)) return false;
    const expected = Buffer.from(mac(expires));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
    return Number(expires) > now();
  }

  const isAuthenticated = (req) => !enabled || tokenIsValid(parseCookies(req.headers.cookie)[COOKIE_NAME]);

  function setCookie(res, req, value, maxAgeMs) {
    const parts = [`${COOKIE_NAME}=${value}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
    if (req.secure) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  function tooManyFailures(ip) {
    const entry = failures.get(ip);
    if (!entry) return false;
    if (entry.resetAt <= now()) {
      failures.delete(ip);
      return false;
    }
    return entry.count >= MAX_FAILURES;
  }

  function recordFailure(ip) {
    const entry = failures.get(ip);
    if (entry && entry.resetAt > now()) entry.count += 1;
    else failures.set(ip, { count: 1, resetAt: now() + FAILURE_WINDOW_MS });
  }

  function login(req, res) {
    if (!enabled) return res.json({ authRequired: false, authenticated: true });
    if (tooManyFailures(req.ip)) {
      return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    }
    const given = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!crypto.timingSafeEqual(sha256(given), sha256(password))) {
      recordFailure(req.ip);
      return res.status(401).json({ error: 'Incorrect password' });
    }
    failures.delete(req.ip);
    setCookie(res, req, issueToken(), SESSION_MS);
    res.json({ authRequired: true, authenticated: true });
  }

  function logout(req, res) {
    setCookie(res, req, '', 0);
    res.json({ message: 'Logged out' });
  }

  function session(req, res) {
    res.json({ authRequired: enabled, authenticated: isAuthenticated(req) });
  }

  function requireAuth(req, res, next) {
    if (isAuthenticated(req)) return next();
    res.status(401).json({ error: 'Login required' });
  }

  return { enabled, login, logout, session, requireAuth, isAuthenticated };
}

module.exports = { createAuth, COOKIE_NAME, MAX_FAILURES };
