const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const { startServer, createClient, BACKEND_DIR } = require('./test-helpers/server');

const ADMIN_EMAIL = 'owner@example.com';
const STRONG = 'correct horse battery staple';
const STRONG2 = 'another unrelated passphrase';

let server;
let admin; // signed-in admin client

// Creates a user through the real invite flow and returns a client signed in as them.
async function makeUser(email, username, password = STRONG) {
  const res = await admin.post('/api/admin/users', { email });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  const client = createClient(server.base);
  const accepted = await client.post('/api/auth/accept-invite', { token: server.tokenFor(email), username, password });
  assert.strictEqual(accepted.status, 201, JSON.stringify(accepted.body));
  return client;
}

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL } });
  admin = createClient(server.base);
});
test.after(() => server.close());

test('everything except health and sign-in requires an account', async () => {
  const anon = createClient(server.base);
  assert.strictEqual((await anon.get('/api/health')).status, 200);
  assert.deepStrictEqual((await anon.get('/api/auth/me')).body, { user: null });
  for (const url of ['/api/recipes', '/api/categories', '/api/admin/users', '/uploads/x.jpg']) {
    assert.strictEqual((await anon.get(url)).status, 401, url);
  }
});

test('the first admin is created as an invitation, with an email, not a password', async () => {
  const mails = server.mailsTo(ADMIN_EMAIL);
  assert.strictEqual(mails.length, 1);
  assert.match(mails[0].text, /http:\/\/app\.test\/accept-invite\?token=/);
  assert.ok(/created administrator invitation/i.test(server.log()));
});

test('accepting the invitation validates username and password, then signs in', async () => {
  const token = server.tokenFor(ADMIN_EMAIL);
  const c = createClient(server.base);
  assert.deepStrictEqual((await c.get(`/api/auth/invite?token=${token}`)).body, { email: ADMIN_EMAIL });

  assert.strictEqual((await c.post('/api/auth/accept-invite', { token, username: 'x', password: STRONG })).status, 400);
  assert.strictEqual((await c.post('/api/auth/accept-invite', { token, username: 'owner', password: 'short' })).status, 400);
  const weak = await c.post('/api/auth/accept-invite', { token, username: 'owner', password: 'password123' });
  assert.match(weak.body.error, /too common/);
  const sameAsEmail = await c.post('/api/auth/accept-invite', { token, username: 'owner', password: 'owner@example.com' });
  assert.strictEqual(sameAsEmail.status, 400);
  // Failed attempts must not spend the link.
  assert.strictEqual((await c.get(`/api/auth/invite?token=${token}`)).status, 200);

  const ok = await admin.post('/api/auth/accept-invite', { token, username: 'owner', password: STRONG });
  assert.strictEqual(ok.status, 201);
  assert.deepStrictEqual({ ...ok.body.user, id: undefined }, {
    id: undefined, email: ADMIN_EMAIL, username: 'owner', display_name: null, name: 'owner', role: 'admin', prefs: {},
  });
  assert.match(admin.cookie, /^recipe_session=/);
  assert.strictEqual((await admin.get('/api/auth/me')).body.user.username, 'owner');
  assert.strictEqual((await admin.get('/api/recipes')).status, 200);

  // One use only
  const again = await createClient(server.base).post('/api/auth/accept-invite', { token, username: 'owner2', password: STRONG });
  assert.strictEqual(again.status, 400);
});

test('passwords are stored as salted scrypt hashes and tokens only as hashes', async () => {
  const [user] = await server.sql('SELECT password_hash FROM users WHERE email = ?', [ADMIN_EMAIL]);
  assert.match(user.password_hash, /^scrypt\$32768\$8\$3\$/);
  assert.ok(!user.password_hash.includes(STRONG));
  const token = server.tokenFor(ADMIN_EMAIL);
  const rows = await server.sql('SELECT token_hash FROM user_tokens');
  assert.ok(rows.every((r) => r.token_hash !== token && r.token_hash.length === 64));
  const sessions = await server.sql('SELECT id FROM sessions');
  assert.ok(sessions.every((s) => !admin.cookie.includes(s.id) && s.id.length === 64));
});

