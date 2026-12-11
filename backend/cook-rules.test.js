// Unit tests for the cook-log rules that don't need a running server: the v5
// migration (one entry per person per day) and the visibility rule that decides
// whose names a viewer sees.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const sqlite3 = require('sqlite3');
const { MIGRATIONS } = require('./migrations');

function memoryDb() {
  const raw = new sqlite3.Database(':memory:');
  const call = (method) => (sql, params = []) =>
    new Promise((resolve, reject) => raw[method](sql, params, function done(err, result) {
      if (err) reject(err);
      else resolve(method === 'run' ? this : result);
    }));
  return { run: call('run'), get: call('get'), all: call('all') };
}

async function cookLogDb() {
  const db = memoryDb();
  await db.run(`CREATE TABLE cook_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, recipe_id INTEGER NOT NULL, cooked_on DATE NOT NULL,
    review TEXT, cooked_by TEXT, user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  return db;
}

const v5 = MIGRATIONS.find((m) => m.version === 5).up;

test('migration v5 folds same-day duplicates into one entry, keeping every note', async () => {
  const db = await cookLogDb();
  const add = (recipe, user, day, review) =>
    db.run('INSERT INTO cook_log (recipe_id, user_id, cooked_on, review) VALUES (?, ?, ?, ?)', [recipe, user, day, review]);
  await add(1, 7, '2026-11-01', 'first');
  await add(1, 7, '2026-11-01', null);
  await add(1, 7, '2026-11-01', 'second');
  await add(1, 8, '2026-11-01', 'someone else, same day'); // a different person: kept
  await add(1, 7, '2026-11-02', 'another day'); // a different day: kept
  await add(1, null, '2020-01-01', 'before accounts');
  await add(1, null, '2020-01-01', 'before accounts again'); // no user: left alone

  await v5(db);

  const rows = await db.all('SELECT recipe_id, user_id, cooked_on, review FROM cook_log ORDER BY id');
  assert.deepStrictEqual(rows, [
    { recipe_id: 1, user_id: 7, cooked_on: '2026-11-01', review: 'first\n\nsecond' },
    { recipe_id: 1, user_id: 8, cooked_on: '2026-11-01', review: 'someone else, same day' },
    { recipe_id: 1, user_id: 7, cooked_on: '2026-11-02', review: 'another day' },
    { recipe_id: 1, user_id: null, cooked_on: '2020-01-01', review: 'before accounts' },
    { recipe_id: 1, user_id: null, cooked_on: '2020-01-01', review: 'before accounts again' },
  ]);

  // From now on the database itself refuses a second entry for the same day.
  await assert.rejects(
    db.run("INSERT INTO cook_log (recipe_id, user_id, cooked_on) VALUES (1, 7, '2026-11-02')"),
    /UNIQUE constraint failed/
  );
  // Entries without a user are still allowed to repeat.
  await db.run("INSERT INTO cook_log (recipe_id, user_id, cooked_on) VALUES (1, NULL, '2020-01-01')");
});

test('migration v5 on a database with no duplicates changes nothing', async () => {
  const db = await cookLogDb();
  await db.run("INSERT INTO cook_log (recipe_id, user_id, cooked_on, review) VALUES (1, 7, '2026-11-01', 'only')");
  await v5(db);
  assert.deepStrictEqual(await db.all('SELECT user_id, cooked_on, review FROM cook_log'), [{ user_id: 7, cooked_on: '2026-11-01', review: 'only' }]);
});

// ---- visibility ----
// Swaps in a stricter rule ("you only see yourself") to prove every caller hides
// names through visibility.js and still counts hidden people.

function withVisibility(rule, fn) {
  const visibilityPath = path.join(__dirname, 'visibility.js');
  const dependents = ['routes/cooks.js', 'recipe-service.js'].map((f) => path.join(__dirname, f));
  const real = require(visibilityPath);
  require.cache[visibilityPath].exports = { ...real, activityFilter: async (db, viewer) => (userId) => rule(viewer, userId) };
  dependents.forEach((p) => delete require.cache[p]);
  return Promise.resolve(fn()).finally(() => {
    require.cache[visibilityPath].exports = real;
    dependents.forEach((p) => delete require.cache[p]);
  });
}

const onlyMyself = (viewer, userId) => userId === viewer.id;

test('the cook summary hides names the viewer may not see, but still counts them', async () => {
  await withVisibility(onlyMyself, async () => {
    const { cookSummary } = require('./routes/cooks');
    const db = await cookLogDb();
    await db.run('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)');
    await db.run("INSERT INTO users (id, username) VALUES (7, 'me'), (8, 'other')");
    await db.run("INSERT INTO cook_log (recipe_id, user_id, cooked_on) VALUES (1, 7, '2026-11-01'), (1, 8, '2026-11-02'), (1, 8, '2026-11-03')");

    const summary = await cookSummary(db, 1, { id: 7 });
    assert.strictEqual(summary.total, 3);
    assert.deepStrictEqual(summary.cooked_by.map((p) => [p.name, p.count]), [['Someone', 2], ['me', 1]]);
  });
});

test('who favorited a recipe hides names the viewer may not see', async () => {
  await withVisibility(onlyMyself, async () => {
    const { attachFavoriters } = require('./recipe-service');
    const db = memoryDb();
    await db.run('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)');
    await db.run('CREATE TABLE recipe_favorites (user_id INTEGER, recipe_id INTEGER, created_at DATETIME)');
    await db.run("INSERT INTO users (id, username) VALUES (7, 'me'), (8, 'other')");
    await db.run("INSERT INTO recipe_favorites VALUES (8, 1, '2026-01-01'), (7, 1, '2026-01-02')");

    const recipe = await attachFavoriters(db, { id: 1 }, { id: 7 });
    assert.deepStrictEqual(recipe.favorited_by, ['Someone', 'me']);
  });
});

test('today everyone sees everyone', async () => {
  const { activityFilter } = require('./visibility');
  const canSee = await activityFilter(null, { id: 7 });
  assert.deepStrictEqual([canSee(7), canSee(8), canSee(null)], [true, true, true]);
});
