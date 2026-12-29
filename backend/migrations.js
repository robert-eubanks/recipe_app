// Ordered schema migrations. Never edit one that has shipped: add a new entry
// with the next version number. Each `up` receives a connection that is already
// inside a transaction, and any error rolls the whole step back.
//
// Version 1 is the complete schema as it stood when migrations were introduced.
// It is written to be safe on databases created by older versions of the app
// (every statement is idempotent), so existing data is simply stamped as v1.

async function addColumn(conn, table, columnDef) {
  const column = columnDef.split(' ')[0];
  const columns = await conn.all(`PRAGMA table_info(${table})`);
  if (!columns.some((c) => c.name === column)) {
    await conn.run(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`);
  }
}

const v1 = async (conn) => {
  await conn.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

  await conn.run(`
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
    )`);

  for (const columnDef of [
    'subtitle TEXT', 'author TEXT', 'description TEXT', 'image_path TEXT', 'image_credit TEXT', 'rating INTEGER',
    'nutrition_calories TEXT', 'nutrition_protein TEXT', 'nutrition_fat TEXT', 'nutrition_carbs TEXT',
    'nutrition_fiber TEXT', 'nutrition_sugar TEXT', 'nutrition_sodium TEXT', 'nutrition_cholesterol TEXT',
    'layout TEXT',
  ]) {
    await addColumn(conn, 'recipes', columnDef);
  }

  for (const table of ['ingredients', 'instructions']) {
    await conn.run(`
      CREATE TABLE IF NOT EXISTS ${table} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipe_id INTEGER NOT NULL,
        text TEXT NOT NULL,
        order_num INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
      )`);
    // Optional sub-recipe grouping (e.g. "Cake" vs "Icing"), null = ungrouped
    await addColumn(conn, table, 'section TEXT');
  }

  await conn.run(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE
    )`);
  await conn.run(`
    CREATE TABLE IF NOT EXISTS recipe_tags (
      recipe_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (recipe_id, tag_id),
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_recipe_tags_tag ON recipe_tags(tag_id)');

  await conn.run(`
    CREATE TABLE IF NOT EXISTS cook_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL,
      cooked_on DATE NOT NULL,
      review TEXT,
      cooked_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_cook_log_recipe ON cook_log(recipe_id, cooked_on DESC)');

  // ---- Accounts ----
  // email and username are unique ignoring case. A user starts as 'invited'
  // (created by an admin, no password yet), becomes 'active' when they accept
  // the invitation, and can be 'disabled' by an admin.
  await conn.run(`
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
    )`);

  // Single-use invite and password-reset links. Only a hash of the token is kept.
  await conn.run(`
    CREATE TABLE IF NOT EXISTS user_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('invite', 'reset')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_user_tokens_user ON user_tokens(user_id, type)');

  // Login sessions. The id is a hash of the cookie value.
  await conn.run(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');

  // One rating per person per recipe; the displayed rating is the average.
  await conn.run(`
    CREATE TABLE IF NOT EXISTS ratings (
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 5),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (recipe_id, user_id)
    )`);

  // Cumulative notes/comments: anyone can add, each person manages their own.
  await conn.run(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      body TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_comments_recipe ON comments(recipe_id, created_at)');

  // Who owns each recipe and who logged each cook. NULL = pre-accounts data,
  // which is adopted by the first admin and until then editable by admins only.
  await addColumn(conn, 'recipes', 'owner_id INTEGER REFERENCES users(id)');
  await addColumn(conn, 'cook_log', 'user_id INTEGER REFERENCES users(id)');
};

// Optional free-text tips, shown below the directions on the recipe card.
const v2 = async (conn) => {
  await addColumn(conn, 'recipes', 'tips TEXT');
};

// Each person's recipe box: recipes they explicitly added. Recipes they added
// themselves are always in their box, so they have no row here.
const v3 = async (conn) => {
  await conn.run(`
    CREATE TABLE IF NOT EXISTS recipe_box (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, recipe_id)
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_recipe_box_recipe ON recipe_box(recipe_id)');
};