test('sign in works with email or username (any case); wrong credentials are indistinguishable', async () => {
  for (const identifier of [ADMIN_EMAIL, 'owner', 'OWNER', 'Owner@Example.com']) {
    const c = createClient(server.base);
    const res = await c.post('/api/auth/login', { identifier, password: STRONG });
    assert.strictEqual(res.status, 200, identifier);
    assert.strictEqual(res.body.user.username, 'owner');
  }
  const wrongPassword = await createClient(server.base).post('/api/auth/login', { identifier: 'owner', password: 'wrong wrong wrong' });
  const unknownUser = await createClient(server.base).post('/api/auth/login', { identifier: 'nobody-here', password: 'wrong wrong wrong' });
  assert.strictEqual(wrongPassword.status, 401);
  assert.strictEqual(unknownUser.status, 401);
  assert.deepStrictEqual(wrongPassword.body, unknownUser.body);
});

test('the session cookie is HttpOnly and SameSite, and sign out ends it', async () => {
  const c = createClient(server.base);
  const res = await c.post('/api/auth/login', { identifier: 'owner', password: STRONG });
  const set = res.headers.get('set-cookie');
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.strictEqual((await c.get('/api/recipes')).status, 200);
  const old = c.cookie;
  await c.post('/api/auth/logout');
  assert.strictEqual((await c.get('/api/recipes')).status, 401);
  c.cookie = old; // replaying the old cookie must not work: the session is gone server-side
  assert.strictEqual((await c.get('/api/recipes')).status, 401);
});

// ---- admin: inviting and managing people ----

test('only admins can use the admin endpoints', async () => {
  const user = await makeUser('plain@example.com', 'plainjane');
  assert.strictEqual((await user.get('/api/admin/users')).status, 403);
  assert.strictEqual((await user.post('/api/admin/users', { email: 'x@example.com' })).status, 403);
  assert.strictEqual((await user.patch('/api/admin/users/1', { role: 'admin' })).status, 403);
});

test('an admin invites someone by email; it is a normal user until promoted', async () => {
  const res = await admin.post('/api/admin/users', { email: 'Newbie@Example.com' });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.user.email, 'newbie@example.com');
  assert.strictEqual(res.body.user.role, 'user');
  assert.strictEqual(res.body.user.status, 'invited');
  // Mail is captured, not delivered, so the admin is handed the link to pass along.
  assert.strictEqual(res.body.emailSent, false);
  assert.match(res.body.link, /^http:\/\/app\.test\/accept-invite\?token=/);
  assert.strictEqual(server.mailsTo('newbie@example.com').length, 1);
  // A pending invitation cannot sign in.
  assert.strictEqual((await createClient(server.base).post('/api/auth/login', { identifier: 'newbie@example.com', password: STRONG })).status, 401);
});

test('duplicate and invalid emails are rejected', async () => {
  assert.strictEqual((await admin.post('/api/admin/users', { email: 'NEWBIE@example.com' })).status, 409);
  assert.strictEqual((await admin.post('/api/admin/users', { email: 'not-an-email' })).status, 400);
  assert.strictEqual((await admin.post('/api/admin/users', {})).status, 400);
});

test('a taken username (any case) and the reserved ones are refused', async () => {
  const token = server.tokenFor('newbie@example.com');
  const c = createClient(server.base);
  assert.strictEqual((await c.post('/api/auth/accept-invite', { token, username: 'OWNER', password: STRONG })).status, 409);
  assert.match((await c.post('/api/auth/accept-invite', { token, username: 'administrator', password: STRONG })).body.error, /reserved/);
});

test('resending an invitation voids the earlier link', async () => {
  const email = 'resend@example.com';
  const created = await admin.post('/api/admin/users', { email });
  const first = server.tokenFor(email);
  const resent = await admin.post(`/api/admin/users/${created.body.user.id}/resend-invite`);
  assert.strictEqual(resent.status, 200);
  const second = server.tokenFor(email);
  assert.notStrictEqual(first, second);
  assert.strictEqual((await createClient(server.base).get(`/api/auth/invite?token=${first}`)).status, 400);
  assert.strictEqual((await createClient(server.base).get(`/api/auth/invite?token=${second}`)).status, 200);
});

test('an expired invitation link is rejected', async () => {
  const email = 'late@example.com';
  await admin.post('/api/admin/users', { email });
  const token = server.tokenFor(email);
  await server.sql('UPDATE user_tokens SET expires_at = ? WHERE user_id = (SELECT id FROM users WHERE email = ?)', [Date.now() - 1000, email]);
  assert.strictEqual((await createClient(server.base).get(`/api/auth/invite?token=${token}`)).status, 400);
});

