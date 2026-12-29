const test = require('node:test');
const assert = require('node:assert');
const { startServer, createClient } = require('./test-helpers/server');

const ADMIN_EMAIL = 'boss@example.com';
const STRONG = 'correct horse battery staple';

let server;
let admin;

async function makeUser(email, username) {
  const res = await admin.post('/api/admin/users', { email });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  const client = createClient(server.base);
  const accepted = await client.post('/api/auth/accept-invite', { token: server.tokenFor(email), username, password: STRONG });
  assert.strictEqual(accepted.status, 201, JSON.stringify(accepted.body));
  return client;
}

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL } });
  admin = createClient(server.base);
  const ok = await admin.post('/api/auth/accept-invite', { token: server.tokenFor(ADMIN_EMAIL), username: 'boss', password: STRONG });
  assert.strictEqual(ok.status, 201);
});
test.after(() => server.close());

test('a new account has no display name and is shown by username', async () => {
  const { user } = (await admin.get('/api/auth/me')).body;
  assert.strictEqual(user.display_name, null);
  assert.strictEqual(user.name, 'boss');
});

test('you can set, tidy and clear your display name', async () => {
  const c = await makeUser('ann@example.com', 'ann');
  let res = await c.patch('/api/auth/profile', { display_name: '  Aunt   Ann  ' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.user.display_name, 'Aunt Ann');
  assert.strictEqual(res.body.user.name, 'Aunt Ann');
  assert.strictEqual((await c.get('/api/auth/me')).body.user.name, 'Aunt Ann');

  res = await c.patch('/api/auth/profile', { display_name: '' });
  assert.strictEqual(res.body.user.display_name, null);
  assert.strictEqual(res.body.user.name, 'ann');
});

test('display names are limited in length and characters', async () => {
  const c = await makeUser('bob@example.com', 'bob');
  assert.strictEqual((await c.patch('/api/auth/profile', { display_name: 'x'.repeat(41) })).status, 400);
  assert.strictEqual((await c.patch('/api/auth/profile', { display_name: '<b>Bob</b>' })).status, 400);
  assert.strictEqual((await c.patch('/api/auth/profile', { display_name: 42 })).status, 400);
});

test('you can change your username, then sign in with the new one', async () => {
  const c = await makeUser('cal@example.com', 'cal');
  const res = await c.patch('/api/auth/profile', { username: 'calvin' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.user.username, 'calvin');

  const fresh = createClient(server.base);
  assert.strictEqual((await fresh.post('/api/auth/login', { identifier: 'calvin', password: STRONG })).status, 200);
  assert.strictEqual((await createClient(server.base).post('/api/auth/login', { identifier: 'cal', password: STRONG })).status, 401);
});

test('a username that is taken (any capitalization), invalid or reserved is refused', async () => {
  const c = await makeUser('dee@example.com', 'dee');
  assert.strictEqual((await c.patch('/api/auth/profile', { username: 'BOSS' })).status, 409);
  assert.strictEqual((await c.patch('/api/auth/profile', { username: 'x' })).status, 400);
  assert.strictEqual((await c.patch('/api/auth/profile', { username: 'admin' })).status, 400);
  assert.strictEqual((await c.get('/api/auth/me')).body.user.username, 'dee');
});

test('changing only the capitalization of your own username is allowed', async () => {
  const c = await makeUser('eve@example.com', 'eve');
  const res = await c.patch('/api/auth/profile', { username: 'Eve' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.user.username, 'Eve');
});

test('signed-out visitors cannot change a profile', async () => {
  assert.strictEqual((await createClient(server.base).patch('/api/auth/profile', { display_name: 'Nope' })).status, 401);
});

test('your view choice is saved with your account and comes back when you sign in', async () => {
  const c = await makeUser('fay@example.com', 'fay');
  assert.deepStrictEqual((await c.get('/api/auth/me')).body.user.prefs, {});
  let res = await c.patch('/api/auth/prefs', { ui: 'family' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.prefs, { ui: 'family' });

  const again = createClient(server.base);
  await again.post('/api/auth/login', { identifier: 'fay', password: STRONG });
  assert.deepStrictEqual((await again.get('/api/auth/me')).body.user.prefs, { ui: 'family' });

  res = await c.patch('/api/auth/prefs', { ui: 'alacarte' });
  assert.deepStrictEqual(res.body.prefs, { ui: 'alacarte' });
});

test('unknown preferences and values are refused', async () => {
  const c = await makeUser('gus@example.com', 'gus');
  assert.strictEqual((await c.patch('/api/auth/prefs', { ui: 'fancy' })).status, 400);
  assert.strictEqual((await c.patch('/api/auth/prefs', { theme: 'dark' })).status, 400);
  assert.strictEqual((await c.patch('/api/auth/prefs', {})).status, 400);
  assert.strictEqual((await createClient(server.base).patch('/api/auth/prefs', { ui: 'family' })).status, 401);
  assert.deepStrictEqual((await c.get('/api/auth/me')).body.user.prefs, {});
});
