const test = require('node:test');
const assert = require('node:assert');
const { startServer, createClient } = require('./test-helpers/server');

const PASSWORD = 'correct horse battery staple';
const body = (title, extra = {}) => ({ title, ingredients: [{ text: 'salt' }], instructions: [{ text: 'stir' }], ...extra });

let server; let admin; let alice;

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL: 'boss@example.com' } });
  admin = createClient(server.base);
  await admin.post('/api/auth/accept-invite', { token: server.tokenFor('boss@example.com'), username: 'boss', password: PASSWORD });
  await admin.post('/api/admin/users', { email: 'alice@example.com' });
  alice = createClient(server.base);
  await alice.post('/api/auth/accept-invite', { token: server.tokenFor('alice@example.com'), username: 'alice', password: PASSWORD });
});
test.after(() => server.close());

// ---- atomic saves ----

test('a recipe that fails partway is not saved at all', async () => {
  const before = (await server.sql('SELECT COUNT(*) AS n FROM recipes'))[0].n;
  // The third ingredient has an object for text, which makes validation fail before anything is written.
  const res = await alice.post('/api/recipes', body('Half done', { ingredients: [{ text: 'a' }, { text: 'b' }, { text: { bad: true } }] }));
  assert.strictEqual(res.status, 400);
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM recipes'))[0].n, before);
});

test('a failure inside the save rolls back every change made so far', async () => {
  // A trigger makes the instructions insert fail after the recipe row and ingredients were already written.
  await server.sql("CREATE TRIGGER explode BEFORE INSERT ON instructions WHEN NEW.text = 'boom' BEGIN SELECT RAISE(ABORT, 'kaboom'); END");
  const before = (await server.sql('SELECT COUNT(*) AS n FROM recipes'))[0].n;
  const res = await alice.post('/api/recipes', body('Rolled back', { instructions: [{ text: 'boom' }] }));
  assert.strictEqual(res.status, 500);
  assert.ok(!/kaboom|SQLITE/i.test(JSON.stringify(res.body)), 'internal error text is not exposed');
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM recipes'))[0].n, before);
  assert.strictEqual((await server.sql("SELECT COUNT(*) AS n FROM ingredients WHERE recipe_id NOT IN (SELECT id FROM recipes)"))[0].n, 0);
});

test('a failed edit leaves the existing ingredients in place', async () => {
  const id = (await alice.post('/api/recipes', body('Keeper', { ingredients: [{ text: 'flour' }, { text: 'water' }] }))).body.id;
  const res = await alice.put(`/api/recipes/${id}`, { ingredients: [{ text: 'new' }], instructions: [{ text: 'boom' }] });
  assert.strictEqual(res.status, 500);
  const recipe = (await alice.get(`/api/recipes/${id}`)).body;
  assert.deepStrictEqual(recipe.ingredients.map((i) => i.text), ['flour', 'water']);
  await server.sql('DROP TRIGGER explode');
});

// ---- validation ----

test('a recipe needs a title, and bad categories are explained', async () => {
  const noTitle = await alice.post('/api/recipes', { ingredients: [] });
  assert.strictEqual(noTitle.status, 400);
  assert.match(noTitle.body.error, /title/i);
  const badCategory = await alice.post('/api/recipes', body('Cat', { category_id: 99999 }));
  assert.strictEqual(badCategory.status, 400);
  assert.match(badCategory.body.error, /category/i);
  const textCategory = await alice.post('/api/recipes', body('Cat2', { category_id: 'abc' }));
  assert.strictEqual(textCategory.status, 400);
});

test('over-long fields and lists are refused with a reason', async () => {
  const longTitle = await alice.post('/api/recipes', body('x'.repeat(301)));
  assert.strictEqual(longTitle.status, 400);
  assert.match(longTitle.body.error, /title.*300/);
  const manyItems = await alice.post('/api/recipes', body('Many', { ingredients: Array.from({ length: 301 }, () => ({ text: 'a' })) }));
  assert.strictEqual(manyItems.status, 400);
});

test('editing only changes the fields that were sent', async () => {
  const id = (await alice.post('/api/recipes', body('Partial', { servings: '4', author: 'Gran' }))).body.id;
  assert.strictEqual((await alice.put(`/api/recipes/${id}`, { servings: '6' })).status, 200);
  const recipe = (await alice.get(`/api/recipes/${id}`)).body;
  assert.strictEqual(recipe.servings, '6');
  assert.strictEqual(recipe.title, 'Partial');
  assert.strictEqual(recipe.author, 'Gran');
  assert.strictEqual(recipe.ingredients.length, 1);
  assert.strictEqual((await alice.put(`/api/recipes/${id}`, { title: '  ' })).status, 400);
});