test('only pending invitations can be removed', async () => {
  const created = await admin.post('/api/admin/users', { email: 'oops@example.com' });
  assert.strictEqual((await admin.delete(`/api/admin/users/${created.body.user.id}`)).status, 200);
  const users = (await admin.get('/api/admin/users')).body;
  assert.ok(!users.some((u) => u.email === 'oops@example.com'));
  const owner = users.find((u) => u.username === 'owner');
  assert.strictEqual((await admin.delete(`/api/admin/users/${owner.id}`)).status, 400);
});

test('admins can promote, and an admin cannot change their own role or status', async () => {
  const user = await makeUser('promote@example.com', 'promoted');
  const list = (await admin.get('/api/admin/users')).body;
  const target = list.find((u) => u.username === 'promoted');
  const owner = list.find((u) => u.username === 'owner');

  assert.strictEqual((await user.get('/api/admin/users')).status, 403);
  assert.strictEqual((await admin.patch(`/api/admin/users/${target.id}`, { role: 'admin' })).body.user.role, 'admin');
  assert.strictEqual((await user.get('/api/admin/users')).status, 200, 'promotion takes effect immediately');
  assert.strictEqual((await admin.patch(`/api/admin/users/${target.id}`, { role: 'user' })).body.user.role, 'user');

  assert.strictEqual((await admin.patch(`/api/admin/users/${owner.id}`, { role: 'user' })).status, 400);
  assert.strictEqual((await admin.patch(`/api/admin/users/${owner.id}`, { status: 'disabled' })).status, 400);
  assert.strictEqual((await admin.patch(`/api/admin/users/${target.id}`, { role: 'superuser' })).status, 400);
});

test('disabling an account signs them out at once and blocks sign-in', async () => {
  const user = await makeUser('leaver@example.com', 'leaver');
  const target = (await admin.get('/api/admin/users')).body.find((u) => u.username === 'leaver');
  assert.strictEqual((await user.get('/api/recipes')).status, 200);

  await admin.patch(`/api/admin/users/${target.id}`, { status: 'disabled' });
  assert.strictEqual((await user.get('/api/recipes')).status, 401);
  // Only someone who knows the password is told it's disabled; others get the generic error.
  const right = await createClient(server.base).post('/api/auth/login', { identifier: 'leaver', password: STRONG });
  assert.strictEqual(right.status, 403);
  assert.match(right.body.error, /disabled/);
  const wrong = await createClient(server.base).post('/api/auth/login', { identifier: 'leaver', password: 'wrong wrong wrong' });
  assert.strictEqual(wrong.status, 401);

  await admin.patch(`/api/admin/users/${target.id}`, { status: 'active' });
  assert.strictEqual((await createClient(server.base).post('/api/auth/login', { identifier: 'leaver', password: STRONG })).status, 200);
});

// ---- forgotten and changed passwords ----

test('forgot-password answers identically for known and unknown addresses', async () => {
  await makeUser('forgetful@example.com', 'forgetful');
  const before = server.mailsTo('forgetful@example.com').length;
  const unknown = await createClient(server.base).post('/api/auth/forgot', { email: 'ghost@example.com' });
  const known = await createClient(server.base).post('/api/auth/forgot', { email: 'forgetful@example.com' });
  assert.strictEqual(known.status, 200);
  assert.deepStrictEqual(known.body, unknown.body);
  // The email goes out after the reply (so timing can't reveal who has an
  // account), so wait for it. The unknown address was asked about first, so
  // by the time this arrives its lookup has had the same chance to send one.
  await server.waitForMails('forgetful@example.com', before + 1);
  assert.ok(server.mailsTo('forgetful@example.com').some((m) => /Reset your/.test(m.subject)));
  assert.strictEqual(server.mailsTo('ghost@example.com').length, 0);
});

