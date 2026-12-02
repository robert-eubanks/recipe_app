const express = require('express');
const { HttpError, asyncHandler } = require('../errors');
const { requireAdmin } = require('../auth/middleware');

function createCategoriesRouter({ db }) {
  const router = express.Router();

  router.get('/categories', asyncHandler(async (req, res) => {
    res.json(await db.all('SELECT * FROM categories ORDER BY name'));
  }));

  router.post('/categories', requireAdmin, asyncHandler(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    if (!name) throw new HttpError(400, 'Category name is required');
    if (name.length > 50) throw new HttpError(400, 'Category name must be 50 characters or fewer');
    const existing = await db.get('SELECT name FROM categories WHERE LOWER(name) = LOWER(?)', [name]);
    if (existing) throw new HttpError(409, `A category named "${existing.name}" already exists`);
    const result = await db.run('INSERT INTO categories (name) VALUES (?)', [name]);
    res.status(201).json({ id: result.lastID, name });
  }));

  return router;
}

module.exports = { createCategoriesRouter };
