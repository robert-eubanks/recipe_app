const express = require('express');
const { hashPassword, verifyPassword, burnVerifyTime, validatePassword } = require('./password');
const { createLimiter } = require('./rateLimit');
const { getSessionToken, setSessionCookie, requireUser, requireAdmin } = require('./middleware');
const svc = require('./service');

const FIFTEEN_MIN = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;
const BAD_LOGIN = 'Incorrect email/username or password';
const BAD_LINK_INVITE = 'This invitation link is invalid or has expired. Ask the administrator for a new one.';
const BAD_LINK_RESET = 'This password reset link is invalid or has expired. Request a new one.';

function createAuthRouter({ db, mailer, config }) {
  const router = express.Router();

  const loginByIp = createLimiter({ max: 20, windowMs: FIFTEEN_MIN });
  // Failures are counted per account *from one address*, so a stranger who knows
  // your username can't lock you out by guessing from elsewhere; a much higher
  // ceiling per account still stops a guesser who rotates addresses.
  const loginByAccountAndIp = createLimiter({ max: 10, windowMs: FIFTEEN_MIN });
  const loginByAccount = createLimiter({ max: 60, windowMs: FIFTEEN_MIN });
  const forgotByIp = createLimiter({ max: 10, windowMs: ONE_HOUR });
  const forgotByEmail = createLimiter({ max: 3, windowMs: ONE_HOUR });
  const tokenByIp = createLimiter({ max: 30, windowMs: FIFTEEN_MIN });

  const link = (path, token) => `${config.appUrl}${path}?token=${encodeURIComponent(token)}`;

  async function startSession(req, res, user) {
    const token = await svc.createSession(db, user.id);
    setSessionCookie(req, res, token, svc.SESSION_MS);
    await db.run('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
  }

  // Who am I? Always 200 so the app can check on load without a console error.
  router.get('/me', (req, res) => {
    res.json({ user: svc.publicUser(req.user) });
  });

  router.post('/login', async (req, res, next) => {
    try {
      const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const accountKey = identifier.toLowerCase();

      const pairKey = `${accountKey}|${req.ip}`;
      if (loginByIp.isBlocked(req.ip) || loginByAccountAndIp.isBlocked(pairKey) || loginByAccount.isBlocked(accountKey)) {
        return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
      }

      const user = identifier && password.length <= 128 ? await svc.findUserByIdentifier(db, identifier) : undefined;
      let ok = false;
      if (user && user.password_hash) ok = await verifyPassword(user.password_hash, password);
      else await burnVerifyTime(password.slice(0, 128));

      if (!ok) {
        loginByIp.record(req.ip);
        loginByAccountAndIp.record(pairKey);
        loginByAccount.record(accountKey);
        return res.status(401).json({ error: BAD_LOGIN });
      }
      // Only someone who proved they know the password learns the account is off.
      if (user.status !== 'active') {
        return res.status(403).json({ error: 'This account has been disabled. Contact the administrator.' });
      }

      loginByAccountAndIp.clear(pairKey);
      await startSession(req, res, user);
      res.json({ user: svc.publicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const token = getSessionToken(req);
      if (token) await svc.deleteSession(db, token);
      setSessionCookie(req, res, '', 0);
      res.json({ message: 'Signed out' });
    } catch (err) {
      next(err);
    }
  });

  // ---- accepting an invitation ----

  router.get('/invite', async (req, res, next) => {
    try {
      if (tokenByIp.isBlocked(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
      const found = await svc.peekToken(db, req.query.token, 'invite');
      if (!found || found.user.status !== 'invited') {
        tokenByIp.record(req.ip);
        return res.status(400).json({ error: BAD_LINK_INVITE });
      }
      res.json({ email: found.user.email });
    } catch (err) {
      next(err);
    }
  });

  router.post('/accept-invite', async (req, res, next) => {
    try {
      if (tokenByIp.isBlocked(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
      const { token, username, password } = req.body || {};
      const found = await svc.peekToken(db, token, 'invite');
      if (!found || found.user.status !== 'invited') {
        tokenByIp.record(req.ip);
        return res.status(400).json({ error: BAD_LINK_INVITE });
      }
      const { user } = found;

      const usernameError = svc.validateUsername(username, user.role);
      if (usernameError) return res.status(400).json({ error: usernameError });
      const passwordError = validatePassword(password, { email: user.email, username });
      if (passwordError) return res.status(400).json({ error: passwordError });
      if (await db.get('SELECT 1 FROM users WHERE username = ? AND id != ?', [username, user.id])) {
        return res.status(409).json({ error: 'That username is taken. Choose another.' });
      }

      const hash = await hashPassword(password);
      // Spending the link and activating the account happen together: if anything
      // fails (say, the username was just taken) the link is not used up.
      const accepted = await db.transaction(async (tx) => {
        if (!(await svc.consumeToken(tx, found.tokenId))) return false;
        await tx.run(
          `UPDATE users SET username = ?, password_hash = ?, status = 'active', activated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'invited'`,
          [username, hash, user.id]
        );
        return true;
      });
      if (!accepted) return res.status(400).json({ error: BAD_LINK_INVITE });
      const active = await db.get('SELECT * FROM users WHERE id = ?', [user.id]);
      await startSession(req, res, active);
      res.status(201).json({ user: svc.publicUser(active) });
    } catch (err) {
      if (/UNIQUE constraint failed: users.username/.test(err.message)) {
        return res.status(409).json({ error: 'That username is taken. Choose another.' });
      }
      next(err);
    }
  });

  // ---- forgotten password ----

  async function sendResetLink(email) {
    const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user || user.status !== 'active') return;
    const token = await svc.issueToken(db, user.id, 'reset', svc.RESET_MS);
    await mailer.send({
      to: user.email,
      subject: 'Reset your Second Helpings password',
      text: `Hi ${user.username},\n\nSomeone (hopefully you) asked to reset your password. This link works once and expires in 1 hour:\n\n${link('/reset-password', token)}\n\nIf you didn't ask for this, you can ignore this email; your password hasn't changed.\n`,
    });
  }


  // Always answers the same way, whether or not the address belongs to an
  // account, so this can't be used to discover who has one.
  router.post('/forgot', async (req, res, next) => {
    try {
      const email = svc.normalizeEmail(req.body?.email);
      const reply = { message: 'If that address belongs to an account, a reset link is on its way.' };
      if (forgotByIp.isBlocked(req.ip) || forgotByEmail.isBlocked(email)) return res.json(reply);
      forgotByIp.record(req.ip);
      forgotByEmail.record(email);

      // Everything that depends on whether the account exists happens after the
      // reply is sent, so how long this takes can't reveal who has an account.
      if (email) {
        res.json(reply);
        sendResetLink(email).catch((err) => console.error('Could not send password reset email:', err.message));
        return;
      }
      res.json(reply);
    } catch (err) {
      next(err);
    }
  });

  router.get('/reset', async (req, res, next) => {
    try {
      if (tokenByIp.isBlocked(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
      const found = await svc.peekToken(db, req.query.token, 'reset');
      if (!found || found.user.status !== 'active') {
        tokenByIp.record(req.ip);
        return res.status(400).json({ error: BAD_LINK_RESET });
      }
      res.json({ username: found.user.username });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset', async (req, res, next) => {
    try {
      if (tokenByIp.isBlocked(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
      const { token, password } = req.body || {};
      const found = await svc.peekToken(db, token, 'reset');
      if (!found || found.user.status !== 'active') {
        tokenByIp.record(req.ip);
        return res.status(400).json({ error: BAD_LINK_RESET });
      }
      const { user } = found;
      const passwordError = validatePassword(password, { email: user.email, username: user.username });
      if (passwordError) return res.status(400).json({ error: passwordError });

      const hash = await hashPassword(password);
      const changed = await db.transaction(async (tx) => {
        if (!(await svc.consumeToken(tx, found.tokenId))) return false;
        await tx.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
        // Anyone holding an old session (including whoever knew the old password) is signed out.
        await tx.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
        return true;
      });
      if (!changed) return res.status(400).json({ error: BAD_LINK_RESET });
      await mailer.send({
        to: user.email,
        subject: 'Your Second Helpings password was changed',
        text: `Hi ${user.username},\n\nYour password was just changed. If this wasn't you, contact the administrator right away.\n`,
      });
      res.json({ message: 'Password updated. Please sign in.' });
    } catch (err) {
      next(err);
    }
  });

  // ---- your profile: username and display name ----

  router.patch('/profile', requireUser, async (req, res, next) => {
    try {
      const body = req.body || {};
      const updates = {};

      if ('username' in body) {
        const username = typeof body.username === 'string' ? body.username.trim() : body.username;
        const usernameError = svc.validateUsername(username, req.user.role);
        if (usernameError) return res.status(400).json({ error: usernameError });
        if (username !== req.user.username) {
          if (await db.get('SELECT 1 FROM users WHERE username = ? AND id != ?', [username, req.user.id])) {
            return res.status(409).json({ error: 'That username is taken. Choose another.' });
          }
          updates.username = username;
        }
      }

      if ('display_name' in body) {
        const [displayName, nameError] = svc.cleanDisplayName(body.display_name);
        if (nameError) return res.status(400).json({ error: nameError });
        updates.display_name = displayName;
      }

      const columns = Object.keys(updates);
      if (columns.length) {
        try {
          await db.run(
            `UPDATE users SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
            [...columns.map((c) => updates[c]), req.user.id]
          );
        } catch (err) {
          if (/UNIQUE constraint failed: users.username/.test(err.message)) {
            return res.status(409).json({ error: 'That username is taken. Choose another.' });
          }
          throw err;
        }
      }
      const fresh = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
      res.json({ user: svc.publicUser(fresh) });
    } catch (err) {
      next(err);
    }
  });

  // ---- your preferences, kept with your account so every device agrees ----
  // Only known keys with known values are stored; others are refused.
  const PREF_VALUES = { ui: ['alacarte', 'family'] };

  router.patch('/prefs', requireUser, async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
      if (!body || Object.keys(body).length === 0) return res.status(400).json({ error: 'Send at least one preference' });
      for (const [key, value] of Object.entries(body)) {
        if (!PREF_VALUES[key]) return res.status(400).json({ error: `Unknown preference: ${key}` });
        if (!PREF_VALUES[key].includes(value)) return res.status(400).json({ error: `${key} must be one of: ${PREF_VALUES[key].join(', ')}` });
      }
      const current = await db.get('SELECT prefs FROM users WHERE id = ?', [req.user.id]);
      const prefs = { ...svc.parsePrefs(current?.prefs), ...body };
      await db.run('UPDATE users SET prefs = ? WHERE id = ?', [JSON.stringify(prefs), req.user.id]);
      res.json({ prefs });
    } catch (err) {
      next(err);
    }
  });

  // ---- changing your own password ----

  router.post('/change-password', requireUser, async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (typeof currentPassword !== 'string' || !(await verifyPassword(req.user.password_hash, currentPassword.slice(0, 128)))) {
        return res.status(400).json({ error: 'Your current password is incorrect' });
      }
      const passwordError = validatePassword(newPassword, { email: req.user.email, username: req.user.username });
      if (passwordError) return res.status(400).json({ error: passwordError });
      if (newPassword === currentPassword) return res.status(400).json({ error: 'Choose a password different from your current one' });

      await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(newPassword), req.user.id]);
      await svc.deleteUserSessions(db, req.user.id, getSessionToken(req)); // keep this device signed in
      await mailer.send({
        to: req.user.email,
        subject: 'Your Second Helpings password was changed',
        text: `Hi ${req.user.username},\n\nYour password was just changed. If this wasn't you, contact the administrator right away.\n`,
      });
      res.json({ message: 'Password updated' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function createAdminRouter({ db, mailer, config }) {
  const router = express.Router();
  router.use(requireAdmin);

  const link = (path, token) => `${config.appUrl}${path}?token=${encodeURIComponent(token)}`;
  // When no real mail server is configured the admin gets the link directly,
  // so they can pass it along themselves.
  const deliveryInfo = (sent, url) => (sent.delivered ? { emailSent: true } : { emailSent: false, link: url });

  async function sendInvite(user, inviterName) {
    const token = await svc.issueToken(db, user.id, 'invite', svc.INVITE_MS);
    const url = link('/accept-invite', token);
    const sent = await mailer.send({
      to: user.email,
      subject: "You're invited to Second Helpings",
      text: `${inviterName} invited you to Second Helpings.\n\nUse this link to choose your username and password. It works once and expires in 7 days:\n\n${url}\n`,
    });
    return deliveryInfo(sent, url);
  }

  const withCounts = `
    SELECT u.id, u.email, u.username, u.role, u.status, u.created_at, u.activated_at, u.last_login_at,
           (SELECT COUNT(*) FROM recipes r WHERE r.owner_id = u.id) AS recipe_count
    FROM users u`;

  router.get('/users', async (req, res, next) => {
    try {
      res.json(await db.all(`${withCounts} ORDER BY u.status = 'invited' DESC, LOWER(COALESCE(u.username, u.email))`));
    } catch (err) {
      next(err);
    }
  });

  router.post('/users', async (req, res, next) => {
    try {
      const email = svc.normalizeEmail(req.body?.email);
      const role = req.body?.role === 'admin' ? 'admin' : 'user';
      const emailError = svc.validateEmail(email);
      if (emailError) return res.status(400).json({ error: emailError });
      if (await db.get('SELECT 1 FROM users WHERE email = ?', [email])) {
        return res.status(409).json({ error: 'An account for that email already exists' });
      }
      const id = await svc.createInvitedUser(db, { email, role, createdBy: req.user.id });
      const delivery = await sendInvite({ id, email }, req.user.username);
      res.status(201).json({ user: await db.get(`${withCounts} WHERE u.id = ?`, [id]), ...delivery });
    } catch (err) {
      next(err);
    }
  });

  async function loadTarget(req, res) {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!user) res.status(404).json({ error: 'User not found' });
    return user;
  }

  router.post('/users/:id/resend-invite', async (req, res, next) => {
    try {
      const user = await loadTarget(req, res);
      if (!user) return;
      if (user.status !== 'invited') return res.status(400).json({ error: 'That person has already accepted their invitation' });
      res.json(await sendInvite(user, req.user.username));
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/:id/reset-link', async (req, res, next) => {
    try {
      const user = await loadTarget(req, res);
      if (!user) return;
      if (user.status !== 'active') return res.status(400).json({ error: 'Only active accounts can have their password reset' });
      const token = await svc.issueToken(db, user.id, 'reset', svc.RESET_MS);
      const url = link('/reset-password', token);
      const sent = await mailer.send({
        to: user.email,
        subject: 'Reset your Second Helpings password',
        text: `Hi ${user.username},\n\n${req.user.username} sent you a link to set a new password. It works once and expires in 1 hour:\n\n${url}\n`,
      });
      res.json(deliveryInfo(sent, url));
    } catch (err) {
      next(err);
    }
  });

  // Change someone's role, or disable / re-enable their account.
  router.patch('/users/:id', async (req, res, next) => {
    try {
      const user = await loadTarget(req, res);
      if (!user) return;
      const { role, status } = req.body || {};
      if (user.id === req.user.id) return res.status(400).json({ error: "You can't change your own role or status" });
      if (role !== undefined && !['admin', 'user'].includes(role)) return res.status(400).json({ error: 'Role must be admin or user' });
      if (status !== undefined && !['active', 'disabled'].includes(status)) return res.status(400).json({ error: 'Status must be active or disabled' });
      if (status !== undefined && user.status === 'invited') {
        return res.status(400).json({ error: 'That person has not accepted their invitation yet' });
      }

      // Never leave the app without an active administrator. The check and the
      // change are one statement, so two admins demoting each other at the same
      // moment can't both succeed.
      const LAST_ADMIN = "There must always be at least one active administrator";
      const keepsAnAdmin = `(SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active' AND id != ?) > 0`;
      if (role === 'user' && user.role === 'admin') {
        const r = await db.run(`UPDATE users SET role = 'user' WHERE id = ? AND ${keepsAnAdmin}`, [user.id, user.id]);
        if (r.changes === 0) return res.status(400).json({ error: LAST_ADMIN });
      } else if (role !== undefined) {
        await db.run('UPDATE users SET role = ? WHERE id = ?', [role, user.id]);
      }
      if (status === 'disabled' && user.role === 'admin' && role !== 'user') {
        const r = await db.run(`UPDATE users SET status = 'disabled' WHERE id = ? AND ${keepsAnAdmin}`, [user.id, user.id]);
        if (r.changes === 0) return res.status(400).json({ error: LAST_ADMIN });
        await svc.deleteUserSessions(db, user.id);
      } else if (status !== undefined) {
        await db.run('UPDATE users SET status = ? WHERE id = ?', [status, user.id]);
        if (status === 'disabled') await svc.deleteUserSessions(db, user.id); // signs them out everywhere, immediately
      }
      res.json({ user: await db.get(`${withCounts} WHERE u.id = ?`, [user.id]) });
    } catch (err) {
      next(err);
    }
  });

  // Only an invitation that was never accepted can be removed; people with an
  // account are disabled instead, so their recipes and comments keep their author.
  router.delete('/users/:id', async (req, res, next) => {
    try {
      const user = await loadTarget(req, res);
      if (!user) return;
      if (user.status !== 'invited') return res.status(400).json({ error: 'Only pending invitations can be removed. Disable the account instead.' });
      await db.run('DELETE FROM users WHERE id = ?', [user.id]);
      res.json({ message: 'Invitation removed' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createAuthRouter, createAdminRouter };