test('a reset link sets a new password once, signs out every session, and is announced by email', async () => {
  const email = 'resetme@example.com';
  const device = await makeUser(email, 'resetme');
  assert.strictEqual((await device.get('/api/recipes')).status, 200);

  const before = server.mailsTo(email).length;
  await createClient(server.base).post('/api/auth/forgot', { email });
  await server.waitForMails(email, before + 1);
  const token = server.tokenFor(email);
  const c = createClient(server.base);
  assert.deepStrictEqual((await c.get(`/api/auth/reset?token=${token}`)).body, { username: 'resetme' });

  assert.strictEqual((await c.post('/api/auth/reset', { token, password: 'short' })).status, 400);
  assert.strictEqual((await c.get(`/api/auth/reset?token=${token}`)).status, 200, 'a rejected password does not spend the link');
  assert.strictEqual((await c.post('/api/auth/reset', { token, password: STRONG2 })).status, 200);

  assert.strictEqual((await c.post('/api/auth/reset', { token, password: STRONG2 })).status, 400, 'single use');
  assert.strictEqual((await device.get('/api/recipes')).status, 401, 'old sessions are gone');
  assert.strictEqual((await createClient(server.base).post('/api/auth/login', { identifier: 'resetme', password: STRONG })).status, 401);
  assert.strictEqual((await createClient(server.base).post('/api/auth/login', { identifier: 'resetme', password: STRONG2 })).status, 200);
  assert.ok(server.mailsTo(email).some((m) => /was changed/.test(m.subject)));
});

test('a newer reset link voids the older one, and expired links fail', async () => {
  const email = 'twice@example.com';
  await makeUser(email, 'twice');
  const base = server.mailsTo(email).length;
  await createClient(server.base).post('/api/auth/forgot', { email });
  await server.waitForMails(email, base + 1);
  const first = server.tokenFor(email);
  await createClient(server.base).post('/api/auth/forgot', { email });
  await server.waitForMails(email, base + 2);
  const second = server.tokenFor(email);
  assert.strictEqual((await createClient(server.base).get(`/api/auth/reset?token=${first}`)).status, 400);
  await server.sql("UPDATE user_tokens SET expires_at = ? WHERE type = 'reset' AND user_id = (SELECT id FROM users WHERE email = ?)", [Date.now() - 1, email]);
  assert.strictEqual((await createClient(server.base).get(`/api/auth/reset?token=${second}`)).status, 400);
});

test('an invitation token cannot be used as a reset token or vice versa', async () => {
  await admin.post('/api/admin/users', { email: 'cross@example.com' });
  const invite = server.tokenFor('cross@example.com');
  assert.strictEqual((await createClient(server.base).get(`/api/auth/reset?token=${invite}`)).status, 400);
  assert.strictEqual((await createClient(server.base).post('/api/auth/reset', { token: invite, password: STRONG })).status, 400);
});

test('admins can send a reset link to someone', async () => {
  const target = (await admin.get('/api/admin/users')).body.find((u) => u.username === 'forgetful');
  const res = await admin.post(`/api/admin/users/${target.id}/reset-link`);
  assert.strictEqual(res.status, 200);
  assert.match(res.body.link, /\/reset-password\?token=/);
});

test('changing your password needs the current one and signs out other devices only', async () => {
  const email = 'changer@example.com';
  const phone = await makeUser(email, 'changer');
  const laptop = createClient(server.base);
  await laptop.post('/api/auth/login', { identifier: 'changer', password: STRONG });

  assert.strictEqual((await laptop.post('/api/auth/change-password', { currentPassword: 'not right at all', newPassword: STRONG2 })).status, 400);
  assert.strictEqual((await laptop.post('/api/auth/change-password', { currentPassword: STRONG, newPassword: STRONG })).status, 400);
  assert.strictEqual((await laptop.post('/api/auth/change-password', { currentPassword: STRONG, newPassword: 'changer-pass-1' })).status, 400, 'contains username');
  assert.strictEqual((await laptop.post('/api/auth/change-password', { currentPassword: STRONG, newPassword: STRONG2 })).status, 200);

  assert.strictEqual((await laptop.get('/api/recipes')).status, 200, 'this device stays signed in');
  assert.strictEqual((await phone.get('/api/recipes')).status, 401, 'other devices are signed out');
  assert.strictEqual((await createClient(server.base).post('/api/auth/login', { identifier: 'changer', password: STRONG2 })).status, 200);
});

test('signed-out visitors cannot change a password', async () => {
  assert.strictEqual((await createClient(server.base).post('/api/auth/change-password', { currentPassword: STRONG, newPassword: STRONG2 })).status, 401);
});

// ---- first-run adoption of pre-accounts data, and command-line recovery ----

