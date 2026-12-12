const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { startServer, createClient } = require('./test-helpers/server');

const PASSWORD = 'correct horse battery staple';
const PHOTO = path.join(__dirname, 'test-fixtures', 'sample.jpg');
const recipeBody = (title, extra = {}) => ({ title, ingredients: [{ text: 'salt' }], instructions: [{ text: 'stir' }], ...extra });

let server;
let admin; let alice; let bob;

async function signUp(email, username, role) {
  const created = await admin.post('/api/admin/users', { email, role });
  assert.strictEqual(created.status, 201, JSON.stringify(created.body));
  const client = createClient(server.base);
  const res = await client.post('/api/auth/accept-invite', { token: server.tokenFor(email), username, password: PASSWORD });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  return client;
}
const addRecipe = async (client, title, extra) => (await client.post('/api/recipes', recipeBody(title, extra))).body.id;
const getRecipe = async (client, id) => (await client.get(`/api/recipes/${id}`)).body;
const listedFor = async (client, id) => (await client.get('/api/recipes')).body.find((r) => r.id === id);

test.before(async () => {
  server = await startServer({ env: { ADMIN_EMAIL: 'boss@example.com' } });
  admin = createClient(server.base);
  await admin.post('/api/auth/accept-invite', { token: server.tokenFor('boss@example.com'), username: 'boss', password: PASSWORD });
  alice = await signUp('alice@example.com', 'alice');
  bob = await signUp('bob@example.com', 'bob');
});
test.after(() => server.close());

// ---- viewing and adding ----

test('everyone can see everyone\'s recipes, with who added each', async () => {
  const id = await addRecipe(alice, 'Alice soup');
  for (const who of [alice, bob, admin]) {
    const list = (await who.get('/api/recipes')).body;
    const found = list.find((r) => r.id === id);
    assert.ok(found, 'visible to everyone');
    assert.strictEqual(found.owner_username, 'alice');
  }
  assert.strictEqual((await getRecipe(bob, id)).title, 'Alice soup');
});

test('a new recipe belongs to whoever added it, and the legacy rating/notes columns are not exposed', async () => {
  const id = await addRecipe(bob, 'Bob bread');
  const [row] = await server.sql('SELECT owner_id FROM recipes WHERE id = ?', [id]);
  const [bobRow] = await server.sql("SELECT id FROM users WHERE username = 'bob'");
  assert.strictEqual(row.owner_id, bobRow.id);
  const recipe = await getRecipe(bob, id);
  assert.ok(!('rating' in recipe) && !('notes' in recipe));
  const listed = (await bob.get('/api/recipes')).body.find((r) => r.id === id);
  assert.ok(!('rating' in listed) && !('notes' in listed));
});

test('can_edit tells each viewer whether the recipe is theirs to change', async () => {
  const id = await addRecipe(alice, 'Alice stew');
  assert.strictEqual((await getRecipe(alice, id)).can_edit, true);
  assert.strictEqual((await getRecipe(bob, id)).can_edit, false);
  assert.strictEqual((await getRecipe(admin, id)).can_edit, true);
  const inList = async (who) => (await who.get('/api/recipes')).body.find((r) => r.id === id).can_edit;
  assert.deepStrictEqual([await inList(alice), await inList(bob), await inList(admin)], [true, false, true]);
});

// ---- editing and deleting ----

test('you can edit and delete your own recipe', async () => {
  const id = await addRecipe(alice, 'Alice original');
  assert.strictEqual((await alice.put(`/api/recipes/${id}`, recipeBody('Alice renamed'))).status, 200);
  assert.strictEqual((await getRecipe(alice, id)).title, 'Alice renamed');
  assert.strictEqual((await alice.delete(`/api/recipes/${id}`)).status, 200);
  assert.strictEqual((await alice.get(`/api/recipes/${id}`)).status, 404);
});

test('you cannot edit, delete or change the photo of someone else\'s recipe', async () => {
  const id = await addRecipe(alice, 'Alice protected', { ingredients: [{ text: 'original salt' }] });
  const put = await bob.put(`/api/recipes/${id}`, recipeBody('Hijacked'));
  assert.strictEqual(put.status, 403);
  assert.match(put.body.error, /only change recipes you added/);
  assert.strictEqual((await bob.delete(`/api/recipes/${id}`)).status, 403);
  assert.strictEqual((await bob.upload(`/api/recipes/${id}/photo`, 'photo', PHOTO, 'image/jpeg')).status, 403);
  assert.strictEqual((await bob.post(`/api/recipes/${id}/photo-from-url`, { url: 'https://example.com/a.jpg' })).status, 403);

  const after = await getRecipe(alice, id);
  assert.strictEqual(after.title, 'Alice protected');
  assert.strictEqual(after.ingredients[0].text, 'original salt');
  assert.strictEqual(after.image_path, null);
});

