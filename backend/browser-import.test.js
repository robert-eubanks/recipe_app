const test = require('node:test');
const assert = require('node:assert');
const { startServer, createClient } = require('./test-helpers/server');

// The bookmarklet sends a page's JSON-LD from the person's own browser, for
// sites that refuse server requests. The server parses it and fetches nothing.
const PASSWORD = 'correct horse battery staple';
let server; let admin; let anon;

const RECIPE = {
  '@type': 'Recipe',
  name: 'Braised Short Ribs',
  recipeIngredient: ['3 pounds short ribs', '2 cups red wine'],
  recipeInstructions: [{ '@type': 'HowToStep', text: 'Brown the ribs.' }, { '@type': 'HowToStep', text: 'Braise for 3 hours.' }],
};

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL: 'boss@example.com' } });
  admin = createClient(server.base);
  await admin.post('/api/auth/accept-invite', { token: server.tokenFor('boss@example.com'), username: 'boss', password: PASSWORD });
  anon = createClient(server.base);
});
test.after(() => server.close());

test('a recipe sent from the browser becomes a draft, with the page as its source', async () => {
  const res = await admin.post('/api/import/browser', { url: 'https://cooking.example.com/recipes/123-short-ribs', recipe: RECIPE });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.ok, true);
  assert.strictEqual(res.body.recipe.title, 'Braised Short Ribs');
  assert.strictEqual(res.body.recipe.url, 'https://cooking.example.com/recipes/123-short-ribs');
  assert.deepStrictEqual(res.body.recipe.ingredients.map((i) => (typeof i === 'string' ? i : i.text)), ['3 pounds short ribs', '2 cups red wine']);
  assert.strictEqual(res.body.recipe.instructions.length, 2);
});

test('the recipe can sit inside an @graph or an array, as pages publish it', async () => {
  for (const recipe of [{ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, RECIPE] }, [{ '@type': 'Person' }, RECIPE]]) {
    const res = await admin.post('/api/import/browser', { url: 'https://cooking.example.com/r', recipe });
    assert.strictEqual(res.body.recipe.title, 'Braised Short Ribs');
  }
});

test('data with no recipe in it is refused, and a bad page address is left out', async () => {
  const none = await admin.post('/api/import/browser', { url: 'https://cooking.example.com/r', recipe: { '@type': 'Article' } });
  assert.strictEqual(none.body.ok, false);
  assert.deepStrictEqual(none.body.errors, ['No recipe data came from that page']);
  const notObject = await admin.post('/api/import/browser', { url: 'https://cooking.example.com/r', recipe: 'Recipe' });
  assert.strictEqual(notObject.body.ok, false);
  const badUrl = await admin.post('/api/import/browser', { url: 'javascript:alert(1)', recipe: RECIPE });
  assert.strictEqual(badUrl.body.ok, true);
  assert.strictEqual(badUrl.body.recipe.url, '');
});

test('a recipe already saved from the same page is flagged', async () => {
  await admin.post('/api/recipes', { title: 'Ribs', url: 'https://cooking.example.com/recipes/dupe', ingredients: [{ text: 'ribs' }], instructions: [{ text: 'cook' }] });
  const res = await admin.post('/api/import/browser', { url: 'https://cooking.example.com/recipes/dupe', recipe: RECIPE });
  assert.match(res.body.warnings.join(' '), /already exists: "Ribs"/);
});

test('signed-out requests are refused', async () => {
  const res = await anon.post('/api/import/browser', { url: 'https://cooking.example.com/r', recipe: RECIPE });
  assert.strictEqual(res.status, 401);
});
