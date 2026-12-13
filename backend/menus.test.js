const test = require('node:test');
const assert = require('node:assert');
const { startServer, createClient } = require('./test-helpers/server');

const PASSWORD = 'correct horse battery staple';

let server;
let admin; let alice; let bob;

async function signUp(email, username) {
  await admin.post('/api/admin/users', { email });
  const client = createClient(server.base);
  await client.post('/api/auth/accept-invite', { token: server.tokenFor(email), username, password: PASSWORD });
  return client;
}
const addRecipe = async (client, title) =>
  (await client.post('/api/recipes', { title, ingredients: [{ text: '2 cups flour' }], instructions: [{ text: 'bake' }] })).body.id;
const newMenu = async (client, name, shared) => (await client.post('/api/menus', { name, shared })).body.menu;

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL: 'boss@example.com' } });
  admin = createClient(server.base);
  await admin.post('/api/auth/accept-invite', { token: server.tokenFor('boss@example.com'), username: 'boss', password: PASSWORD });
  alice = await signUp('alice@example.com', 'alice');
  bob = await signUp('bob@example.com', 'bob');
});
test.after(() => server.close());

test('a named menu is private until its owner shares it', async () => {
  const turkey = await addRecipe(alice, 'Roast turkey');
  const pie = await addRecipe(bob, 'Pumpkin pie');

  const created = await alice.post('/api/menus', { name: '  Thanksgiving  ' });
  assert.strictEqual(created.status, 201);
  const menu = created.body.menu;
  assert.deepStrictEqual(
    { name: menu.name, shared: menu.shared, is_mine: menu.is_mine, owner: menu.owner, recipe_count: menu.recipe_count },
    { name: 'Thanksgiving', shared: false, is_mine: true, owner: 'alice', recipe_count: 0 }
  );

  for (const id of [turkey, pie]) {
    const put = await alice.put(`/api/menus/${menu.id}/recipes/${id}`, { on_menu: true });
    assert.strictEqual(put.status, 200);
  }
  const mine = (await alice.get(`/api/menus/${menu.id}`)).body;
  assert.deepStrictEqual(mine.recipes.map((r) => r.title), ['Pumpkin pie', 'Roast turkey']);
  assert.strictEqual(mine.menu.recipe_count, 2);

  // Private: bob can't see it anywhere, and can't tell it exists.
  assert.deepStrictEqual((await bob.get('/api/menus')).body, { mine: [], shared: [] });
  assert.strictEqual((await bob.get(`/api/menus/${menu.id}`)).status, 404);
  assert.strictEqual((await bob.patch(`/api/menus/${menu.id}`, { name: 'Mine now' })).status, 404);
  assert.strictEqual((await bob.put(`/api/menus/${menu.id}/recipes/${pie}`, { on_menu: false })).status, 404);
  assert.strictEqual((await admin.get(`/api/menus/${menu.id}`)).status, 404); // admins too

  // Shared: bob can look, but not change it.
  const shared = await alice.patch(`/api/menus/${menu.id}`, { shared: true });
  assert.strictEqual(shared.body.menu.shared, true);
  const forBob = (await bob.get('/api/menus')).body;
  assert.deepStrictEqual(forBob.mine, []);
  assert.deepStrictEqual(forBob.shared.map((m) => [m.name, m.owner, m.is_mine, m.recipe_count]), [['Thanksgiving', 'alice', false, 2]]);
  assert.deepStrictEqual((await bob.get(`/api/menus/${menu.id}`)).body.recipes.map((r) => r.title), ['Pumpkin pie', 'Roast turkey']);
  assert.strictEqual((await bob.patch(`/api/menus/${menu.id}`, { name: 'Mine now' })).status, 403);
  assert.strictEqual((await bob.put(`/api/menus/${menu.id}/recipes/${pie}`, { on_menu: false })).status, 403);
  assert.strictEqual((await bob.delete(`/api/menus/${menu.id}`)).status, 403);

  // Unsharing hides it again.
  await alice.patch(`/api/menus/${menu.id}`, { shared: false });
  assert.strictEqual((await bob.get(`/api/menus/${menu.id}`)).status, 404);
});