test('an admin can edit and delete anyone\'s recipe, and the owner is unchanged', async () => {
  const id = await addRecipe(bob, 'Bob original');
  assert.strictEqual((await admin.put(`/api/recipes/${id}`, recipeBody('Fixed by admin'))).status, 200);
  const edited = await getRecipe(bob, id);
  assert.strictEqual(edited.title, 'Fixed by admin');
  assert.strictEqual(edited.owner_username, 'bob');
  assert.strictEqual((await admin.upload(`/api/recipes/${id}/photo`, 'photo', PHOTO, 'image/jpeg')).status, 200);
  assert.strictEqual((await admin.delete(`/api/recipes/${id}`)).status, 200);
});

test('owners can change their own photo', async () => {
  const id = await addRecipe(alice, 'Alice with photo');
  assert.strictEqual((await alice.upload(`/api/recipes/${id}/photo`, 'photo', PHOTO, 'image/jpeg')).status, 200);
  assert.match((await getRecipe(alice, id)).image_path, /^\/uploads\//);
});

test('unknown recipes are 404, not 403', async () => {
  assert.strictEqual((await bob.put('/api/recipes/99999', recipeBody('x'))).status, 404);
  assert.strictEqual((await bob.delete('/api/recipes/99999')).status, 404);
});

test('recipes from before accounts with no owner can only be changed by admins', async () => {
  await server.sql("INSERT INTO recipes (title) VALUES ('Orphan recipe')");
  const [{ id }] = await server.sql("SELECT id FROM recipes WHERE title = 'Orphan recipe'");
  assert.strictEqual((await bob.put(`/api/recipes/${id}`, recipeBody('Mine now'))).status, 403);
  assert.strictEqual((await bob.delete(`/api/recipes/${id}`)).status, 403);
  assert.strictEqual((await getRecipe(bob, id)).can_edit, false);
  assert.strictEqual((await admin.put(`/api/recipes/${id}`, recipeBody('Orphan renamed'))).status, 200);
});

test('a demoted admin loses the power to edit others\' recipes immediately', async () => {
  const carol = await signUp('carol@example.com', 'carol', 'admin');
  const id = await addRecipe(alice, 'Alice for carol');
  assert.strictEqual((await carol.put(`/api/recipes/${id}`, recipeBody('Carol edit'))).status, 200);
  const [{ id: carolId }] = await server.sql("SELECT id FROM users WHERE username = 'carol'");
  await admin.patch(`/api/admin/users/${carolId}`, { role: 'user' });
  assert.strictEqual((await carol.put(`/api/recipes/${id}`, recipeBody('Carol again'))).status, 403);
});

test('only administrators can add a category', async () => {
  const denied = await bob.post('/api/categories', { name: 'Bob\'s Category' });
  assert.strictEqual(denied.status, 403);
  const ok = await admin.post('/api/categories', { name: 'Admin Category' });
  assert.strictEqual(ok.status, 201);
});

// ---- ratings: one per person, shown as an average ----

test('each person has one rating per recipe; everyone sees the average', async () => {
  const id = await addRecipe(alice, 'Rated dish');
  assert.deepStrictEqual(await getRecipe(bob, id).then((r) => [r.rating_avg, r.rating_count, r.my_rating]), [null, 0, null]);

  const a = await alice.put(`/api/recipes/${id}/rating`, { rating: 4 });
  assert.deepStrictEqual(a.body, { my_rating: 4, rating_avg: 4, rating_count: 1 });
  const b = await bob.put(`/api/recipes/${id}/rating`, { rating: 1 });
  assert.deepStrictEqual(b.body, { my_rating: 1, rating_avg: 2.5, rating_count: 2 });

  const asAlice = await getRecipe(alice, id);
  const asBob = await getRecipe(bob, id);
  assert.deepStrictEqual([asAlice.rating_avg, asAlice.rating_count, asAlice.my_rating], [2.5, 2, 4]);
  assert.deepStrictEqual([asBob.rating_avg, asBob.rating_count, asBob.my_rating], [2.5, 2, 1]);
  const listed = (await bob.get('/api/recipes')).body.find((r) => r.id === id);
  assert.deepStrictEqual([listed.rating_avg, listed.rating_count, listed.my_rating], [2.5, 2, 1]);
});

test('re-rating replaces your rating instead of adding another', async () => {
  const id = await addRecipe(alice, 'Re-rated dish');
  await alice.put(`/api/recipes/${id}/rating`, { rating: 2 });
  await bob.put(`/api/recipes/${id}/rating`, { rating: 5 });
  const again = await alice.put(`/api/recipes/${id}/rating`, { rating: 4 });
  assert.deepStrictEqual(again.body, { my_rating: 4, rating_avg: 4.5, rating_count: 2 });
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM ratings WHERE recipe_id = ?', [id]))[0].n, 2);
});

test('rating 0 removes just your rating', async () => {
  const id = await addRecipe(alice, 'Un-rated dish');
  await alice.put(`/api/recipes/${id}/rating`, { rating: 5 });
  await bob.put(`/api/recipes/${id}/rating`, { rating: 3 });
  const cleared = await alice.put(`/api/recipes/${id}/rating`, { rating: 0 });
  assert.deepStrictEqual(cleared.body, { my_rating: null, rating_avg: 3, rating_count: 1 });
});

test('the average rounds to two decimals', async () => {
  const id = await addRecipe(alice, 'Thirds dish');
  await alice.put(`/api/recipes/${id}/rating`, { rating: 5 });
  await bob.put(`/api/recipes/${id}/rating`, { rating: 5 });
  const res = await admin.put(`/api/recipes/${id}/rating`, { rating: 4 });
  assert.strictEqual(res.body.rating_avg, 4.67);
});

test('invalid ratings and unknown recipes are rejected', async () => {
  const id = await addRecipe(alice, 'Strict dish');
  for (const rating of [6, -1, 'abc', 2.5, '4abc', {}, [3]]) {
    const res = await bob.put(`/api/recipes/${id}/rating`, { rating });
    assert.strictEqual(res.status, 400, `rating ${JSON.stringify(rating)}`);
  }
  assert.strictEqual((await bob.put(`/api/recipes/${id}/rating`, { rating: '4' })).body.my_rating, 4, 'a numeric string is fine');
  assert.strictEqual((await bob.put('/api/recipes/99999/rating', { rating: 3 })).status, 404);
  assert.strictEqual((await createClient(server.base).put(`/api/recipes/${id}/rating`, { rating: 3 })).status, 401);
});

test('you can rate your own recipe, and editing a recipe never disturbs ratings', async () => {
  const id = await addRecipe(alice, 'Self rated');
  await alice.put(`/api/recipes/${id}/rating`, { rating: 5 });
  await bob.put(`/api/recipes/${id}/rating`, { rating: 3 });
  await alice.put(`/api/recipes/${id}`, { ...recipeBody('Self rated v2'), rating: 1 });
  const recipe = await getRecipe(alice, id);
  assert.deepStrictEqual([recipe.rating_avg, recipe.rating_count, recipe.my_rating], [4, 2, 5]);
});

test('a rating and notes entered while adding a recipe become the author\'s own', async () => {
  const id = await addRecipe(alice, 'Rated at creation', { rating: 4, notes: '  Double the garlic  ' });
  const recipe = await getRecipe(alice, id);
  assert.deepStrictEqual([recipe.rating_avg, recipe.rating_count, recipe.my_rating], [4, 1, 4]);
  const comments = (await alice.get(`/api/recipes/${id}/comments`)).body;
  assert.deepStrictEqual(comments.map((c) => [c.username, c.body]), [['alice', 'Double the garlic']]);
  assert.strictEqual((await alice.post('/api/recipes', recipeBody('Bad rating', { rating: 9 }))).status, 400);
});

test('deleting a recipe removes its ratings and comments', async () => {
  const id = await addRecipe(alice, 'Short lived');
  await bob.put(`/api/recipes/${id}/rating`, { rating: 5 });
  await bob.post(`/api/recipes/${id}/comments`, { body: 'nice' });
  await alice.delete(`/api/recipes/${id}`);
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM ratings WHERE recipe_id = ?', [id]))[0].n, 0);
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM comments WHERE recipe_id = ?', [id]))[0].n, 0);
});

// ---- comments: cumulative ----

test('comments accumulate from different people, oldest first, with their authors', async () => {
  const id = await addRecipe(alice, 'Discussed dish');
  await alice.post(`/api/recipes/${id}/comments`, { body: 'First thoughts' });
  await bob.post(`/api/recipes/${id}/comments`, { body: 'Needs more salt' });
  await admin.post(`/api/recipes/${id}/comments`, { body: 'Agreed' });
  const list = (await bob.get(`/api/recipes/${id}/comments`)).body;
  assert.deepStrictEqual(list.map((c) => [c.username, c.body]), [['alice', 'First thoughts'], ['bob', 'Needs more salt'], ['boss', 'Agreed']]);
  assert.strictEqual((await getRecipe(bob, id)).comment_count, 3);
});

test('comments are trimmed, and empty or oversized ones are refused', async () => {
  const id = await addRecipe(alice, 'Strict comments');
  assert.strictEqual((await bob.post(`/api/recipes/${id}/comments`, { body: '   ' })).status, 400);
  assert.strictEqual((await bob.post(`/api/recipes/${id}/comments`, {})).status, 400);
  assert.strictEqual((await bob.post(`/api/recipes/${id}/comments`, { body: { a: 1 } })).status, 400);
  assert.strictEqual((await bob.post(`/api/recipes/${id}/comments`, { body: 'x'.repeat(5001) })).status, 400);
  const ok = await bob.post(`/api/recipes/${id}/comments`, { body: '  tidy  ' });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.body.body, 'tidy');
  assert.strictEqual((await bob.post('/api/recipes/99999/comments', { body: 'hi' })).status, 404);
});

