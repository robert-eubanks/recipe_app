const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createAuth, COOKIE_NAME, MAX_FAILURES } = require('./auth');

// Spins up a tiny app wired the same way server.js wires auth.
async function start(password, opts) {
  const auth = createAuth(password, opts);
  const app = express();
  app.use(express.json());
  app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);
  app.get('/api/session', auth.session);
  app.use(['/api', '/uploads'], auth.requireAuth);
  app.get('/api/recipes', (req, res) => res.json(['secret']));
  app.get('/uploads/a.jpg', (req, res) => res.send('photo'));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => server.close() };
}

const post = (url, body, cookie) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(body) });

async function loginCookie(base, password) {
  const res = await post(`${base}/api/login`, { password });
  return { res, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

test('with no password configured, everything is open', async () => {
  const { base, close } = await start('');
  try {
    assert.strictEqual((await fetch(`${base}/api/recipes`)).status, 200);
    assert.deepStrictEqual(await (await fetch(`${base}/api/session`)).json(), { authRequired: false, authenticated: true });
  } finally { close(); }
});

test('with a password, api and uploads are blocked until login', async () => {
  const { base, close } = await start('pancakes');
  try {
    assert.strictEqual((await fetch(`${base}/api/recipes`)).status, 401);
    assert.strictEqual((await fetch(`${base}/uploads/a.jpg`)).status, 401);
    assert.deepStrictEqual(await (await fetch(`${base}/api/session`)).json(), { authRequired: true, authenticated: false });
  } finally { close(); }
});

test('wrong password is rejected and sets no cookie', async () => {
  const { base, close } = await start('pancakes');
  try {
    const { res } = await loginCookie(base, 'waffles');
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.headers.get('set-cookie'), null);
  } finally { close(); }
});

test('correct password grants access to api, uploads and session', async () => {
  const { base, close } = await start('pancakes');
  try {
    const { res, cookie } = await loginCookie(base, 'pancakes');
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('set-cookie'), /HttpOnly/);
    assert.match(res.headers.get('set-cookie'), /SameSite=Lax/);
    assert.ok(cookie.startsWith(`${COOKIE_NAME}=`));
    assert.strictEqual((await fetch(`${base}/api/recipes`, { headers: { Cookie: cookie } })).status, 200);
    assert.strictEqual((await fetch(`${base}/uploads/a.jpg`, { headers: { Cookie: cookie } })).status, 200);
    assert.strictEqual((await (await fetch(`${base}/api/session`, { headers: { Cookie: cookie } })).json()).authenticated, true);
  } finally { close(); }
});

test('logout clears the cookie', async () => {
  const { base, close } = await start('pancakes');
  try {
    const res = await post(`${base}/api/logout`, {});
    assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  } finally { close(); }
});

test('tampered and malformed cookies are rejected', async () => {
  const { base, close } = await start('pancakes');
  try {
    const { cookie } = await loginCookie(base, 'pancakes');
    const forged = cookie.replace(/\.[0-9a-f]+$/, '.' + '0'.repeat(64));
    for (const bad of [forged, `${COOKIE_NAME}=garbage`, `${COOKIE_NAME}=99999999999999.abc`, `${COOKIE_NAME}=`]) {
      assert.strictEqual((await fetch(`${base}/api/recipes`, { headers: { Cookie: bad } })).status, 401, bad);
    }
  } finally { close(); }
});

test('a session expires after 30 days', async () => {
  let t = 1_000_000;
  const { base, close } = await start('pancakes', { now: () => t });
  try {
    const { cookie } = await loginCookie(base, 'pancakes');
    t += 29 * 86400000;
    assert.strictEqual((await fetch(`${base}/api/recipes`, { headers: { Cookie: cookie } })).status, 200);
    t += 2 * 86400000;
    assert.strictEqual((await fetch(`${base}/api/recipes`, { headers: { Cookie: cookie } })).status, 401);
  } finally { close(); }
});

test('changing the password invalidates existing sessions', async () => {
  const a = await start('pancakes');
  const { cookie } = await loginCookie(a.base, 'pancakes');
  a.close();
  const b = await start('waffles');
  try {
    assert.strictEqual((await fetch(`${b.base}/api/recipes`, { headers: { Cookie: cookie } })).status, 401);
  } finally { b.close(); }
});

test('repeated wrong passwords get rate limited, even for the right one', async () => {
  const { base, close } = await start('pancakes');
  try {
    for (let i = 0; i < MAX_FAILURES; i++) assert.strictEqual((await loginCookie(base, 'nope')).res.status, 401);
    assert.strictEqual((await loginCookie(base, 'nope')).res.status, 429);
    assert.strictEqual((await loginCookie(base, 'pancakes')).res.status, 429);
  } finally { close(); }
});

test('rate limit window resets over time', async () => {
  let t = 1_000_000;
  const { base, close } = await start('pancakes', { now: () => t });
  try {
    for (let i = 0; i < MAX_FAILURES; i++) await loginCookie(base, 'nope');
    assert.strictEqual((await loginCookie(base, 'pancakes')).res.status, 429);
    t += 16 * 60 * 1000;
    assert.strictEqual((await loginCookie(base, 'pancakes')).res.status, 200);
  } finally { close(); }
});

test('non-string passwords are treated as wrong, not a crash', async () => {
  const { base, close } = await start('pancakes');
  try {
    assert.strictEqual((await post(`${base}/api/login`, { password: { $ne: 1 } })).status, 401);
    assert.strictEqual((await post(`${base}/api/login`, {})).status, 401);
  } finally { close(); }
});
