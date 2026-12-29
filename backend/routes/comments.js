const express = require('express');
const { HttpError, asyncHandler } = require('../errors');
const { isAdmin } = require('../permissions');
const { MAX_COMMENT_LENGTH } = require('../recipe-service');

// Notes are cumulative: anyone can add one, nobody overwrites anyone else's.
// You can edit your own; you can delete your own, and admins can delete any.
function createCommentsRouter({ db }) {
  const router = express.Router();

  const commentView = (row, user) => ({
    id: row.id,
    recipe_id: row.recipe_id,
    user_id: row.user_id,
    username: row.username,
    name: row.display_name || row.username,
    body: row.body,
    created_at: row.created_at,
    updated_at: row.updated_at,
    edited: row.updated_at !== row.created_at,
    can_edit: row.user_id === user.id,
    can_delete: row.user_id === user.id || isAdmin(user),
  });

  const COMMENT_SELECT = 'SELECT c.*, u.username, u.display_name FROM comments c JOIN users u ON u.id = c.user_id';

  function commentText(body) {
    const text = typeof body === 'string' ? body.trim() : '';
    if (!text) throw new HttpError(400, 'Write something first');
    if (text.length > MAX_COMMENT_LENGTH) throw new HttpError(400, `Comments must be ${MAX_COMMENT_LENGTH.toLocaleString('en-US')} characters or fewer`);
    return text;
  }

  async function requireRecipe(id) {
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    return recipe;
  }

  router.get('/recipes/:id/comments', asyncHandler(async (req, res) => {
    const recipe = await requireRecipe(req.params.id);
    const rows = await db.all(`${COMMENT_SELECT} WHERE c.recipe_id = ? ORDER BY c.created_at, c.id`, [recipe.id]);
    res.json(rows.map((row) => commentView(row, req.user)));
  }));

  router.post('/recipes/:id/comments', asyncHandler(async (req, res) => {
    const text = commentText(req.body?.body);
    const recipe = await requireRecipe(req.params.id);
    const result = await db.run('INSERT INTO comments (recipe_id, user_id, body) VALUES (?, ?, ?)', [recipe.id, req.user.id, text]);
    const row = await db.get(`${COMMENT_SELECT} WHERE c.id = ?`, [result.lastID]);
    res.status(201).json(commentView(row, req.user));
  }));

  router.put('/comments/:id', asyncHandler(async (req, res) => {
    const existing = await db.get('SELECT * FROM comments WHERE id = ?', [req.params.id]);
    if (!existing) throw new HttpError(404, 'Comment not found');
    // Even admins can't reword what someone else wrote; they can only remove it.
    if (existing.user_id !== req.user.id) throw new HttpError(403, 'You can only edit your own comments');
    const text = commentText(req.body?.body);
    // Millisecond precision (created_at is whole seconds) so any edit, even
    // seconds after posting, is flagged as edited.
    await db.run("UPDATE comments SET body = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?", [text, existing.id]);
    const row = await db.get(`${COMMENT_SELECT} WHERE c.id = ?`, [existing.id]);
    res.json(commentView(row, req.user));
  }));

  router.delete('/comments/:id', asyncHandler(async (req, res) => {
    const existing = await db.get('SELECT * FROM comments WHERE id = ?', [req.params.id]);
    if (!existing) throw new HttpError(404, 'Comment not found');
    if (existing.user_id !== req.user.id && !isAdmin(req.user)) throw new HttpError(403, 'You can only delete your own comments');
    await db.run('DELETE FROM comments WHERE id = ?', [existing.id]);
    res.json({ message: 'Comment deleted' });
  }));

  return router;
}

module.exports = { createCommentsRouter };
