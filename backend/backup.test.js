const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const sqlite3 = require('sqlite3');
const { startServer, BACKEND_DIR } = require('./test-helpers/server');

const count = (file, table) =>
  new Promise((resolve, reject) => {
    const db = new sqlite3.Database(file, sqlite3.OPEN_READONLY);
    db.get(`SELECT COUNT(*) AS n FROM ${table}`, (err, row) => { db.close(); err ? reject(err) : resolve(row.n); });
  });

test('backup.js copies the database consistently while the server is running, and prunes old copies', async () => {
  const server = await startServer();
  try {
    await server.sql("INSERT INTO recipes (title) VALUES ('Backed up soup'), ('Backed up stew')");
    const env = { ...process.env, DATA_DIR: server.dataDir };
    const run = (...args) => spawnSync(process.execPath, ['backup.js', ...args], { cwd: BACKEND_DIR, env, encoding: 'utf8' });

    const first = run();
    assert.strictEqual(first.status, 0, first.stderr);
    const dir = path.join(server.dataDir, 'backups');
    const [file] = fs.readdirSync(dir);
    assert.match(file, /^recipes-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-\d{3}\.db$/);
    assert.strictEqual(await count(path.join(dir, file), 'recipes'), 2);

    // Unrelated files in the folder are never pruned; only recipes-*.db beyond the newest 7.
    for (let i = 1; i <= 9; i++) fs.writeFileSync(path.join(dir, `recipes-2020-01-0${i}-00-00-00.db`), 'x');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'keep me');
    assert.strictEqual(run().status, 0);
    const left = fs.readdirSync(dir);
    assert.strictEqual(left.filter((f) => f.startsWith('recipes-')).length, 7);
    assert.ok(left.includes('notes.txt'));

    const explicit = path.join(server.dataDir, 'one-off.db');
    assert.strictEqual(run(explicit).status, 0);
    assert.strictEqual(await count(explicit, 'recipes'), 2);
    assert.notStrictEqual(run(explicit).status, 0, 'refuses to overwrite');
  } finally {
    await server.close();
  }
});

test('backup.js says so, and fails, when there is no database', () => {
  const empty = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nodb-'));
  const res = spawnSync(process.execPath, ['backup.js'], { cwd: BACKEND_DIR, env: { ...process.env, DATA_DIR: empty }, encoding: 'utf8' });
  assert.notStrictEqual(res.status, 0);
  assert.match(res.stderr, /No database found/);
});
