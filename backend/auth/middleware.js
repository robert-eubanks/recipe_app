const { getSessionUser, SESSION_MS } = require('./service');

const COOKIE_NAME = 'recipe_session';

function parseCookies(header) {
  const cookies = {};
  (header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) cookies[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return cookies;
}

const getSessionToken = (req) => parseCookies(req.headers.cookie)[COOKIE_NAME];

// HttpOnly keeps scripts from reading it; SameSite=Lax stops other sites from
// making the browser send it on cross-site POST/PUT/DELETE requests (CSRF).
function setSessionCookie(req, res, token, maxAgeMs) {
  const parts = [`${COOKIE_NAME}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
  if (req.secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// Attaches req.user (the signed-in, active user) when the session cookie is valid.
// When the session was just extended, the cookie is re-sent with the same new
// expiry; otherwise it would lapse 30 days after signing in, however often the
// app is used. Not on photos: those responses are cached by the browser.
function loadUser(db) {
  return async (req, res, next) => {
    try {
      const token = getSessionToken(req);
      const row = await getSessionUser(db, token);
      if (row?.session_extended && req.baseUrl === '/api') setSessionCookie(req, res, token, SESSION_MS);
      req.user = row || null;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function requireUser(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: 'Please sign in' });
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrators only' });
  next();
}

module.exports = { COOKIE_NAME, getSessionToken, setSessionCookie, loadUser, requireUser, requireAdmin };
