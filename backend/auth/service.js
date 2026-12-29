const { generateToken, hashToken } = require('./tokens');

const DAY = 24 * 60 * 60 * 1000;
const SESSION_MS = 30 * DAY;
const INVITE_MS = 7 * DAY;
const RESET_MS = 60 * 60 * 1000;
const SESSION_REFRESH_AFTER_MS = DAY;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,29}$/;
const RESERVED_USERNAMES = new Set(['admin', 'administrator', 'root', 'system', 'support', 'anonymous', 'moderator']);

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

function validateEmail(email) {
  if (!email) return 'Email is required';
  if (email.length > 254 || !EMAIL_RE.test(email)) return 'Enter a valid email address';
  return null;
}

function validateUsername(username, role = 'user') {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    return 'Username must be 3-30 characters: letters, numbers, dots, dashes and underscores, starting with a letter or number';
  }
  if (role !== 'admin' && RESERVED_USERNAMES.has(username.toLowerCase())) return 'That username is reserved';
  return null;
}

const DISPLAY_NAME_MAX = 40;

// Returns [cleaned value or null, error or null]. Blank clears it (the username is shown instead).
function cleanDisplayName(value) {
  if (value == null) return [null, null];
  if (typeof value !== 'string') return [null, 'Display name must be text'];
  const name = value.replace(/\s+/g, ' ').trim();
  if (!name) return [null, null];
  if (name.length > DISPLAY_NAME_MAX) return [null, `Display name must be ${DISPLAY_NAME_MAX} characters or fewer`];
  if (/[\u0000-\u001f\u007f<>]/.test(name)) return [null, 'Display name has characters that are not allowed'];
  return [name, null];
}

function parsePrefs(text) {
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

// What people see as someone's name: their display name, or their username.
const shownName = (row) => row.display_name || row.username;

const publicUser = (row) =>
  row
    ? {
        id: row.id,
        email: row.email,
        username: row.username,
        display_name: row.display_name || null,
        name: shownName(row),
        role: row.role,
        prefs: parsePrefs(row.prefs),
      }
    : null;

// ---- sessions ----

async function createSession(db, userId, now = Date.now()) {
  const token = generateToken();
  await db.run(
    'INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [hashToken(token), userId, now, now, now + SESSION_MS]
  );
  return token;
}

// Returns the active user for a session cookie value, or null. Sessions slide:
// each day of use pushes the expiry out another 30 days.
async function getSessionUser(db, token, now = Date.now()) {
  if (!token) return null;
  const id = hashToken(token);
  const row = await db.get(
    `SELECT u.*, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ? AND u.status = 'active'`,
    [id, now]
  );
  if (!row) return null;
  if (now - row.last_seen_at > SESSION_REFRESH_AFTER_MS) {
    await db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', [now, now + SESSION_MS, id]);
    row.session_extended = true; // the cookie needs the new expiry too (see loadUser)
  }
  return row;
}

const deleteSession = (db, token) => db.run('DELETE FROM sessions WHERE id = ?', [hashToken(token)]);

function deleteUserSessions(db, userId, exceptToken) {
  if (exceptToken) return db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', [userId, hashToken(exceptToken)]);
  return db.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

// ---- invite / reset tokens ----

// Issues a fresh single-use token, voiding any earlier unused one of the same type.
async function issueToken(db, userId, type, ttlMs, now = Date.now()) {
  await db.run('UPDATE user_tokens SET used_at = ? WHERE user_id = ? AND type = ? AND used_at IS NULL', [now, userId, type]);
  const token = generateToken();
  await db.run('INSERT INTO user_tokens (user_id, type, token_hash, expires_at) VALUES (?, ?, ?, ?)', [userId, type, hashToken(token), now + ttlMs]);
  return token;
}

// Looks a token up without using it up, so a form can be validated before the
// link is spent. Returns { tokenId, user } or null.
async function peekToken(db, token, type, now = Date.now()) {
  if (!token || typeof token !== 'string') return null;
  const row = await db.get(
    `SELECT t.id AS token_id, u.* FROM user_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ? AND t.type = ? AND t.used_at IS NULL AND t.expires_at > ?`,
    [hashToken(token), type, now]
  );
  if (!row) return null;
  const { token_id: tokenId, ...user } = row;
  return { tokenId, user };
}

// Atomically spends a token; false if someone else already did.
async function consumeToken(db, tokenId, now = Date.now()) {
  const result = await db.run('UPDATE user_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', [now, tokenId]);
  return result.changes === 1;
}

// ---- users ----

const findUserByIdentifier = (db, identifier) => {
  const id = String(identifier || '').trim();
  return id ? db.get('SELECT * FROM users WHERE email = ? OR username = ?', [id, id]) : Promise.resolve(undefined);
};

async function createInvitedUser(db, { email, role = 'user', createdBy = null }) {
  const result = await db.run('INSERT INTO users (email, role, status, created_by) VALUES (?, ?, ?, ?)', [email, role, 'invited', createdBy]);
  return result.lastID;
}

const countUsers = async (db) => (await db.get('SELECT COUNT(*) AS n FROM users')).n;

// The first admin adopts everything that existed before accounts: recipes
// become theirs, their old single rating becomes their rating, and the old
// notes become their first comment. Safe to re-run: it only touches
// recipes that still have no owner.
async function adoptLegacyData(db, adminId) {
  return db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO comments (recipe_id, user_id, body, created_at, updated_at)
       SELECT id, ?, TRIM(notes), created_at, created_at FROM recipes
       WHERE owner_id IS NULL AND notes IS NOT NULL AND TRIM(notes) != ''`,
      [adminId]
    );
    await tx.run(
      `INSERT OR IGNORE INTO ratings (recipe_id, user_id, value)
       SELECT id, ?, rating FROM recipes WHERE owner_id IS NULL AND rating BETWEEN 1 AND 5`,
      [adminId]
    );
    const result = await tx.run('UPDATE recipes SET owner_id = ? WHERE owner_id IS NULL', [adminId]);
    return result.changes;
  });
}

module.exports = {
  SESSION_MS, INVITE_MS, RESET_MS,
  normalizeEmail, validateEmail, validateUsername, cleanDisplayName, parsePrefs, shownName, publicUser,
  createSession, getSessionUser, deleteSession, deleteUserSessions,
  issueToken, peekToken, consumeToken,
  findUserByIdentifier, createInvitedUser, countUsers, adoptLegacyData,
};
