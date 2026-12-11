const express = require('express');
const { HttpError, asyncHandler } = require('../errors');
const { isAdmin } = require('../permissions');

// You can change or delete your own cook-log entries; admins can change or delete
// any. Entries from before accounts have no owner, so only admins can touch those.
const canChangeCook = (user, entry) => isAdmin(user) || (entry.user_id != null && entry.user_id === user.id);

const MAX_REVIEW_LENGTH = 5000;

// Every cook is tied to the account that logged it, so the name shown is that
// person's current username. Entries from before accounts keep their typed name.
const COOK_COLUMNS = `cl.id, cl.recipe_id, cl.cooked_on, cl.review, cl.user_id, cl.created_at,
  COALESCE(u.username, cl.cooked_by) AS cooked_by`;

function cleanDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || Number.isNaN(Date.parse(value))) {
    throw new HttpError(400, 'cooked_on must be a date in YYYY-MM-DD format');
  }
  return value;
}

function cleanReview(value) {
  if (value === undefined) return undefined;
  if (value !== null && typeof value !== 'string') throw new HttpError(400, 'The note must be text');
  const text = (value || '').trim();
  if (text.length > MAX_REVIEW_LENGTH) throw new HttpError(400, 'Notes must be 5,000 characters or fewer');
  return text || null;
}

// Who has cooked a recipe and how often, plus the viewer's own count and latest
// entry. Visible to everyone for now; when groups exist, the rule for whose cooks
// a viewer may see belongs here, in one place.
async function cookSummary(db, recipeId, viewer) {
  const people = await db.all(
    `SELECT cl.user_id, COALESCE(u.username, cl.cooked_by, 'Someone') AS name,
            COUNT(*) AS count, MAX(cl.cooked_on) AS last_cooked_on
     FROM cook_log cl LEFT JOIN users u ON u.id = cl.user_id
     WHERE cl.recipe_id = ?
     GROUP BY COALESCE(cl.user_id, -1), name
     ORDER BY count DESC, last_cooked_on DESC, name`,
    [recipeId]
  );
  const mine = await db.get(
    `SELECT id, cooked_on, review FROM cook_log WHERE recipe_id = ? AND user_id = ?
     ORDER BY cooked_on DESC, id DESC LIMIT 1`,
    [recipeId, viewer.id]
  );
  const total = people.reduce((sum, p) => sum + p.count, 0);
  return {
    total,
    my_count: people.find((p) => p.user_id === viewer.id)?.count || 0,
    my_latest: mine || null,
    cooked_by: people.map((p) => ({ name: p.name, count: p.count, last_cooked_on: p.last_cooked_on, is_me: p.user_id === viewer.id })),
  };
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

  const readEntry = async (id, user) => {
    const entry = await db.get(`SELECT ${COOK_COLUMNS} FROM cook_log cl LEFT JOIN users u ON u.id = cl.user_id WHERE cl.id = ?`, [id]);
    entry.can_delete = canChangeCook(user, entry);
    return entry;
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
    for (const entry of entries) entry.can_delete = canChangeCook(req.user, entry);
    res.json({ entries, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1) });
  }));

  router.get('/recipes/:id/cooks/summary', asyncHandler(async (req, res) => {
    const recipe = await findRecipe(req.params.id);
    res.json(await cookSummary(db, recipe.id, req.user));
  }));

  // Records that you cooked a recipe, with an optional note. The date comes from
  // the browser, so "today" is the cook's own local day. Logging the same recipe
  // twice on the same day returns the existing entry instead of a duplicate.
  router.post('/recipes/:id/cooks', asyncHandler(async (req, res) => {
    const body = req.body || {};
    const cookedOn = cleanDate(body.cooked_on);
    const review = cleanReview(body.review) ?? null;
    const recipe = await findRecipe(req.params.id);

    const existing = await db.get(
      'SELECT id FROM cook_log WHERE recipe_id = ? AND user_id = ? AND cooked_on = ?',
      [recipe.id, req.user.id, cookedOn]
    );
    if (existing) {
      return res.status(200).json({ ...(await readEntry(existing.id, req.user)), already_logged: true });
    }
    const result = await db.run(
      'INSERT INTO cook_log (recipe_id, cooked_on, review, user_id) VALUES (?, ?, ?, ?)',
      [recipe.id, cookedOn, review, req.user.id]
    );
    res.status(201).json({ ...(await readEntry(result.lastID, req.user)), already_logged: false });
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

    if (changes.cooked_on && entry.user_id != null) {
      const clash = await db.get(
        'SELECT id FROM cook_log WHERE recipe_id = ? AND user_id = ? AND cooked_on = ? AND id != ?',
        [entry.recipe_id, entry.user_id, changes.cooked_on, entry.id]
      );
      if (clash) throw new HttpError(409, 'This recipe is already logged on that day');
    }
    const columns = Object.keys(changes);
    await db.run(
      `UPDATE cook_log SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      [...Object.values(changes), entry.id]
    );
    res.json(await readEntry(entry.id, req.user));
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