test('menus can be renamed, emptied, and deleted, and say which hold a recipe', async () => {
  const soup = await addRecipe(alice, 'Soup');
  const a = await newMenu(alice, 'Week one');
  const b = await newMenu(alice, 'Week two');
  await alice.put(`/api/menus/${a.id}/recipes/${soup}`, { on_menu: true });
  await alice.put(`/api/menus/${a.id}/recipes/${soup}`, { on_menu: true }); // twice is once

  const listed = (await alice.get(`/api/menus?recipe_id=${soup}`)).body.mine;
  const flags = Object.fromEntries(listed.map((m) => [m.name, [m.has_recipe, m.recipe_count]]));
  assert.deepStrictEqual(flags['Week one'], [true, 1]);
  assert.deepStrictEqual(flags['Week two'], [false, 0]);

  const renamed = await alice.patch(`/api/menus/${b.id}`, { name: 'Party' });
  assert.strictEqual(renamed.body.menu.name, 'Party');
  assert.strictEqual((await alice.patch(`/api/menus/${b.id}`, { name: 'week ONE' })).status, 409); // names are unique per person, any case
  assert.strictEqual((await alice.post('/api/menus', { name: 'WEEK one' })).status, 409);
  assert.strictEqual((await bob.post('/api/menus', { name: 'Week one' })).status, 201); // but others may use the same name

  const off = await alice.put(`/api/menus/${a.id}/recipes/${soup}`, { on_menu: false });
  assert.strictEqual(off.body.menu.recipe_count, 0);

  await alice.put(`/api/menus/${a.id}/recipes/${soup}`, { on_menu: true });
  assert.deepStrictEqual((await alice.delete(`/api/menus/${a.id}`)).body, { deleted: true });
  assert.strictEqual((await alice.get(`/api/menus/${a.id}`)).status, 404);
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM menu_entries WHERE menu_id = ?', [a.id]))[0].n, 0);
});

test('deleting a recipe takes it off every menu; named menus leave the running menu alone', async () => {
  const stew = await addRecipe(alice, 'Stew');
  const menu = await newMenu(alice, 'Stews', true);
  await alice.put(`/api/menus/${menu.id}/recipes/${stew}`, { on_menu: true });
  assert.strictEqual((await alice.get('/api/recipes')).body.find((r) => r.id === stew).on_my_menu, 0);
  await alice.delete(`/api/recipes/${stew}`);
  assert.deepStrictEqual((await alice.get(`/api/menus/${menu.id}`)).body.recipes, []);
});

test('menu input is checked', async () => {
  const id = await addRecipe(alice, 'Checked');
  const menu = await newMenu(alice, 'Checks');
  for (const body of [{}, { name: '   ' }, { name: 5 }, { name: 'x'.repeat(101) }, { name: 'Ok', shared: 'yes' }]) {
    assert.strictEqual((await alice.post('/api/menus', body)).status, 400, JSON.stringify(body));
  }
  assert.strictEqual((await alice.patch(`/api/menus/${menu.id}`, {})).status, 400);
  assert.strictEqual((await alice.patch(`/api/menus/${menu.id}`, { shared: 1 })).status, 400);
  assert.strictEqual((await alice.put(`/api/menus/${menu.id}/recipes/${id}`, { on_menu: 'yes' })).status, 400);
  assert.strictEqual((await alice.put(`/api/menus/${menu.id}/recipes/999999`, { on_menu: true })).status, 404);
  assert.strictEqual((await alice.put(`/api/menus/999999/recipes/${id}`, { on_menu: true })).status, 404);
  assert.strictEqual((await alice.get('/api/menus?recipe_id=abc')).status, 400);
  assert.strictEqual((await createClient(server.base).get('/api/menus')).status, 401);
});
