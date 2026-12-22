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
const texts = (items) => items.map((i) => i.text);

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL: 'boss@example.com' } });
  admin = createClient(server.base);
  await admin.post('/api/auth/accept-invite', { token: server.tokenFor('boss@example.com'), username: 'boss', password: PASSWORD });
  alice = await signUp('alice@example.com', 'alice');
  bob = await signUp('bob@example.com', 'bob');
});
test.after(() => server.close());

// ---- shopping list ----

test('a shopping list starts empty, takes lines from a recipe and your own, and is private', async () => {
  const id = await addRecipe(alice, 'Bread');
  assert.deepStrictEqual((await bob.get('/api/shopping')).body, { items: [] });

  const added = await bob.post('/api/shopping/items', {
    items: [{ text: ' 4 cups flour ', recipe_id: id }, { text: '1 tsp salt', recipe_id: id }, { text: 'paper towels' }],
  });
  assert.strictEqual(added.status, 201);
  assert.deepStrictEqual(texts(added.body.items), ['4 cups flour', '1 tsp salt', 'paper towels']);
  assert.deepStrictEqual(added.body.items.map((i) => [i.recipe_id, i.recipe_title, i.checked]),
    [[id, 'Bread', false], [id, 'Bread', false], [null, null, false]]);

  assert.deepStrictEqual((await alice.get('/api/shopping')).body.items, []); // bob's list is his alone
  const itemId = added.body.items[0].id;
  assert.strictEqual((await alice.patch(`/api/shopping/items/${itemId}`, { checked: true })).status, 404);
  assert.strictEqual((await alice.delete(`/api/shopping/items/${itemId}`)).status, 404);
  assert.strictEqual((await admin.patch(`/api/shopping/items/${itemId}`, { text: 'x' })).status, 404); // not even an admin
});

test('items can be edited by hand, ticked off, removed, and cleared', async () => {
  const c = await signUp('carol@example.com', 'carol');
  const { items } = (await c.post('/api/shopping/items', { items: [{ text: '2 eggs' }, { text: 'milk' }, { text: 'jam' }] })).body;
  const [eggs, milk, jam] = items;

  const edited = await c.patch(`/api/shopping/items/${eggs.id}`, { text: '6 eggs' });
  assert.strictEqual(edited.body.text, '6 eggs');
  assert.strictEqual((await c.patch(`/api/shopping/items/${milk.id}`, { checked: true })).body.checked, true);
  assert.strictEqual((await c.patch(`/api/shopping/items/${milk.id}`, { text: '1 gallon milk' })).body.checked, true); // text alone keeps the tick

  await c.delete(`/api/shopping/items/${jam.id}`);
  assert.deepStrictEqual(texts((await c.get('/api/shopping')).body.items), ['6 eggs', '1 gallon milk']);

  const cleared = await c.delete('/api/shopping/items');
  assert.deepStrictEqual(texts(cleared.body.items), ['6 eggs']); // only the ticked one went
  assert.deepStrictEqual((await c.delete('/api/shopping/items?all=1')).body.items, []);
});

test('shopping list input is checked', async () => {
  const id = await addRecipe(alice, 'Checks');
  const before = (await bob.get('/api/shopping')).body.items.length;
  const bad = async (body) => (await bob.post('/api/shopping/items', body)).status;
  assert.strictEqual(await bad({}), 400);
  assert.strictEqual(await bad({ items: [] }), 400);
  assert.strictEqual(await bad({ items: [{ text: '   ' }] }), 400);
  assert.strictEqual(await bad({ items: [{ text: 5 }] }), 400);
  assert.strictEqual(await bad({ items: [{ text: 'x'.repeat(501) }] }), 400);
  assert.strictEqual(await bad({ items: [{ text: 'ok', recipe_id: 999999 }] }), 404);
  assert.strictEqual(await bad({ items: [{ text: 'ok' }, { text: '' }] }), 400);

  assert.strictEqual((await bob.get('/api/shopping')).body.items.length, before); // a rejected add adds nothing, not even its good lines

  const [item] = (await bob.post('/api/shopping/items', { items: [{ text: 'thing', recipe_id: id }] })).body.items.slice(-1);
  assert.strictEqual((await bob.patch(`/api/shopping/items/${item.id}`, {})).status, 400);
  assert.strictEqual((await bob.patch(`/api/shopping/items/${item.id}`, { checked: 'yes' })).status, 400);
  assert.strictEqual((await bob.patch(`/api/shopping/items/${item.id}`, { text: '' })).status, 400);
});

