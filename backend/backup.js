// Makes a consistent, compacted copy of the database that is safe to take while
// the server is running (SQLite's VACUUM INTO), and keeps the newest 7.
//
//   node backup.js              -> $DATA_DIR/backups/recipes-<timestamp>.db
//   node backup.js /some/path   -> that exact file
const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');

const DATA_DIR = process.env.DATA_DIR || __dirname;
const source = path.join(DATA_DIR, 'recipes.db');
const KEEP = 7;

if (!fs.existsSync(source)) {
  console.error(`No database found at ${source}`);
  process.exit(1);
}

const custom = process.argv[2];
const dir = custom ? path.dirname(path.resolve(custom)) : path.join(DATA_DIR, 'backups');
const stamp = new Date().toISOString().replace(/[:T.]/g, '-').slice(0, 23); // to the millisecond, so two runs never collide
const target = custom ? path.resolve(custom) : path.join(dir, `recipes-${stamp}.db`);
fs.mkdirSync(dir, { recursive: true });

if (fs.existsSync(target)) {
  console.error(`Refusing to overwrite ${target}`);
  process.exit(1);
}

const db = new sqlite3.Database(source, sqlite3.OPEN_READONLY, (openErr) => {
  if (openErr) {
    console.error(openErr.message);
    process.exit(1);
  }
  db.run('VACUUM INTO ?', [target], (err) => {
    if (err) {
      console.error('Backup failed:', err.message);
      process.exit(1);
    }
    db.close();
    console.log(`Backup written: ${target} (${fs.statSync(target).size} bytes)`);
    if (!custom) {
      const old = fs.readdirSync(dir).filter((f) => /^recipes-.*\.db$/.test(f)).sort().slice(0, -KEEP);
      for (const f of old) fs.unlinkSync(path.join(dir, f));
      if (old.length) console.log(`Removed ${old.length} older backup(s); keeping the newest ${KEEP}.`);
    }
  });
});