test('you can edit only your own comment, and it is marked edited', async () => {
  const id = await addRecipe(alice, 'Editable comments');
  const c = (await bob.post(`/api/recipes/${id}/comments`, { body: 'Original' })).body;
  assert.strictEqual(c.edited, false);
  assert.strictEqual((await alice.put(`/api/comments/${c.id}`, { body: 'Alice rewrites Bob' })).status, 403);
  assert.strictEqual((await admin.put(`/api/comments/${c.id}`, { body: 'Admin rewrites Bob' })).status, 403, 'even admins cannot reword someone else');
  const edited = await bob.put(`/api/comments/${c.id}`, { body: 'Reworded' });
  assert.strictEqual(edited.status, 200);
  assert.strictEqual(edited.body.body, 'Reworded');
  assert.strictEqual(edited.body.edited, true);
  assert.strictEqual((await bob.put(`/api/comments/${c.id}`, { body: '  ' })).status, 400);
  assert.strictEqual((await bob.put('/api/comments/99999', { body: 'x' })).status, 404);
});

test('you can delete your own comment; admins can delete any; others cannot', async () => {
  const id = await addRecipe(alice, 'Deletable comments');
  const mine = (await bob.post(`/api/recipes/${id}/comments`, { body: 'mine' })).body;
  const other = (await bob.post(`/api/recipes/${id}/comments`, { body: 'other' })).body;
  assert.strictEqual((await alice.delete(`/api/comments/${mine.id}`)).status, 403, 'recipe owner cannot delete others\' comments');
  assert.strictEqual((await bob.delete(`/api/comments/${mine.id}`)).status, 200);
  assert.strictEqual((await admin.delete(`/api/comments/${other.id}`)).status, 200);
  assert.strictEqual((await bob.delete(`/api/comments/${other.id}`)).status, 404);
  assert.deepStrictEqual((await alice.get(`/api/recipes/${id}/comments`)).body, []);
});

