const express = require('express');
const { HttpError, asyncHandler } = require('../errors');
const { isAdmin } = require('../permissions');
const { activityFilter, HIDDEN_NAME } = require('../visibility');

// You can change or delete your own cook-log entries; admins can change or delete
// any. Entries from before accounts have no owner, so only admins can touch those.
const canChangeCook = (user, entry) => isAdmin(user) || (entry.user_id != null && entry.user_id === user.id);

const MAX_REVIEW_LENGTH = 5000;
const MAX_BULK_MADE = 500; // recipes per bulk "We've made this"
const UNKNOWN_COOK = 'Unknown cook'; // an old entry with no account and no name

// Who cooked an entry. New entries belong to the account that logged them
// (cooked_by is empty). Older entries may carry a typed name, for example a
// family member without an account, and that name is what is shown.
const COOK_COLUMNS = `cl.id, cl.recipe_id, cl.cooked_on, cl.review, cl.user_id, cl.created_at,
  COALESCE(cl.cooked_by, u.display_name, u.username, '${UNKNOWN_COOK}') AS cooked_by,
  (cl.cooked_by IS NULL AND cl.user_id IS NOT NULL) AS by_logger`;

// A real calendar day as YYYY-MM-DD, not in the future. Date.parse alone would
// accept impossible days such as 2026-02-30, so the parts must survive a round
// trip unchanged. "Today" is the cook's local day, which can be up to a day
// ahead of the server's UTC date, so one day of leeway is allowed.
function cleanDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === 'string' ? value : '');
  const day = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (!day || day.getUTCFullYear() !== Number(m[1]) || day.getUTCMonth() !== Number(m[2]) - 1 || day.getUTCDate() !== Number(m[3])) {
    throw new HttpError(400, 'cooked_on must be a real date in YYYY-MM-DD format');
  }
  const latestAllowed = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (value > latestAllowed) throw new HttpError(400, "A cook can't be logged for a future date");
  return value;
}

// The database allows one entry per person, per recipe, per day (migration v5).
const isSameDayClash = (err) => err && err.code === 'SQLITE_CONSTRAINT' && /cook_log/.test(err.message);

function cleanReview(value) {
  if (value === undefined) return undefined;
  if (value !== null && typeof value !== 'string') throw new HttpError(400, 'The note must be text');
  const text = (value || '').trim();
  if (text.length > MAX_REVIEW_LENGTH) throw new HttpError(400, 'Notes must be 5,000 characters or fewer');
  return text || null;
}

// Who has cooked a recipe and how often, plus the viewer's own count, the last
// day they cooked it, and their latest entry (the one the Cooked today button
// works with). A typed name that matches an account counts as that person, so
// someone never appears twice. Names the viewer may not see are hidden (see
// visibility.js) but still counted.
async function cookSummary(db, recipeId, viewer) {
  const rows = await db.all(
    `SELECT cl.user_id, cl.cooked_by, COALESCE(u.display_name, u.username) AS username, COUNT(*) AS count, MAX(cl.cooked_on) AS last_cooked_on
     FROM cook_log cl LEFT JOIN users u ON u.id = cl.user_id
     WHERE cl.recipe_id = ?
     GROUP BY cl.user_id, cl.cooked_by`,
    [recipeId]
  );
  // Typed names are matched to accounts by username; the account's display name is shown.
  const accounts = await db.all('SELECT id, username, COALESCE(display_name, username) AS shown FROM users WHERE username IS NOT NULL');
  const accountByName = new Map(accounts.map((a) => [a.username.toLowerCase(), a]));

  const people = new Map();
  for (const row of rows) {
    let key; let name; let userId;
    if (row.cooked_by == null && row.user_id != null) {
      [key, name, userId] = [`u${row.user_id}`, row.username || UNKNOWN_COOK, row.user_id];
    } else if (row.cooked_by != null && accountByName.has(row.cooked_by.toLowerCase())) {
      const account = accountByName.get(row.cooked_by.toLowerCase());
      [key, name, userId] = [`u${account.id}`, account.shown, account.id];
    } else if (row.cooked_by != null) {
      [key, name, userId] = [`n${row.cooked_by.toLowerCase()}`, row.cooked_by, null];
    } else {
      [key, name, userId] = ['unknown', UNKNOWN_COOK, null];
    }
    // A typed name is visible if the person who logged it is visible.
    const visibilityId = userId ?? row.user_id;
    const person = people.get(key) || { name, userId, visibilityId, count: 0, last_cooked_on: null };
    person.count += row.count;
    if (!person.last_cooked_on || row.last_cooked_on > person.last_cooked_on) person.last_cooked_on = row.last_cooked_on;
    people.set(key, person);
  }

  const canSee = await activityFilter(db, viewer);
  const madeBefore = await madeBeforeBy(db, recipeId, viewer, canSee);
  const list = [...people.values()].sort((a, b) =>
    b.count - a.count || (b.last_cooked_on || '').localeCompare(a.last_cooked_on || '') || a.name.localeCompare(b.name));
  const me = people.get(`u${viewer.id}`);
  const mine = await db.get(
    `SELECT id, cooked_on, review FROM cook_log WHERE recipe_id = ? AND user_id = ? AND cooked_by IS NULL
     ORDER BY cooked_on DESC, id DESC LIMIT 1`,
    [recipeId, viewer.id]
  );
  return {
    total: list.reduce((sum, p) => sum + p.count, 0),
    last_cooked_on: list.reduce((latest, p) => (p.last_cooked_on > (latest || '') ? p.last_cooked_on : latest), null),
    my_count: me ? me.count : 0,
    my_last_cooked_on: me ? me.last_cooked_on : null,
    my_latest: mine || null,
    cooked_by: list.map((p) => ({
      name: canSee(p.visibilityId) ? p.name : HIDDEN_NAME,
      count: p.count,
      last_cooked_on: p.last_cooked_on,
      is_me: p.userId === viewer.id,
    })),
    made_before: madeBefore,
    i_made_before: madeBefore.some((p) => p.is_me),
  };
}