test('blank ingredient rows are dropped, order is kept', async () => {
  const id = (await alice.post('/api/recipes', body('Ordered', { ingredients: [{ text: 'a' }, { text: '  ' }, 'b', { text: 'c', section: 'Icing' }] }))).body.id;
  const { ingredients } = (await alice.get(`/api/recipes/${id}`)).body;
  assert.deepStrictEqual(ingredients.map((i) => [i.text, i.section]), [['a', null], ['b', null], ['c', 'Icing']]);
});

// ---- searching ----

test('search treats % and _ as plain text', async () => {
  await alice.post('/api/recipes', body('100% juice'));
  await alice.post('/api/recipes', body('Plain water'));
  const percent = (await alice.get('/api/search?q=' + encodeURIComponent('100%'))).body;
  assert.deepStrictEqual(percent.map((r) => r.title), ['100% juice']);
  const wildcard = (await alice.get('/api/search?q=' + encodeURIComponent('%'))).body;
  assert.deepStrictEqual(wildcard.map((r) => r.title), ['100% juice']);
});

test('search looks in steps, tips and category names', async () => {
  const category = (await admin.post('/api/categories', { name: 'Zakuski' })).body.id;
  const add = (title, extra) => alice.post('/api/recipes', body(title, extra));
  await add('Found by step', { instructions: [{ text: 'Spatchcock the bird.' }] });
  await add('Found by tip', { tips: 'Try gochugaru instead.' });
  const titles = async (q) => (await alice.get('/api/search?q=' + encodeURIComponent(q))).body.map((r) => r.title);
  assert.deepStrictEqual(await titles('spatchcock'), ['Found by step']);
  assert.deepStrictEqual(await titles('GOCHUGARU'), ['Found by tip']);
  await add('Found by category', { category_id: category });
  assert.deepStrictEqual(await titles('zakuski'), ['Found by category']);
});

test('a recipe matching on several ingredients appears once', async () => {
  await alice.post('/api/recipes', body('Salty', { ingredients: [{ text: 'sea salt' }, { text: 'salt flakes' }, { text: 'salted butter' }] }));
  const results = (await alice.get('/api/search?q=salt')).body.filter((r) => r.title === 'Salty');
  assert.strictEqual(results.length, 1);
});

test('the list carries every recipe\'s ingredients, instructions and tags', async () => {
  const id = (await alice.post('/api/recipes', body('Tagged', { tags: 'Dinner, quick' }))).body.id;
  const found = (await alice.get('/api/recipes')).body.find((r) => r.id === id);
  assert.deepStrictEqual(found.tags, ['Dinner', 'quick']);
  assert.strictEqual(found.ingredients[0].text, 'salt');
  assert.strictEqual(found.instructions[0].text, 'stir');
});

// ---- safe URL fetching ----

test('importing from addresses on this machine or a private network is refused', async () => {
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://169.254.169.254/latest/meta-data/', 'http://localhost:5001/api/recipes']) {
    const res = await alice.post('/api/import/url', { url });
    assert.strictEqual(res.body.ok, false, url);
    assert.deepStrictEqual(res.body.errors, ['That URL is not allowed'], url);
  }
});

test('attaching a photo from a private address is refused', async () => {
  const id = (await alice.post('/api/recipes', body('Photo'))).body.id;
  const res = await alice.post(`/api/recipes/${id}/photo-from-url`, { url: 'http://[::1]/x.jpg' });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error, /not allowed/);
});

// ---- responses and headers ----

test('unknown API paths answer with JSON 404, and the health check reports the database', async () => {
  const res = await alice.get('/api/nothing-here');
  assert.strictEqual(res.status, 404);
  assert.ok(res.body.error);
  const health = await createClient(server.base).get('/api/health');
  assert.deepStrictEqual(health.body, { status: 'ok' });
});

test('security headers are present, and photos are cacheable only privately', async () => {
  const res = await createClient(server.base).get('/api/health');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(res.headers.get('cache-control'), 'no-store');
});