test('can_edit and can_delete are computed for each viewer', async () => {
  const id = await addRecipe(alice, 'Flags');
  await bob.post(`/api/recipes/${id}/comments`, { body: 'bob says' });
  const flags = async (who) => { const [c] = (await who.get(`/api/recipes/${id}/comments`)).body; return [c.can_edit, c.can_delete]; };
  assert.deepStrictEqual(await flags(bob), [true, true]);
  assert.deepStrictEqual(await flags(alice), [false, false]);
  assert.deepStrictEqual(await flags(admin), [false, true]);
});

test('search finds recipes by what people wrote in comments', async () => {
  const id = await addRecipe(alice, 'Plain title');
  await bob.post(`/api/recipes/${id}/comments`, { body: 'Tastes amazing with saffron' });
  const hits = (await alice.get('/api/search?q=saffron')).body;
  assert.ok(hits.some((r) => r.id === id));
  assert.ok(hits.every((r) => !('notes' in r) && 'rating_avg' in r && 'my_rating' in r));
});

// ---- cook log ----

test('a cook entry is attributed to who logged it; you can delete your own, admins any', async () => {
  const id = await addRecipe(alice, 'Cooked dish');
  const mine = await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-01', review: 'good' });
  assert.strictEqual(mine.status, 201);
  // A typed "cooked by" name is ignored: every cook belongs to the account that logged it.
  const theirs = await alice.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-02', cooked_by: 'The whole family' });

  const asBob = (await bob.get(`/api/recipes/${id}/cooks`)).body.entries;
  const bobsEntry = asBob.find((e) => e.id === mine.body.id);
  const alicesEntry = asBob.find((e) => e.id === theirs.body.id);
  assert.strictEqual(bobsEntry.cooked_by, 'bob');
  assert.strictEqual(alicesEntry.cooked_by, 'alice');
  assert.deepStrictEqual([bobsEntry.can_delete, alicesEntry.can_delete], [true, false]);

  assert.strictEqual((await bob.delete(`/api/cooks/${alicesEntry.id}`)).status, 403);
  assert.strictEqual((await alice.delete(`/api/cooks/${bobsEntry.id}`)).status, 403);
  assert.strictEqual((await admin.delete(`/api/cooks/${alicesEntry.id}`)).status, 200);
  assert.strictEqual((await bob.delete(`/api/cooks/${bobsEntry.id}`)).status, 200);
  assert.strictEqual((await bob.delete(`/api/cooks/${bobsEntry.id}`)).status, 404);
});

