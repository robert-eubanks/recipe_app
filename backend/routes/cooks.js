const express = require('express');
const { HttpError, asyncHandler } = require('../errors');
const { isAdmin } = require('../permissions');

// You can delete your own cook-log entries; admins can delete any. Entries from
// before accounts have no owner, so only admins can remove those.
const canDeleteCook = (user, entry) => isAdmin(user) || (entry.user_id != null && entry.user_id === user.id);

function createCooksRouter({ db }) {
  const router = express.Router();

  // Paginated cook history for a recipe, newest first
  router.get('/recipes/:id/cooks', asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 5, 1), 50);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const { total } = await db.get('SELECT COUNT(*) AS total FROM cook_log WHERE recipe_id = ?', [req.params.id]);
    const entries = await db.all(
      `SELECT id, recipe_id, cooked_on, review, cooked_by, user_id, created_at FROM cook_log
       WHERE recipe_id = ? ORDER BY cooked_on DESC, id DESC LIMIT ? OFFSET ?`,
      [req.params.id, limit, (page - 1) * limit]
    );
    for (const entry of entries) entry.can_delete = canDeleteCook(req.user, entry);
    res.json({ entries, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1) });
  }));

  // Record that a recipe was cooked, with an optional review. "Cooked by" can be
  // typed (someone without an account may have cooked it), and defaults to you.
  router.post('/recipes/:id/cooks', asyncHandler(async (req, res) => {
    const { cooked_on, review, cooked_by } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cooked_on || '') || Number.isNaN(Date.parse(cooked_on))) {
      throw new HttpError(400, 'cooked_on must be a date in YYYY-MM-DD format');
    }
    const reviewText = typeof review === 'string' ? review.trim() : '';
    const byText = typeof cooked_by === 'string' ? cooked_by.trim() : '';
    if (reviewText.length > 5000) throw new HttpError(400, 'Reviews must be 5,000 characters or fewer');
    if (byText.length > 100) throw new HttpError(400, 'The name must be 100 characters or fewer');
    const existing = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!existing) throw new HttpError(404, 'Recipe not found');
    const result = await db.run(
      'INSERT INTO cook_log (recipe_id, cooked_on, review, cooked_by, user_id) VALUES (?, ?, ?, ?, ?)',
      [req.params.id, cooked_on, reviewText || null, byText || req.user.username, req.user.id]
    );
    res.status(201).json({ id: result.lastID });
  }));

  router.delete('/cooks/:id', asyncHandler(async (req, res) => {
    const entry = await db.get('SELECT id, user_id FROM cook_log WHERE id = ?', [req.params.id]);
    if (!entry) throw new HttpError(404, 'Entry not found');
    if (!canDeleteCook(req.user, entry)) throw new HttpError(403, 'You can only delete your own entries');
    await db.run('DELETE FROM cook_log WHERE id = ?', [entry.id]);
    res.json({ message: 'Entry deleted' });
  }));

  return router;
}

module.exports = { createCooksRouter };
