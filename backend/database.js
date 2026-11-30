const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_PATH = path.join(DATA_DIR, 'recipes.db');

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
    // Resolves once the schema is in place; startup code that needs the
    // accounts tables should await this.
    this.ready = new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(DB_PATH, (err) => {
        if (err) {
          console.error('Error opening database', err);
          reject(err);
        } else {
          console.log('Connected to SQLite database at', DB_PATH);
          this.init(resolve);
        }
      });
    });
    this.ready.catch(() => {});
  }

  init(onReady) {
    // Create tables if they don't exist
    this.db.serialize(() => {
      this.db.run('PRAGMA foreign_keys = ON');
      // The CLI and the server can touch the same file; wait briefly instead of failing.
      this.db.run('PRAGMA busy_timeout = 5000');
      // Categories table
      this.db.run(`
        CREATE TABLE IF NOT EXISTS categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT UNIQUE NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Recipes table
      this.db.run(`
        CREATE TABLE IF NOT EXISTS recipes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          source_file TEXT,
          category_id INTEGER,
          servings TEXT,
          prep_time TEXT,
          cook_time TEXT,
          total_time TEXT,
          notes TEXT,
          url TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (category_id) REFERENCES categories(id)
        )
      `);

      // New optional recipe fields (idempotent - safe to run against an existing populated DB)
      const newRecipeColumns = [
        'subtitle TEXT',
        'author TEXT',
        'description TEXT',
        'image_path TEXT',
        'image_credit TEXT',
        'rating INTEGER',
        'nutrition_calories TEXT',
        'nutrition_protein TEXT',
        'nutrition_fat TEXT',
        'nutrition_carbs TEXT',
        'nutrition_fiber TEXT',
        'nutrition_sugar TEXT',
        'nutrition_sodium TEXT',
        'nutrition_cholesterol TEXT',
        'layout TEXT'
      ];
      for (const columnDef of newRecipeColumns) {
        this.db.run(`ALTER TABLE recipes ADD COLUMN ${columnDef}`, (err) => {
          if (err && !/duplicate column name/.test(err.message)) {
            console.error(`Error adding column (${columnDef}):`, err);
          }
        });
      }

      // Ingredients table
      this.db.run(`
        CREATE TABLE IF NOT EXISTS ingredients (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipe_id INTEGER NOT NULL,
          text TEXT NOT NULL,
          order_num INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
        )
      `);

      // Instructions table
      this.db.run(`
        CREATE TABLE IF NOT EXISTS instructions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipe_id INTEGER NOT NULL,
          text TEXT NOT NULL,
          order_num INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
        )
      `);

      // Free-text metadata tags (cuisine, meal type, etc.) for search/indexing.
      // Normalized so a tag index / table of contents can be built from `tags`.
      this.db.run(`
        CREATE TABLE IF NOT EXISTS tags (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE
        )
      `);
      this.db.run(`
        CREATE TABLE IF NOT EXISTS recipe_tags (
          recipe_id INTEGER NOT NULL,
          tag_id INTEGER NOT NULL,
          PRIMARY KEY (recipe_id, tag_id),
          FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
          FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
        )
      `);
      this.db.run('CREATE INDEX IF NOT EXISTS idx_recipe_tags_tag ON recipe_tags(tag_id)');

      // Log of each time a recipe was cooked, with an optional review
      this.db.run(`
        CREATE TABLE IF NOT EXISTS cook_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipe_id INTEGER NOT NULL,
          cooked_on DATE NOT NULL,
          review TEXT,
          cooked_by TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
        )
      `);
      this.db.run('CREATE INDEX IF NOT EXISTS idx_cook_log_recipe ON cook_log(recipe_id, cooked_on DESC)');

      // Optional sub-recipe grouping (e.g. "Cake" vs "Icing"), null = ungrouped
      for (const table of ['ingredients', 'instructions']) {
        this.db.run(`ALTER TABLE ${table} ADD COLUMN section TEXT`, (err) => {
          if (err && !/duplicate column name/.test(err.message)) {
            console.error(`Error adding section column to ${table}:`, err);
          }
        });
      }

      // ---- Accounts ----
      // email and username are unique ignoring case. A user starts as 'invited'
      // (created by an admin, no password yet), becomes 'active' when they accept
      // the invitation, and can be 'disabled' by an admin.
      this.db.run(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          username TEXT UNIQUE COLLATE NOCASE,
          password_hash TEXT,
          role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
          status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
          created_by INTEGER REFERENCES users(id),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          activated_at DATETIME,
          last_login_at DATETIME
        )
      `);

      // Single-use invite and password-reset links. Only a hash of the token is kept.
      this.db.run(`
        CREATE TABLE IF NOT EXISTS user_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('invite', 'reset')),
          token_hash TEXT NOT NULL UNIQUE,
          expires_at INTEGER NOT NULL,
          used_at INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      this.db.run('CREATE INDEX IF NOT EXISTS idx_user_tokens_user ON user_tokens(user_id, type)');

      // Login sessions. The id is a hash of the cookie value.
      this.db.run(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `);
      this.db.run('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');

      // One rating per person per recipe; the displayed rating is the average.
      this.db.run(`
        CREATE TABLE IF NOT EXISTS ratings (
          recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 5),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (recipe_id, user_id)
        )
      `);

      // Cumulative notes/comments: anyone can add, each person manages their own.
      this.db.run(`
        CREATE TABLE IF NOT EXISTS comments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id),
          body TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      this.db.run('CREATE INDEX IF NOT EXISTS idx_comments_recipe ON comments(recipe_id, created_at)');

      // Who owns each recipe and who logged each cook. NULL = pre-accounts data,
      // which is adopted by the first admin and until then editable by admins only.
      for (const [table, column] of [['recipes', 'owner_id'], ['cook_log', 'user_id']]) {
        this.db.run(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER REFERENCES users(id)`, (err) => {
          if (err && !/duplicate column name/.test(err.message)) {
            console.error(`Error adding ${column} to ${table}:`, err);
          }
        });
      }

      // Runs after everything queued above, so awaiting `ready` guarantees the schema exists.
      this.db.run('SELECT 1', () => onReady());
    });
  }

  // Helper to run queries with promises
  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) reject(err);
        else resolve(this);
      });
    });
  }

  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }

  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  close() {
    return new Promise((resolve, reject) => {
      this.db.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}

module.exports = new Database();