test('logging the same recipe twice on one day keeps one entry', async () => {
  const id = await addRecipe(alice, 'Once a day');
  const first = await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-05' });
  assert.strictEqual(first.status, 201);
  assert.strictEqual(first.body.already_logged, false);
  assert.strictEqual(first.body.cooked_by, 'bob');
  const again = await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-05' });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.body.already_logged, true);
  assert.strictEqual(again.body.id, first.body.id);
  // Someone else cooking it the same day is a separate entry.
  assert.strictEqual((await alice.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-05' })).status, 201);
  assert.strictEqual((await bob.get(`/api/recipes/${id}/cooks`)).body.total, 2);
});

test('you can change the date and note of your own cook entry', async () => {
  const id = await addRecipe(alice, 'Change my cook');
  const entry = (await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-10' })).body;

  const moved = await bob.patch(`/api/cooks/${entry.id}`, { cooked_on: '2026-11-09', review: '  Added more garlic  ' });
  assert.strictEqual(moved.status, 200);
  assert.strictEqual(moved.body.cooked_on, '2026-11-09');
  assert.strictEqual(moved.body.review, 'Added more garlic');
  // Clearing the note.
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, { review: '' })).body.review, null);

  // Moving onto a day you already logged is refused rather than making a duplicate.
  await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-08' });
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, { cooked_on: '2026-11-08' })).status, 409);

  // Bad input, other people's entries, and missing entries.
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, { cooked_on: 'yesterday' })).status, 400);
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, {})).status, 400);
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, { review: 'x'.repeat(5001) })).status, 400);
  assert.strictEqual((await alice.patch(`/api/cooks/${entry.id}`, { review: 'not mine' })).status, 403);
  assert.strictEqual((await admin.patch(`/api/cooks/${entry.id}`, { review: 'admin fix' })).status, 200);
  assert.strictEqual((await bob.patch('/api/cooks/999999', { review: 'x' })).status, 404);
});

test('impossible calendar dates are refused when logging or changing a cook', async () => {
  const id = await addRecipe(alice, 'Real dates only');
  for (const day of ['2026-02-30', '2026-02-31', '2026-04-31', '2026-13-01', '2026-00-10', '2026-1-5', 'today', '']) {
    assert.strictEqual((await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: day })).status, 400, day);
  }
  assert.strictEqual((await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: 12345 })).status, 400);
  // Real edge days are fine: leap day in a leap year, month ends.
  assert.strictEqual((await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2024-02-29' })).status, 201);
  const entry = (await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-04-30' })).body;
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, { cooked_on: '2025-02-29' })).status, 400);
});

test('a cook cannot be logged or moved to a future date (one day of leeway for time zones)', async () => {
  const id = await addRecipe(alice, 'No future cooks');
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const future = await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: day(3) });
  assert.strictEqual(future.status, 400);
  assert.match(future.body.error, /future/);
  // Tomorrow in UTC can already be today somewhere, so it is allowed.
  assert.strictEqual((await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: day(1) })).status, 201);
  const entry = (await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: day(-1) })).body;
  assert.strictEqual((await bob.patch(`/api/cooks/${entry.id}`, { cooked_on: day(30) })).status, 400);
});