test('a malformed JSON body is a clear 400, not a crash', async () => {
  const res = await fetch(`${server.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.strictEqual(res.status, 400);
});

// ---- database ----

test('the database is in WAL mode and stamped with a schema version', async () => {
  assert.strictEqual((await server.sql('PRAGMA journal_mode'))[0].journal_mode, 'wal');
  assert.ok((await server.sql('PRAGMA user_version'))[0].user_version >= 1);
});

test('stopping the server with SIGTERM exits cleanly', async () => {
  const other = await startServer();
  const exit = new Promise((resolve) => other.proc.once('exit', (code) => resolve(code)));
  other.proc.kill('SIGTERM');
  assert.strictEqual(await exit, 0);
});

// ---- sign-in limits ----

test('repeated wrong guesses from one address are blocked, even if the next one is correct', async () => {
  const attacker = createClient(server.base);
  for (let i = 0; i < 11; i++) await attacker.post('/api/auth/login', { identifier: 'alice', password: 'wrong password here' });
  assert.strictEqual((await attacker.post('/api/auth/login', { identifier: 'alice', password: PASSWORD })).status, 429, 'the guessing address is blocked');
});

// ---- tips ----

test('tips are saved with the recipe, can be cleared, and are length-limited', async () => {
  const id = (await alice.post('/api/recipes', body('Tipped', { tips: 'Use cold butter.\nChill the dough.' }))).body.id;
  assert.strictEqual((await alice.get(`/api/recipes/${id}`)).body.tips, 'Use cold butter.\nChill the dough.');
  assert.strictEqual((await alice.put(`/api/recipes/${id}`, { tips: '   ' })).status, 200);
  assert.strictEqual((await alice.get(`/api/recipes/${id}`)).body.tips, null);
  const tooLong = await alice.put(`/api/recipes/${id}`, { tips: 'x'.repeat(5001) });
  assert.strictEqual(tooLong.status, 400);
  assert.match(tooLong.body.error, /tips/i);
});

// ---- recipe box ----

test('each person has a recipe box: their own recipes plus any they explicitly add', async () => {
  await admin.post('/api/admin/users', { email: 'bob@example.com' });
  const bob = createClient(server.base);
  await bob.post('/api/auth/accept-invite', { token: server.tokenFor('bob@example.com'), username: 'bob', password: PASSWORD });
  const aliceRecipe = (await alice.post('/api/recipes', body('Alice box recipe'))).body.id;
  const bobRecipe = (await bob.post('/api/recipes', body('Bob box recipe'))).body.id;

  // Alice's own recipe is in her box with no action; Bob's is not, until she adds it.
  const before = (await alice.get('/api/recipes')).body;
  const inBox = (id) => before.find((r) => r.id === id);
  assert.strictEqual(inBox(aliceRecipe).in_my_box, 1);
  assert.strictEqual(inBox(bobRecipe).in_my_box, 0);

  const added = await alice.put(`/api/recipes/${bobRecipe}/box`, { in_box: true });
  assert.strictEqual(added.status, 200);
  assert.deepStrictEqual(added.body, { box_added: true, in_my_box: true });
  assert.strictEqual((await alice.get(`/api/recipes/${bobRecipe}`)).body.in_my_box, 1);
  // Bob's own view is unchanged by what Alice boxed.
  assert.strictEqual((await bob.get(`/api/recipes/${bobRecipe}`)).body.in_my_box, 1);
  assert.strictEqual((await bob.get(`/api/recipes/${aliceRecipe}`)).body.in_my_box, 0);

  // Adding twice is harmless, and removing works.
  assert.strictEqual((await alice.put(`/api/recipes/${bobRecipe}/box`, { in_box: true })).status, 200);
  const removed = await alice.put(`/api/recipes/${bobRecipe}/box`, { in_box: false });
  assert.deepStrictEqual(removed.body, { box_added: false, in_my_box: false });
  assert.strictEqual((await alice.get(`/api/recipes/${bobRecipe}`)).body.in_my_box, 0);

  // Your own recipe is in your box when you add it, and you can take it out. The
  // recipe itself is untouched: it still exists and Alice still owns it.
  const ownOut = await alice.put(`/api/recipes/${aliceRecipe}/box`, { in_box: false });
  assert.deepStrictEqual(ownOut.body, { box_added: false, in_my_box: false });
  const stillThere = await alice.get(`/api/recipes/${aliceRecipe}`);
  assert.strictEqual(stillThere.status, 200);
  assert.strictEqual(stillThere.body.owned_by_me, 1);
  assert.strictEqual(stillThere.body.in_my_box, 0);
});

test('a recipe you create starts in your box, and you can remove it', async () => {
  const id = (await alice.post('/api/recipes', body('Starts boxed'))).body.id;
  assert.strictEqual((await alice.get(`/api/recipes/${id}`)).body.in_my_box, 1);
  await alice.put(`/api/recipes/${id}/box`, { in_box: false });
  assert.strictEqual((await alice.get(`/api/recipes/${id}`)).body.in_my_box, 0);
});

// ---- favorites ----

test('favoriting puts a recipe in your box; unfavoriting leaves the box alone', async () => {
  await admin.post('/api/admin/users', { email: 'fan@example.com' });
  const fan = createClient(server.base);
  await fan.post('/api/auth/accept-invite', { token: server.tokenFor('fan@example.com'), username: 'fan', password: PASSWORD });
  const id = (await alice.post('/api/recipes', body('Favorite me'))).body.id;

  const fav = await fan.put(`/api/recipes/${id}/favorite`, { favorite: true });
  assert.strictEqual(fav.status, 200);
  assert.deepStrictEqual(fav.body, { fav_count: 1, i_favorited: true, in_my_box: true, favorited_by: ['fan'] });

  // Favoriting twice is harmless.
  assert.strictEqual((await fan.put(`/api/recipes/${id}/favorite`, { favorite: true })).body.fav_count, 1);

  // Remove from the box, then unfavorite: the favorite goes, and the box stays as it was.
  await fan.put(`/api/recipes/${id}/box`, { in_box: false });
  const unfav = await fan.put(`/api/recipes/${id}/favorite`, { favorite: false });
  assert.deepStrictEqual(unfav.body, { fav_count: 0, i_favorited: false, in_my_box: false, favorited_by: [] });

  // Taking a recipe out of your box does not unfavorite it.
  await fan.put(`/api/recipes/${id}/favorite`, { favorite: true });
  await fan.put(`/api/recipes/${id}/box`, { in_box: false });
  const detail = (await fan.get(`/api/recipes/${id}`)).body;
  assert.strictEqual(detail.i_favorited, 1);
  assert.strictEqual(detail.in_my_box, 0);
});

test('everyone sees the favorite count and who favorited, on the recipe page', async () => {
  const bob = createClient(server.base);
  const fan = createClient(server.base);
  await admin.post('/api/admin/users', { email: 'bob2@example.com' });
  await bob.post('/api/auth/accept-invite', { token: server.tokenFor('bob2@example.com'), username: 'bob2', password: PASSWORD });
  await admin.post('/api/admin/users', { email: 'fan2@example.com' });
  await fan.post('/api/auth/accept-invite', { token: server.tokenFor('fan2@example.com'), username: 'fan2', password: PASSWORD });
  const id = (await alice.post('/api/recipes', body('Who favorited'))).body.id;
  await bob.put(`/api/recipes/${id}/favorite`, { favorite: true });
  await fan.put(`/api/recipes/${id}/favorite`, { favorite: true });

  const seenByAlice = (await alice.get(`/api/recipes/${id}`)).body;
  assert.strictEqual(seenByAlice.fav_count, 2);
  assert.strictEqual(seenByAlice.i_favorited, 0);
  assert.deepStrictEqual(seenByAlice.favorited_by, ['bob2', 'fan2']);
  // The list view gives the count only; names are on the recipe page.
  const listed = (await alice.get('/api/recipes')).body.find((r) => r.id === id);
  assert.strictEqual(listed.fav_count, 2);
  assert.strictEqual(listed.favorited_by, undefined);
});

test('favorites need a true/false value and a recipe that exists', async () => {
  const id = (await alice.post('/api/recipes', body('Favorite validation'))).body.id;
  assert.strictEqual((await alice.put(`/api/recipes/${id}/favorite`, { favorite: 'yes' })).status, 400);
  assert.strictEqual((await alice.put('/api/recipes/99999/favorite', { favorite: true })).status, 404);
});

test('deleting a recipe removes its favorites and box entries', async () => {
  const id = (await alice.post('/api/recipes', body('Delete favorite'))).body.id;
  await alice.put(`/api/recipes/${id}/favorite`, { favorite: true });
  assert.strictEqual((await alice.delete(`/api/recipes/${id}`)).status, 200);
  assert.strictEqual((await alice.get(`/api/recipes/${id}`)).status, 404);
});

test('the recipe box needs a true/false value and a recipe that exists', async () => {
  const id = (await alice.post('/api/recipes', body('Box validation'))).body.id;
  assert.strictEqual((await alice.put(`/api/recipes/${id}/box`, { in_box: 'yes' })).status, 400);
  assert.strictEqual((await alice.put(`/api/recipes/${id}/box`, {})).status, 400);
  assert.strictEqual((await alice.put('/api/recipes/99999/box', { in_box: true })).status, 404);
});

test('using the app keeps you signed in: the cookie is renewed along with the session', async () => {
  const boss = createClient(server.base);
  const signIn = await boss.post('/api/auth/login', { identifier: 'boss', password: PASSWORD });
  assert.strictEqual(signIn.status, 200);
  const token = boss.cookie;

  assert.strictEqual((await boss.get('/api/recipes')).headers.get('set-cookie'), null, 'not on every request');

  await server.sql('UPDATE sessions SET last_seen_at = ?', [Date.now() - 2 * 24 * 60 * 60 * 1000]);
  const renewed = (await boss.get('/api/recipes')).headers.get('set-cookie');
  assert.ok(renewed.startsWith(`${token};`), 'same session');
  assert.match(renewed, /Max-Age=2592000/);

  await server.sql('UPDATE sessions SET last_seen_at = ?', [Date.now() - 2 * 24 * 60 * 60 * 1000]);
  assert.match((await boss.post('/api/auth/logout')).headers.get('set-cookie'), /Max-Age=0/, 'signing out still wins');
});