// Recipe box is now fully user-controlled: every box entry is an explicit row, so
// owners can remove their own recipes from their box too. Existing owners get a
// row for each of their recipes, so their box looks the same as before.
// Favorites: one row per person per recipe.
const v4 = async (conn) => {
  await conn.run(`
    INSERT OR IGNORE INTO recipe_box (user_id, recipe_id)
    SELECT owner_id, id FROM recipes WHERE owner_id IS NOT NULL`);
  await conn.run(`
    CREATE TABLE IF NOT EXISTS recipe_favorites (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, recipe_id)
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_recipe_favorites_recipe ON recipe_favorites(recipe_id)');
};

// One cook entry per person, per recipe, per day, enforced by the database so two
// taps from different tabs or devices can't both get in.
//
// "Cooked by" is no longer typed. A new entry belongs to the account that logged
// it and has an empty cooked_by. Older entries may carry a typed name:
//   1. A typed name that is just the logger's own username (any capitalization)
//      becomes an ordinary account entry.
//   2. A typed name for someone else (e.g. "Grandma", logged by alice) is kept
//      exactly as it was. Those entries are not limited to one per day, so two
//      different people cooking on the same day are never merged.
//   3. Entries from before accounts (no user) are left alone.
// Any same-day duplicates among account entries are folded into the earliest
// one, keeping every note, before the index is built.
const v5 = async (conn) => {
  await conn.run(`
    UPDATE cook_log SET cooked_by = NULL
    WHERE user_id IS NOT NULL AND cooked_by IS NOT NULL
      AND lower(trim(cooked_by)) = lower((SELECT username FROM users WHERE users.id = cook_log.user_id))`);

  const ownEntries = 'user_id IS NOT NULL AND cooked_by IS NULL';
  const groups = await conn.all(`
    SELECT recipe_id, user_id, cooked_on, MIN(id) AS keep_id
    FROM cook_log WHERE ${ownEntries}
    GROUP BY recipe_id, user_id, cooked_on HAVING COUNT(*) > 1`);
  for (const g of groups) {
    const rows = await conn.all(
      `SELECT id, review FROM cook_log WHERE recipe_id = ? AND user_id = ? AND cooked_on = ? AND ${ownEntries} ORDER BY id`,
      [g.recipe_id, g.user_id, g.cooked_on]
    );
    const notes = rows.map((r) => (r.review || '').trim()).filter(Boolean);
    await conn.run('UPDATE cook_log SET review = ? WHERE id = ?', [notes.length ? notes.join('\n\n') : null, g.keep_id]);
    await conn.run(
      `DELETE FROM cook_log WHERE recipe_id = ? AND user_id = ? AND cooked_on = ? AND ${ownEntries} AND id != ?`,
      [g.recipe_id, g.user_id, g.cooked_on, g.keep_id]
    );
  }
  await conn.run(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cook_log_one_per_day
    ON cook_log(recipe_id, user_id, cooked_on) WHERE ${ownEntries}`);
};

// "We've made this": a person's mark that they have cooked a recipe at some
// point, with no date. It counts as cooked for the Cooked filter, without
// putting a made-up date in anyone's cooking journal.
const v6 = async (conn) => {
  await conn.run(`
    CREATE TABLE IF NOT EXISTS recipe_made_before (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, recipe_id)
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_recipe_made_before_recipe ON recipe_made_before(recipe_id)');
};

// Each person's private shopping list and running menu.
//  - A shopping item is just a line of text, so quantities can be changed by
//    hand. It remembers which recipe it came from (and that recipe's title, so
//    the item still has its heading if the recipe is later deleted).
//  - The menu is the set of recipes a person plans to cook.
const v7 = async (conn) => {
  await conn.run(`
    CREATE TABLE IF NOT EXISTS shopping_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      checked INTEGER NOT NULL DEFAULT 0,
      recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
      recipe_title TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_shopping_items_user ON shopping_items(user_id)');
  await conn.run(`
    CREATE TABLE IF NOT EXISTS menu_recipes (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, recipe_id)
    )`);
};

// v8: named menus ("Thanksgiving"), alongside each person's running menu.
// Private to the owner unless they share it with the family.
const v8 = async (conn) => {
  await conn.run(`
    CREATE TABLE IF NOT EXISTS menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      shared INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
  await conn.run('CREATE INDEX IF NOT EXISTS idx_menus_user ON menus(user_id)');
  await conn.run(`
    CREATE TABLE IF NOT EXISTS menu_entries (
      menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (menu_id, recipe_id)
    )`);
};

// v9: profiles. A display name shown in place of the username where people see
// each other (null = use the username), and per-person preferences as JSON
// (such as which UI they last chose).
const v9 = async (conn) => {
  await addColumn(conn, 'users', 'display_name TEXT');
  await addColumn(conn, 'users', 'prefs TEXT');
};

// v10: Family Style. A recipe can be marked as a family recipe, which puts it in
// its owner's recipe box in the Family Style view. The writer picks how its index
// card looks, and can attach a scan or photo of the original handwritten card.
const v10 = async (conn) => {
  await addColumn(conn, 'recipes', 'is_family INTEGER NOT NULL DEFAULT 0');
  await addColumn(conn, 'recipes', 'card_style TEXT');
  await addColumn(conn, 'recipes', 'card_scan_path TEXT');
  await conn.run('CREATE INDEX IF NOT EXISTS idx_recipes_family_owner ON recipes(is_family, owner_id)');
};

const MIGRATIONS = [
  { version: 1, up: v1 }, { version: 2, up: v2 }, { version: 3, up: v3 }, { version: 4, up: v4 }, { version: 5, up: v5 },
  { version: 6, up: v6 },
  { version: 7, up: v7 },
  { version: 8, up: v8 },
  { version: 9, up: v9 },
  { version: 10, up: v10 },
];

module.exports = { MIGRATIONS };