test('a note sent for a day already logged is added to that entry, not dropped', async () => {
  const id = await addRecipe(alice, 'Merge notes');
  await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-21' });
  const first = await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-21', review: 'Needs more cumin' });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.body.already_logged, true);
  assert.strictEqual(first.body.review, 'Needs more cumin');
  const second = await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-21', review: 'Halve the salt' });
  assert.strictEqual(second.body.review, 'Needs more cumin\n\nHalve the salt');
  // A non-text review from an old client is ignored, as it always was.
  assert.strictEqual((await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-22', review: 5 })).status, 201);
});

test('older entries keep a typed name for someone else; it is not credited to whoever logged it', async () => {
  const id = await addRecipe(alice, 'Grandma made it');
  const [{ id: bobId }] = await server.sql("SELECT id FROM users WHERE username = 'bob'");
  await server.sql("INSERT INTO cook_log (recipe_id, cooked_on, cooked_by, user_id) VALUES (?, '2026-09-01', 'Grandma', ?)", [id, bobId]);
  await server.sql("INSERT INTO cook_log (recipe_id, cooked_on, cooked_by) VALUES (?, '2019-01-01', 'BOB')", [id]);
  await server.sql("INSERT INTO cook_log (recipe_id, cooked_on) VALUES (?, '2018-01-01')", [id]);
  await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-10-01' });

  const entries = (await bob.get(`/api/recipes/${id}/cooks`)).body.entries;
  assert.deepStrictEqual(entries.map((e) => [e.cooked_on, e.cooked_by, e.by_logger]), [
    ['2026-10-01', 'bob', true],
    ['2026-09-01', 'Grandma', false],
    ['2019-01-01', 'BOB', false],
    ['2018-01-01', 'Unknown cook', false],
  ]);
  // Bob can still change the entry he logged for Grandma.
  assert.strictEqual(entries[1].can_delete, true);

  const s = (await bob.get(`/api/recipes/${id}/cooks/summary`)).body;
  // The pre-account "BOB" is the same person as bob's account; Grandma is her own person.
  assert.deepStrictEqual(s.cooked_by.map((p) => [p.name, p.count, p.is_me]), [
    ['bob', 2, true], ['Grandma', 1, false], ['Unknown cook', 1, false],
  ]);
  assert.strictEqual(s.my_count, 2);
  assert.strictEqual(s.my_last_cooked_on, '2026-10-01');
  // Bob's latest entry for the Cooked today button is his own, not Grandma's.
  assert.strictEqual(s.my_latest.cooked_on, '2026-10-01');
});

test('many taps at once still log one cook for the day', async () => {
  const id = await addRecipe(alice, 'Rapid taps');
  const results = await Promise.all(Array.from({ length: 8 }, () => bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-11-20' })));
  assert.ok(results.every((r) => r.status === 201 || r.status === 200));
  assert.strictEqual(results.filter((r) => r.status === 201).length, 1);
  assert.strictEqual(new Set(results.map((r) => r.body.id)).size, 1);
  assert.strictEqual((await bob.get(`/api/recipes/${id}/cooks`)).body.total, 1);
});

test('the cook summary shows who cooked a recipe, how often, and your latest', async () => {
  const id = await addRecipe(alice, 'Summary dish');
  await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-10-01' });
  await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-10-15', review: 'better' });
  await alice.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-10-20' });
  await server.sql("INSERT INTO cook_log (recipe_id, cooked_on, cooked_by) VALUES (?, '2019-05-05', 'Grandma')", [id]);

  const s = (await bob.get(`/api/recipes/${id}/cooks/summary`)).body;
  assert.strictEqual(s.total, 4);
  assert.strictEqual(s.my_count, 2);
  assert.strictEqual(s.my_latest.cooked_on, '2026-10-15');
  assert.strictEqual(s.my_latest.review, 'better');
  assert.deepStrictEqual(s.cooked_by.map((p) => [p.name, p.count, p.is_me]), [['bob', 2, true], ['alice', 1, false], ['Grandma', 1, false]]);

  const none = (await bob.get(`/api/recipes/${await addRecipe(alice, 'Never cooked')}/cooks/summary`)).body;
  assert.deepStrictEqual(none, { total: 0, last_cooked_on: null, my_count: 0, my_last_cooked_on: null, my_latest: null, cooked_by: [], made_before: [], i_made_before: false });
  assert.strictEqual((await bob.get('/api/recipes/999999/cooks/summary')).status, 404);
});

test('cook entries from before accounts can only be removed by an admin', async () => {
  const id = await addRecipe(alice, 'Old cooks');
  await server.sql("INSERT INTO cook_log (recipe_id, cooked_on, review) VALUES (?, '2020-01-01', 'old')", [id]);
  const [{ id: entryId }] = await server.sql('SELECT id FROM cook_log WHERE recipe_id = ?', [id]);
  assert.strictEqual((await alice.delete(`/api/cooks/${entryId}`)).status, 403);
  assert.strictEqual((await admin.delete(`/api/cooks/${entryId}`)).status, 200);
});

// ---- your own cooking ----

test('recipe lists carry the last day anyone cooked each recipe', async () => {
  const id = await addRecipe(alice, 'Last cooked list');
  await bob.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-09-01' });
  await alice.post(`/api/recipes/${id}/cooks`, { cooked_on: '2026-09-05' });
  const listed = (await alice.get('/api/recipes')).body.find((r) => r.id === id);
  assert.strictEqual(listed.cook_count, 2);
  assert.strictEqual(listed.last_cooked_on, '2026-09-05');
  const neverId = await addRecipe(alice, 'Never cooked list');
  assert.strictEqual((await alice.get('/api/recipes')).body.find((r) => r.id === neverId).last_cooked_on, null);
  assert.strictEqual((await bob.get(`/api/recipes/${id}/cooks/summary`)).body.last_cooked_on, '2026-09-05');

  // Search results carry the same totals, so the cooked filter works on them too.
  const found = (await bob.get('/api/search?q=' + encodeURIComponent('cooked list'))).body;
  const byId = Object.fromEntries(found.map((r) => [r.id, r]));
  assert.strictEqual(byId[id].cook_count, 2);
  assert.strictEqual(byId[id].last_cooked_on, '2026-09-05');
  assert.strictEqual(byId[neverId].cook_count, 0);
  assert.strictEqual(byId[neverId].last_cooked_on, null);
});

test('your cooking journal lists only your own cooks, newest first, with the recipe', async () => {
  const cook = await signUp('journal@example.com', 'journal');
  const other = await signUp('journal2@example.com', 'journaltwo');
  const a = await addRecipe(alice, 'Journal A');
  const b = await addRecipe(alice, 'Journal B');
  await cook.post(`/api/recipes/${a}/cooks`, { cooked_on: '2026-08-01', review: 'first try' });
  await cook.post(`/api/recipes/${b}/cooks`, { cooked_on: '2026-08-10' });
  await other.post(`/api/recipes/${a}/cooks`, { cooked_on: '2026-08-05' });
  const [{ id: cookId }] = await server.sql("SELECT id FROM users WHERE username = 'journal'");
  // An older entry this person logged for someone else is not their cook.
  await server.sql("INSERT INTO cook_log (recipe_id, cooked_on, cooked_by, user_id) VALUES (?, '2026-08-20', 'Grandma', ?)", [a, cookId]);

  const journal = (await cook.get('/api/me/cooks')).body;
  assert.strictEqual(journal.total, 2);
  assert.deepStrictEqual(journal.entries.map((e) => [e.title, e.cooked_on, e.review]), [
    ['Journal B', '2026-08-10', null],
    ['Journal A', '2026-08-01', 'first try'],
  ]);
  const paged = (await cook.get('/api/me/cooks?limit=1&page=2')).body;
  assert.deepStrictEqual([paged.pages, paged.entries[0].title], [2, 'Journal A']);
});

test('your cooking stats: totals, most cooked, and favorites not made in a while', async () => {
  const cook = await signUp('stats@example.com', 'statsperson');
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const often = await addRecipe(alice, 'Stats often');
  const once = await addRecipe(alice, 'Stats once');
  const favRecent = await addRecipe(alice, 'Stats fav recent');
  const favOld = await addRecipe(alice, 'Stats fav old');
  const favNever = await addRecipe(alice, 'Stats fav never');
  for (const n of [2, 40, 100]) await cook.post(`/api/recipes/${often}/cooks`, { cooked_on: day(n) });
  await cook.post(`/api/recipes/${once}/cooks`, { cooked_on: day(5) });
  await cook.post(`/api/recipes/${favRecent}/cooks`, { cooked_on: day(10) });
  await cook.post(`/api/recipes/${favOld}/cooks`, { cooked_on: day(200) });
  for (const id of [favRecent, favOld, favNever]) await cook.put(`/api/recipes/${id}/favorite`, { favorite: true });

  const stats = (await cook.get('/api/me/cooking')).body;
  assert.strictEqual(stats.total_cooks, 6);
  assert.strictEqual(stats.recipes_cooked, 4);
  assert.strictEqual(stats.last_30_days, 3);
  assert.deepStrictEqual(stats.most_cooked[0], { id: often, title: 'Stats often', image_path: null, count: 3, last_cooked_on: day(2) });
  // Never cooked first, then the longest ago; the one made 10 days ago is not listed.
  assert.deepStrictEqual(stats.favorites_not_lately.map((r) => [r.title, r.last_cooked_on]), [
    ['Stats fav never', null],
    ['Stats fav old', day(200)],
  ]);
  assert.strictEqual(stats.not_lately_days, 90);

  const fresh = (await (await signUp('fresh@example.com', 'freshperson')).get('/api/me/cooking')).body;
  assert.deepStrictEqual([fresh.total_cooks, fresh.recipes_cooked, fresh.last_30_days, fresh.most_cooked, fresh.favorites_not_lately], [0, 0, 0, [], []]);
});

// ---- input that could be abused ----

test('a recipe\'s source link must be a web address', async () => {
  for (const url of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,hi', 'not a link']) {
    const res = await alice.post('/api/recipes', recipeBody('Bad link', { url }));
    assert.strictEqual(res.status, 400, url);
    assert.match(res.body.error, /http/);
  }
  const id = await addRecipe(alice, 'Good link', { url: 'https://example.com/soup' });
  assert.strictEqual((await alice.put(`/api/recipes/${id}`, { url: 'javascript:alert(1)' })).status, 400);
  assert.strictEqual((await getRecipe(alice, id)).url, 'https://example.com/soup');
});

test('a photo credit has a length limit', async () => {
  const id = await addRecipe(alice, 'Credited');
  const res = await alice.post(`/api/recipes/${id}/photo-from-url`, { url: 'https://example.com/a.jpg', credit: 'x'.repeat(301) });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error, /credit/);
});

test('two admins demoting or disabling each other at once still leaves one admin', async () => {
  for (const change of [{ role: 'user' }, { status: 'disabled' }]) {
    const tag = change.role ? 'demote' : 'disable';
    const dee = await signUp(`dee-${tag}@example.com`, `dee-${tag}`, 'admin');
    const eve = await signUp(`eve-${tag}@example.com`, `eve-${tag}`, 'admin');
    // Leave dee and eve as the only active admins.
    const others = await server.sql(`SELECT id FROM users WHERE role = 'admin' AND username NOT IN ('dee-${tag}', 'eve-${tag}')`);
    const [{ id: deeId }] = await server.sql(`SELECT id FROM users WHERE username = 'dee-${tag}'`);
    const [{ id: eveId }] = await server.sql(`SELECT id FROM users WHERE username = 'eve-${tag}'`);
    for (const { id } of others) await dee.patch(`/api/admin/users/${id}`, { role: 'user' });

    const results = await Promise.all([dee.patch(`/api/admin/users/${eveId}`, change), eve.patch(`/api/admin/users/${deeId}`, change)]);
    const [{ n }] = await server.sql("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'");
    assert.strictEqual(n, 1, `${tag}: ${JSON.stringify(results.map((r) => [r.status, r.body.error]))}`);

    // Put things back for the next round and later tests.
    const survivor = results[0].status === 200 ? dee : eve;
    for (const { id } of others) await survivor.patch(`/api/admin/users/${id}`, { role: 'admin' });
  }
});

// ---- "We've made this" (cooked before, no date) ----

test('"We\'ve made this" marks a recipe as cooked without a date, per person', async () => {
  const id = await addRecipe(alice, 'Grandma pierogi');
  const listed = async (client) => (await client.get('/api/recipes')).body.find((r) => r.id === id);
  assert.strictEqual((await listed(bob)).made_before_count, 0);

  const marked = await bob.put(`/api/recipes/${id}/made-before`, { made: true });
  assert.strictEqual(marked.status, 200);
  assert.deepStrictEqual(marked.body, { made_before_count: 1, i_made_before: true, made_before: [{ name: 'bob', is_me: true }] });
  assert.strictEqual((await bob.put(`/api/recipes/${id}/made-before`, { made: true })).body.made_before_count, 1); // twice is once
  await alice.put(`/api/recipes/${id}/made-before`, { made: true });

  const forBob = await listed(bob);
  assert.strictEqual(forBob.made_before_count, 2);
  assert.strictEqual(forBob.i_made_before, 1);
  assert.strictEqual(forBob.cook_count, 0); // no dated cook was invented
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM cook_log WHERE recipe_id = ?', [id]))[0].n, 0);

  const summary = (await alice.get(`/api/recipes/${id}/cooks/summary`)).body;
  assert.strictEqual(summary.total, 0);
  assert.strictEqual(summary.i_made_before, true);
  assert.deepStrictEqual(summary.made_before.map((p) => p.name).sort(), ['alice', 'bob']);

  // Search carries it too.
  const found = (await bob.get('/api/search?q=pierogi')).body.find((r) => r.id === id);
  assert.strictEqual(found.made_before_count, 2);

  // Unmarking removes only your own mark.
  const unmarked = await bob.put(`/api/recipes/${id}/made-before`, { made: false });
  assert.deepStrictEqual(unmarked.body, { made_before_count: 1, i_made_before: false, made_before: [{ name: 'alice', is_me: false }] });
  assert.strictEqual((await listed(alice)).i_made_before, 1);
});

test('"We\'ve made this" checks its input and the recipe', async () => {
  const id = await addRecipe(alice, 'Made before checks');
  assert.strictEqual((await bob.put(`/api/recipes/${id}/made-before`, { made: 'yes' })).status, 400);
  assert.strictEqual((await bob.put(`/api/recipes/${id}/made-before`, {})).status, 400);
  assert.strictEqual((await bob.put('/api/recipes/999999/made-before', { made: true })).status, 404);
  await bob.put(`/api/recipes/${id}/made-before`, { made: true });
  await alice.delete(`/api/recipes/${id}`);
  assert.strictEqual((await server.sql('SELECT COUNT(*) AS n FROM recipe_made_before WHERE recipe_id = ?', [id]))[0].n, 0);
});

test('"We\'ve made this" can mark many recipes at once, all or nothing', async () => {
  const ids = [await addRecipe(alice, 'Bulk one'), await addRecipe(alice, 'Bulk two'), await addRecipe(bob, 'Bulk three')];
  await alice.put(`/api/recipes/${ids[0]}/made-before`, { made: true });

  const marked = await bob.put('/api/made-before', { recipe_ids: [...ids, ids[0]], made: true });
  assert.strictEqual(marked.status, 200);
  assert.deepStrictEqual(marked.body.recipes.sort((a, b) => a.id - b.id), [
    { id: ids[0], made_before_count: 2, i_made_before: true },
    { id: ids[1], made_before_count: 1, i_made_before: true },
    { id: ids[2], made_before_count: 1, i_made_before: true },
  ]);
  const mine = await server.sql('SELECT recipe_id FROM recipe_made_before WHERE user_id = (SELECT id FROM users WHERE username = ?) ORDER BY recipe_id', ['bob']);
  assert.deepStrictEqual(mine.map((r) => r.recipe_id).filter((id) => ids.includes(id)), ids);

  // An unknown id changes nothing.
  assert.strictEqual((await bob.put('/api/made-before', { recipe_ids: [ids[0], 999999], made: false })).status, 404);
  assert.strictEqual((await listedFor(bob, ids[0])).i_made_before, 1);

  // Unmarking removes only your own marks.
  const unmarked = await bob.put('/api/made-before', { recipe_ids: ids, made: false });
  assert.strictEqual(unmarked.body.recipes.find((r) => r.id === ids[0]).made_before_count, 1);
  assert.strictEqual((await listedFor(alice, ids[0])).i_made_before, 1);
  assert.strictEqual((await listedFor(bob, ids[1])).made_before_count, 0);

  // Bad input.
  for (const body of [{ recipe_ids: ids }, { recipe_ids: [], made: true }, { recipe_ids: 'x', made: true }, { recipe_ids: ['1'], made: true }, { recipe_ids: [0], made: true }]) {
    assert.strictEqual((await bob.put('/api/made-before', body)).status, 400, JSON.stringify(body));
  }
  const tooMany = Array.from({ length: 501 }, (_, i) => i + 1);
  assert.strictEqual((await bob.put('/api/made-before', { recipe_ids: tooMany, made: true })).status, 400);
});