test('create-admin adopts existing recipes, ratings and notes; and recovers a locked-out admin', async () => {
  const fresh = await startServer(); // no ADMIN_EMAIL: starts with no accounts
  try {
    assert.match(fresh.log(), /No accounts exist yet/);
    await fresh.sql("INSERT INTO recipes (title, notes, rating) VALUES ('Old soup', 'Great with bread', 4), ('Old stew', NULL, NULL), ('Old pie', '   ', 9)");
    const env = { ...process.env, DATA_DIR: fresh.dataDir, MAIL_OUTBOX_FILE: `${fresh.dataDir}/outbox.jsonl`, APP_URL: 'http://app.test', NODE_ENV: 'development' };
    const run = (...args) => spawnSync(process.execPath, ['create-admin.js', ...args], { cwd: BACKEND_DIR, env, encoding: 'utf8' });

    const made = run('boss@example.com');
    assert.strictEqual(made.status, 0, made.stderr);
    assert.match(made.stdout, /3 existing recipe\(s\) now belong/);
    assert.match(made.stdout, /http:\/\/app\.test\/accept-invite\?token=/);

    const [{ id }] = await fresh.sql("SELECT id FROM users WHERE email = 'boss@example.com'");
    assert.strictEqual((await fresh.sql('SELECT COUNT(*) AS n FROM recipes WHERE owner_id = ?', [id]))[0].n, 3);
    const comments = await fresh.sql('SELECT body, user_id FROM comments');
    assert.deepStrictEqual(comments.map((c) => c.body), ['Great with bread'], 'blank notes are not migrated');
    assert.strictEqual(comments[0].user_id, id);
    const ratings = await fresh.sql('SELECT value FROM ratings');
    assert.deepStrictEqual(ratings.map((r) => r.value), [4], 'out-of-range legacy ratings are dropped');

    assert.notStrictEqual(run('someone@example.com').status, 0, 'refuses once accounts exist');

    const c = createClient(fresh.base);
    const token = fresh.tokenFor('boss@example.com');
    assert.strictEqual((await c.post('/api/auth/accept-invite', { token, username: 'boss', password: STRONG })).status, 201);

    const recovery = run('--reset-link', 'boss@example.com');
    assert.strictEqual(recovery.status, 0, recovery.stderr);
    const resetToken = recovery.stdout.match(/token=([A-Za-z0-9_-]+)/)[1];
    assert.strictEqual((await createClient(fresh.base).post('/api/auth/reset', { token: resetToken, password: STRONG2 })).status, 200);
    assert.strictEqual((await createClient(fresh.base).post('/api/auth/login', { identifier: 'boss', password: STRONG2 })).status, 200);
    assert.notStrictEqual(run('--reset-link', 'nobody@example.com').status, 0);
  } finally {
    await fresh.close();
  }
});

test('login attempts are rate limited per account, even for the right password', async () => {
  const limited = await startServer({ env: { ADMIN_EMAIL: 'lim@example.com' } });
  try {
    const c = createClient(limited.base);
    await c.post('/api/auth/accept-invite', { token: limited.tokenFor('lim@example.com'), username: 'limited', password: STRONG });
    const attacker = createClient(limited.base);
    for (let i = 0; i < 10; i++) {
      assert.strictEqual((await attacker.post('/api/auth/login', { identifier: 'limited', password: `guess number ${i} here` })).status, 401);
    }
    assert.strictEqual((await attacker.post('/api/auth/login', { identifier: 'limited', password: STRONG })).status, 429);
  } finally {
    await limited.close();
  }
});

test('forgot-password is rate limited per address without revealing it', async () => {
  const limited = await startServer({ env: { ADMIN_EMAIL: 'lim2@example.com' } });
  try {
    await createClient(limited.base).post('/api/auth/accept-invite', { token: limited.tokenFor('lim2@example.com'), username: 'limtwo', password: STRONG });
    const before = limited.mailsTo('lim2@example.com').length;
    for (let i = 0; i < 6; i++) {
      assert.strictEqual((await createClient(limited.base).post('/api/auth/forgot', { email: 'lim2@example.com' })).status, 200);
    }
    // Reset emails are sent after the reply (so timing can't reveal who has an
    // account), so wait for the first 3 to land, then give any wrongly sent 4th
    // a moment to show up before counting.
    await limited.waitForMails('lim2@example.com', before + 3);
    await new Promise((r) => setTimeout(r, 300));
    const resets = limited.mailsTo('lim2@example.com').filter((m) => /Reset your/.test(m.subject));
    assert.strictEqual(resets.length, 3, 'only the first 3 requests send mail');
  } finally {
    await limited.close();
  }
});
