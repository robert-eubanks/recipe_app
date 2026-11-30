const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const { MIGRATIONS } = require('./migrations');

const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_PATH = path.join(DATA_DIR, 'recipes.db');

// Promise wrapper around one raw sqlite3 connection.
function wrap(raw) {
  return {
    run: (sql, params = []) =>
      new Promise((resolve, reject) => {
        raw.run(sql, params, function onRun(err) {
          if (err) reject(err);
          else resolve(this);
        });
      }),
    get: (sql, params = []) =>
      new Promise((resolve, reject) => raw.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)))),
    all: (sql, params = []) =>
      new Promise((resolve, reject) => raw.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)))),
    close: () => new Promise((resolve, reject) => raw.close((err) => (err ? reject(err) : resolve()))),
  };
}

// Opens a connection with the settings every connection needs. (foreign_keys and
// busy_timeout are per-connection, so each new connection must set them.)
async function openConnection() {
  const raw = await new Promise((resolve, reject) => {
    const conn = new sqlite3.Database(DB_PATH, (err) => (err ? reject(err) : resolve(conn)));
  });
  const conn = wrap(raw);
  // The CLI, backups and the server can touch the same file; wait briefly instead of failing.
  await conn.run('PRAGMA busy_timeout = 5000');
  await conn.run('PRAGMA foreign_keys = ON');
  return conn;
}

// Before the accounts schema is first applied, keep a copy of the existing
// database so the migration can always be undone.
function backupBeforeAccounts() {
  const backupPath = `${DB_PATH}.bak-pre-accounts`;
  try {
    if (fs.existsSync(DB_PATH) && fs.statSync(DB_PATH).size > 0 && !fs.existsSync(backupPath)) {
      fs.copyFileSync(DB_PATH, backupPath);
      console.log('Backed up existing database to', backupPath);
    }
  } catch (err) {
    console.error('Could not back up the database before migrating:', err.message);
  }
}

class Database {
  constructor() {
    backupBeforeAccounts();
    // Resolves once the schema is up to date; startup code should await this.
    this.ready = this.open();
    this.ready.catch((err) => console.error('Error opening database', err));
  }

  async open() {
    this.conn = await openConnection();
    console.log('Connected to SQLite database at', DB_PATH);
    // Readers no longer block the writer (and vice versa), and a crash can't leave a half-written file.
    await this.conn.run('PRAGMA journal_mode = WAL');
    await this.migrate();
  }

  // Applies, in order, every migration newer than the database's user_version.
  // Each runs in its own transaction together with the version bump.
  async migrate() {
    const { user_version: current } = await this.conn.get('PRAGMA user_version');
    const pending = MIGRATIONS.filter((m) => m.version > current);
    if (pending.length === 0) return;

    if (current > 0) {
      const copy = `${DB_PATH}.bak-pre-migration-v${pending[0].version}`;
      try {
        if (!fs.existsSync(copy)) {
          await this.conn.run('PRAGMA wal_checkpoint(TRUNCATE)');
          fs.copyFileSync(DB_PATH, copy);
          console.log('Backed up database before migrating to', copy);
        }
      } catch (err) {
        console.error('Could not back up the database before migrating:', err.message);
      }
    }

    for (const migration of pending) {
      await this.conn.run('BEGIN IMMEDIATE');
      try {
        await migration.up(this.conn);
        await this.conn.run(`PRAGMA user_version = ${Number(migration.version)}`);
        await this.conn.run('COMMIT');
        console.log(`Database migrated to version ${migration.version}`);
      } catch (err) {
        await this.conn.run('ROLLBACK').catch(() => {});
        throw new Error(`Migration ${migration.version} failed: ${err.message}`);
      }
    }
  }

  // Every query waits for the schema to be ready, so scripts can start using the
  // database straight away.
  async run(sql, params) { await this.ready; return this.conn.run(sql, params); }
  async get(sql, params) { await this.ready; return this.conn.get(sql, params); }
  async all(sql, params) { await this.ready; return this.conn.all(sql, params); }

  // Runs fn(tx) inside a real transaction on its own connection, so statements
  // from other requests can never join it, and a failure rolls back everything
  // fn did. tx has the same run/get/all API as the database itself.
  async transaction(fn) {
    await this.ready;
    const tx = await openConnection();
    try {
      await tx.run('BEGIN IMMEDIATE');
      const result = await fn(tx);
      await tx.run('COMMIT');
      return result;
    } catch (err) {
      await tx.run('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      await tx.close().catch(() => {});
    }
  }

  async close() { await this.ready; return this.conn.close(); }
}

module.exports = new Database();