// Who has marked a recipe "We've made this" (no date), oldest mark first.
async function madeBeforeBy(db, recipeId, viewer, canSee) {
  const rows = await db.all(
    `SELECT m.user_id, COALESCE(u.display_name, u.username) AS username FROM recipe_made_before m JOIN users u ON u.id = m.user_id
     WHERE m.recipe_id = ? AND u.username IS NOT NULL ORDER BY m.created_at, u.username`,
    [recipeId]
  );
  return rows.map((r) => ({ name: canSee(r.user_id) ? r.username : HIDDEN_NAME, is_me: r.user_id === viewer.id }));
}

function createCooksRouter({ db }) {
  const router = express.Router();

  const findRecipe = async (id) => {
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    return recipe;
  };

  const findEntry = async (id, user) => {
    const entry = await db.get('SELECT id, recipe_id, user_id FROM cook_log WHERE id = ?', [id]);
    if (!entry) throw new HttpError(404, 'Entry not found');
    if (!canChangeCook(user, entry)) throw new HttpError(403, 'You can only change your own entries');
    return entry;
  };

  // Adds what the viewer may do with each entry. For people the viewer may not
  // see, both the name and the account id are hidden.
  const shapeEntries = async (entries, user) => {
    const canSee = await activityFilter(db, user);
    for (const entry of entries) {
      entry.can_delete = canChangeCook(user, entry);
      entry.by_logger = Boolean(entry.by_logger);
      if (!canSee(entry.user_id)) {
        entry.cooked_by = HIDDEN_NAME;
        entry.user_id = null;
      }
    }
    return entries;
  };

  const readEntry = async (id, user) => {
    const entry = await db.get(`SELECT ${COOK_COLUMNS} FROM cook_log cl LEFT JOIN users u ON u.id = cl.user_id WHERE cl.id = ?`, [id]);
    if (!entry) throw new HttpError(404, 'Entry not found');
    const [shaped] = await shapeEntries([entry], user);
    return shaped;
  };

  // Paginated cook history for a recipe, newest first
  router.get('/recipes/:id/cooks', asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 5, 1), 50);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const { total } = await db.get('SELECT COUNT(*) AS total FROM cook_log WHERE recipe_id = ?', [req.params.id]);
    const entries = await db.all(
      `SELECT ${COOK_COLUMNS} FROM cook_log cl LEFT JOIN users u ON u.id = cl.user_id
       WHERE cl.recipe_id = ? ORDER BY cl.cooked_on DESC, cl.id DESC LIMIT ? OFFSET ?`,
      [req.params.id, limit, (page - 1) * limit]
    );
    await shapeEntries(entries, req.user);
    res.json({ entries, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1) });
  }));

  router.get('/recipes/:id/cooks/summary', asyncHandler(async (req, res) => {
    const recipe = await findRecipe(req.params.id);
    res.json(await cookSummary(db, recipe.id, req.user));
  }));

  // Records that you cooked a recipe, with an optional note. The date comes from
  // the browser, so "today" is the cook's own local day. Logging the same recipe
  // again on a day you already logged returns that entry instead of a duplicate,
  // and a note sent with it is added to the entry rather than dropped.
  // Marks or unmarks "We've made this" for the signed-in person only. Anyone may
  // mark any recipe; nobody can remove someone else's mark. Answers with the
  // new count, so lists can update without reloading.
  router.put('/recipes/:id/made-before', asyncHandler(async (req, res) => {
    const made = req.body?.made;
    if (typeof made !== 'boolean') throw new HttpError(400, 'made must be true or false');
    const recipe = await findRecipe(req.params.id);
    if (made) {
      await db.run('INSERT OR IGNORE INTO recipe_made_before (user_id, recipe_id) VALUES (?, ?)', [req.user.id, recipe.id]);
    } else {
      await db.run('DELETE FROM recipe_made_before WHERE user_id = ? AND recipe_id = ?', [req.user.id, recipe.id]);
    }
    const canSee = await activityFilter(db, req.user);
    const madeBefore = await madeBeforeBy(db, recipe.id, req.user, canSee);
    res.json({ made_before_count: madeBefore.length, i_made_before: made, made_before: madeBefore });
  }));

  // Marks (or unmarks) many recipes "We've made this" at once, for the signed-in
  // person only. All or nothing: an unknown recipe id changes none of them.
  // Answers with each recipe's new count so lists can update without reloading.
  router.put('/made-before', asyncHandler(async (req, res) => {
    const { recipe_ids: ids, made } = req.body || {};
    if (typeof made !== 'boolean') throw new HttpError(400, 'made must be true or false');
    if (!Array.isArray(ids) || ids.length === 0) throw new HttpError(400, 'recipe_ids must be a non-empty list');
    if (ids.length > MAX_BULK_MADE) throw new HttpError(400, `At most ${MAX_BULK_MADE} recipes can be marked at once`);
    if (!ids.every((id) => Number.isInteger(id) && id > 0)) throw new HttpError(400, 'recipe_ids must be recipe ids');
    const unique = [...new Set(ids)];

    const marks = unique.map(() => '?').join(', ');
    const found = await db.all(`SELECT id FROM recipes WHERE id IN (${marks})`, unique);
    if (found.length !== unique.length) throw new HttpError(404, 'Recipe not found');

    await db.transaction(async (tx) => {
      for (const id of unique) {
        if (made) await tx.run('INSERT OR IGNORE INTO recipe_made_before (user_id, recipe_id) VALUES (?, ?)', [req.user.id, id]);
        else await tx.run('DELETE FROM recipe_made_before WHERE user_id = ? AND recipe_id = ?', [req.user.id, id]);
      }
    });

    const counts = await db.all(
      `SELECT r.id, (SELECT COUNT(*) FROM recipe_made_before m WHERE m.recipe_id = r.id) AS made_before_count
       FROM recipes r WHERE r.id IN (${marks})`,
      unique
    );
    res.json({ recipes: counts.map((r) => ({ id: r.id, made_before_count: r.made_before_count, i_made_before: made })) });
  }));

  router.post('/recipes/:id/cooks', asyncHandler(async (req, res) => {
    const body = req.body || {};
    const cookedOn = cleanDate(body.cooked_on);
    // Older clients sometimes sent a non-text review; it was ignored then, so it still is.
    const review = typeof body.review === 'string' ? cleanReview(body.review) : null;
    const recipe = await findRecipe(req.params.id);

    // The unique index decides, so two taps at once still make one entry.
    const result = await db.run(
      `INSERT INTO cook_log (recipe_id, cooked_on, review, user_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (recipe_id, user_id, cooked_on) WHERE user_id IS NOT NULL AND cooked_by IS NULL DO NOTHING`,
      [recipe.id, cookedOn, review, req.user.id]
    );
    if (result.changes > 0) {
      return res.status(201).json({ ...(await readEntry(result.lastID, req.user)), already_logged: false });
    }

    const existing = await db.get(
      'SELECT id FROM cook_log WHERE recipe_id = ? AND user_id = ? AND cooked_on = ? AND cooked_by IS NULL',
      [recipe.id, req.user.id, cookedOn]
    );
    // It was removed between the insert and this read (another device undid it).
    if (!existing) throw new HttpError(409, 'That entry just changed. Please try again.');
    if (review) {
      await db.run(
        `UPDATE cook_log SET review = CASE WHEN review IS NULL OR review = '' THEN ? ELSE review || char(10) || char(10) || ? END
         WHERE id = ?`,
        [review, review, existing.id]
      );
    }
    res.status(200).json({ ...(await readEntry(existing.id, req.user)), already_logged: true });
  }));

  // Changes the date and/or note of an entry.
  router.patch('/cooks/:id', asyncHandler(async (req, res) => {
    const body = req.body || {};
    const entry = await findEntry(req.params.id, req.user);
    const changes = {};
    if (body.cooked_on !== undefined) changes.cooked_on = cleanDate(body.cooked_on);
    const review = cleanReview(body.review);
    if (review !== undefined) changes.review = review;
    if (Object.keys(changes).length === 0) throw new HttpError(400, 'Nothing to change');

    const columns = Object.keys(changes);
    try {
      await db.run(
        `UPDATE cook_log SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
        [...Object.values(changes), entry.id]
      );
    } catch (err) {
      if (isSameDayClash(err)) throw new HttpError(409, 'This recipe is already logged on that day');
      throw err;
    }
    res.json(await readEntry(entry.id, req.user));
  }));

  // ---- Your own cooking ----
  // Only entries you logged for yourself count here; ones you logged for someone
  // else (an older typed name like "Grandma") are that person's cooks.
  const OWN = 'cl.user_id = ? AND cl.cooked_by IS NULL';
  const daysAgoUtc = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const NOT_LATELY_DAYS = 90;

  // Your cooking journal, newest first, with the recipe each entry is for.
  router.get('/me/cooks', asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const { total } = await db.get(`SELECT COUNT(*) AS total FROM cook_log cl WHERE ${OWN}`, [req.user.id]);
    const entries = await db.all(
      `SELECT cl.id, cl.recipe_id, cl.cooked_on, cl.review, r.title, r.image_path
       FROM cook_log cl JOIN recipes r ON r.id = cl.recipe_id
       WHERE ${OWN} ORDER BY cl.cooked_on DESC, cl.id DESC LIMIT ? OFFSET ?`,
      [req.user.id, limit, (page - 1) * limit]
    );
    res.json({ entries, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1) });
  }));

  // Totals, your most-cooked recipes, and favorites you haven't made in a while.
  router.get('/me/cooking', asyncHandler(async (req, res) => {
    const uid = req.user.id;
    const totals = await db.get(
      `SELECT COUNT(*) AS total_cooks, COUNT(DISTINCT cl.recipe_id) AS recipes_cooked,
              SUM(CASE WHEN cl.cooked_on >= ? THEN 1 ELSE 0 END) AS last_30_days
       FROM cook_log cl WHERE ${OWN}`,
      [daysAgoUtc(30), uid]
    );
    const mostCooked = await db.all(
      `SELECT r.id, r.title, r.image_path, COUNT(*) AS count, MAX(cl.cooked_on) AS last_cooked_on
       FROM cook_log cl JOIN recipes r ON r.id = cl.recipe_id
       WHERE ${OWN} GROUP BY r.id ORDER BY count DESC, last_cooked_on DESC, r.title LIMIT 5`,
      [uid]
    );
    const favoritesNotLately = await db.all(
      `SELECT r.id, r.title, r.image_path,
              (SELECT MAX(cl.cooked_on) FROM cook_log cl WHERE cl.recipe_id = r.id AND ${OWN}) AS last_cooked_on
       FROM recipe_favorites f JOIN recipes r ON r.id = f.recipe_id
       WHERE f.user_id = ?
         AND COALESCE((SELECT MAX(cl.cooked_on) FROM cook_log cl WHERE cl.recipe_id = r.id AND ${OWN}), '') < ?
       ORDER BY last_cooked_on IS NOT NULL, last_cooked_on, r.title LIMIT 10`,
      [uid, uid, uid, daysAgoUtc(NOT_LATELY_DAYS)]
    );
    res.json({
      total_cooks: totals.total_cooks,
      recipes_cooked: totals.recipes_cooked,
      last_30_days: totals.last_30_days || 0,
      most_cooked: mostCooked,
      favorites_not_lately: favoritesNotLately,
      not_lately_days: NOT_LATELY_DAYS,
    });
  }));

  router.delete('/cooks/:id', asyncHandler(async (req, res) => {
    const entry = await db.get('SELECT id, user_id FROM cook_log WHERE id = ?', [req.params.id]);
    if (!entry) throw new HttpError(404, 'Entry not found');
    if (!canChangeCook(req.user, entry)) throw new HttpError(403, 'You can only delete your own entries');
    await db.run('DELETE FROM cook_log WHERE id = ?', [entry.id]);
    res.json({ message: 'Entry deleted' });
  }));

  return router;
}

module.exports = { createCooksRouter, cookSummary };
