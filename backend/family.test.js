const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { startServer, createClient } = require('./test-helpers/server');

const PASSWORD = 'correct horse battery staple';
const PHOTO = path.join(__dirname, 'test-fixtures', 'sample.jpg');

let server;
let admin; let zed; let amy;

async function signUp(email, username) {
  const created = await admin.post('/api/admin/users', { email });
  assert.strictEqual(created.status, 201, JSON.stringify(created.body));
  const client = createClient(server.base);
  const res = await client.post('/api/auth/accept-invite', { token: server.tokenFor(email), username, password: PASSWORD });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  return client;
}
const add = async (client, title, extra = {}) => {
  const res = await client.post('/api/recipes', { title, ingredients: [{ text: 'flour' }], ...extra });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  return res.body.id;
};
const get = async (client, id) => (await client.get(`/api/recipes/${id}`)).body;

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL: 'boss@example.com' } });
  admin = createClient(server.base);
  await admin.post('/api/auth/accept-invite', { token: server.tokenFor('boss@example.com'), username: 'boss', password: PASSWORD });
  zed = await signUp('zed@example.com', 'zed');
  amy = await signUp('amy@example.com', 'amy');
  await admin.post('/api/admin/users', { email: 'pending@example.com' }); // invited, never accepted
});
test.after(() => server.close());

test('a new recipe is not a family recipe unless marked, and the card style is checked', async () => {
  const plain = await add(zed, 'Plain toast');
  assert.strictEqual((await get(zed, plain)).is_family, false);

  const fam = await add(zed, 'Grandma pie', { is_family: true, card_style: 'script' });
  const recipe = await get(zed, fam);
  assert.strictEqual(recipe.is_family, true);
  assert.strictEqual(recipe.card_style, 'script');
  assert.strictEqual(recipe.owner_name, 'zed');

  assert.strictEqual((await zed.post('/api/recipes', { title: 'Bad', card_style: 'comic-sans' })).status, 400);
  assert.strictEqual((await zed.post('/api/recipes', { title: 'Bad', is_family: 'maybe' })).status, 400);
});

test('editing can mark and unmark a recipe as family, and clear the card style', async () => {
  const id = await add(zed, 'Stew');
  assert.strictEqual((await zed.put(`/api/recipes/${id}`, { is_family: true, card_style: 'courier' })).status, 200);
  assert.strictEqual((await get(zed, id)).is_family, true);
  assert.strictEqual((await zed.put(`/api/recipes/${id}`, { is_family: false, card_style: null })).status, 200);
  const after = await get(zed, id);
  assert.strictEqual(after.is_family, false);
  assert.strictEqual(after.card_style, null);
});

test('the recipe list returns everything by default and filters only when asked', async () => {
  const fam = await add(amy, 'Amy family cake', { is_family: true });
  const other = await add(amy, 'Amy weeknight pasta');
  const ids = async (url) => (await amy.get(url)).body.map((r) => r.id);

  const all = await ids('/api/recipes');
  assert.ok(all.includes(fam) && all.includes(other));
  const family = await ids('/api/recipes?family=1');
  assert.ok(family.includes(fam) && !family.includes(other));
  const notFamily = await ids('/api/recipes?family=0');
  assert.ok(!notFamily.includes(fam) && notFamily.includes(other));
  assert.strictEqual((await amy.get('/api/recipes?family=sometimes')).status, 400);
});

test('boxes list active people, yours first, then by the name shown, with family counts', async () => {
  await amy.patch('/api/auth/profile', { display_name: 'Aunt Amy' });
  const boxes = (await zed.get('/api/family/boxes')).body;
  assert.deepStrictEqual(boxes.map((b) => b.name), ['zed', 'Aunt Amy', 'boss']);
  assert.strictEqual(boxes[0].is_me, true);
  assert.ok(boxes.slice(1).every((b) => !b.is_me));
  const amyBox = boxes.find((b) => b.username === 'amy');
  const [{ n }] = await server.sql("SELECT COUNT(*) AS n FROM recipes r JOIN users u ON u.id = r.owner_id WHERE u.username = 'amy' AND r.is_family = 1");
  assert.strictEqual(amyBox.recipe_count, n);
  assert.ok(!('email' in amyBox), 'emails are not exposed');
});