test('deleting a recipe keeps its shopping items under the old title', async () => {
  const id = await addRecipe(alice, 'Doomed stew');
  const d = await signUp('dave@example.com', 'dave');
  await d.post('/api/shopping/items', { items: [{ text: '1 onion', recipe_id: id }] });
  await alice.delete(`/api/recipes/${id}`);
  const [item] = (await d.get('/api/shopping')).body.items;
  assert.deepStrictEqual([item.text, item.recipe_id, item.recipe_title], ['1 onion', null, 'Doomed stew']);
});

// ---- menu ----

test('a menu is your own running list of recipes, shown on recipes as on_my_menu', async () => {
  const soup = await addRecipe(alice, 'Menu soup');
  const cake = await addRecipe(alice, 'Menu cake');
  assert.deepStrictEqual((await bob.get('/api/menu')).body, { recipes: [] });

  assert.deepStrictEqual((await bob.put(`/api/recipes/${soup}/menu`, { on_menu: true })).body, { on_my_menu: true });
  await bob.put(`/api/recipes/${cake}/menu`, { on_menu: true });
  await bob.put(`/api/recipes/${cake}/menu`, { on_menu: true }); // twice is once
  assert.deepStrictEqual((await bob.get('/api/menu')).body.recipes.map((r) => r.title), ['Menu soup', 'Menu cake']);

  const flag = async (client, id) => (await client.get('/api/recipes')).body.find((r) => r.id === id).on_my_menu;
  assert.strictEqual(await flag(bob, soup), 1);
  assert.strictEqual(await flag(alice, soup), 0); // private
  assert.strictEqual((await bob.get(`/api/recipes/${soup}`)).body.on_my_menu, 1);
  assert.deepStrictEqual((await alice.get('/api/menu')).body.recipes, []);

  await bob.put(`/api/recipes/${soup}/menu`, { on_menu: false });
  assert.deepStrictEqual((await bob.get('/api/menu')).body.recipes.map((r) => r.title), ['Menu cake']);
  await alice.delete(`/api/recipes/${cake}`);
  assert.deepStrictEqual((await bob.get('/api/menu')).body.recipes, []); // a deleted recipe leaves the menu

  await bob.put(`/api/recipes/${soup}/menu`, { on_menu: true });
  assert.deepStrictEqual((await bob.delete('/api/menu')).body, { recipes: [] });
  assert.deepStrictEqual((await bob.get('/api/menu')).body.recipes, []);
});

test('menu input is checked', async () => {
  const id = await addRecipe(alice, 'Menu checks');
  assert.strictEqual((await bob.put(`/api/recipes/${id}/menu`, { on_menu: 'yes' })).status, 400);
  assert.strictEqual((await bob.put('/api/recipes/999999/menu', { on_menu: true })).status, 404);
});

test('shopping and menu need a signed-in person', async () => {
  const anon = createClient(server.base);
  assert.strictEqual((await anon.get('/api/shopping')).status, 401);
  assert.strictEqual((await anon.get('/api/menu')).status, 401);
});

test('Undo can put a ticked-off item back as it was', async () => {
  const { status, body } = await bob.post('/api/shopping/items', { items: [{ text: 'put back', checked: true }] });
  assert.strictEqual(status, 201);
  assert.strictEqual(body.items.find((i) => i.text === 'put back').checked, true);
  assert.strictEqual((await bob.post('/api/shopping/items', { items: [{ text: 'x', checked: 'yes' }] })).status, 400);
});