test('bulk-moving your own recipes to Family and back', async () => {
  const a = await add(zed, 'Zed one');
  const b = await add(zed, 'Zed two');
  let res = await zed.post('/api/recipes/bulk-family', { ids: [a, b, a], is_family: true });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.updated, 2);
  assert.strictEqual((await get(zed, a)).is_family, true);

  res = await zed.post('/api/recipes/bulk-family', { ids: [a], is_family: false });
  assert.strictEqual(res.status, 200);
  assert.strictEqual((await get(zed, a)).is_family, false);
  assert.strictEqual((await get(zed, b)).is_family, true);
});

test('bulk move is all or nothing: someone else\'s recipe stops the whole request', async () => {
  const mine = await add(zed, 'Zed three');
  const hers = await add(amy, 'Amy three');
  const res = await zed.post('/api/recipes/bulk-family', { ids: [mine, hers], is_family: true });
  assert.strictEqual(res.status, 403);
  assert.strictEqual((await get(zed, mine)).is_family, false, 'nothing changed');
  assert.strictEqual((await zed.post('/api/recipes/bulk-family', { ids: [mine, 999999], is_family: true })).status, 404);

  // Admins can move anyone's.
  assert.strictEqual((await admin.post('/api/recipes/bulk-family', { ids: [mine, hers], is_family: true })).status, 200);
  assert.strictEqual((await get(amy, hers)).is_family, true);
});

test('bulk move rejects bad input', async () => {
  for (const body of [{ ids: [], is_family: true }, { ids: [1], is_family: 'yes' }, { ids: ['1'], is_family: true }, { ids: [1.5], is_family: true }, { is_family: true }]) {
    assert.strictEqual((await zed.post('/api/recipes/bulk-family', body)).status, 400, JSON.stringify(body));
  }
  assert.strictEqual((await zed.post('/api/recipes/bulk-family', { ids: Array.from({ length: 501 }, (_, i) => i + 1), is_family: true })).status, 400);
});

test('a card scan can be added, replaced and removed by the owner only, and is deleted with the recipe', async () => {
  const id = await add(zed, 'Scanned card', { is_family: true });
  assert.strictEqual((await amy.upload(`/api/recipes/${id}/card-scan`, 'scan', PHOTO, 'image/jpeg')).status, 403);

  const first = await zed.upload(`/api/recipes/${id}/card-scan`, 'scan', PHOTO, 'image/jpeg');
  assert.strictEqual(first.status, 200, JSON.stringify(first.body));
  const firstFile = path.join(server.dataDir, 'uploads', path.basename(first.body.card_scan_path));
  assert.ok(fs.existsSync(firstFile));
  assert.strictEqual((await get(amy, id)).card_scan_path, first.body.card_scan_path);

  const second = await zed.upload(`/api/recipes/${id}/card-scan`, 'scan', PHOTO, 'image/jpeg');
  assert.strictEqual(second.status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!fs.existsSync(firstFile), 'the replaced scan is removed');

  assert.strictEqual((await zed.delete(`/api/recipes/${id}/card-scan`)).status, 200);
  assert.strictEqual((await get(zed, id)).card_scan_path, null);

  const third = await zed.upload(`/api/recipes/${id}/card-scan`, 'scan', PHOTO, 'image/jpeg');
  const thirdFile = path.join(server.dataDir, 'uploads', path.basename(third.body.card_scan_path));
  assert.strictEqual((await zed.delete(`/api/recipes/${id}`)).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!fs.existsSync(thirdFile), 'deleting the recipe removes its scan');
});

test('display names are shown on comments and favorites', async () => {
  const id = await add(zed, 'Shared soup');
  await amy.post(`/api/recipes/${id}/comments`, { body: 'Lovely' });
  const comments = (await zed.get(`/api/recipes/${id}/comments`)).body;
  assert.strictEqual(comments[0].name, 'Aunt Amy');
  assert.strictEqual(comments[0].username, 'amy');

  await amy.put(`/api/recipes/${id}/favorite`, { favorite: true });
  assert.deepStrictEqual((await get(zed, id)).favorited_by, ['Aunt Amy']);
});
