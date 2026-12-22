const express = require('express');
const { HttpError, asyncHandler } = require('../errors');

// Each person's shopping list and running menu. Both are private: every query
// here is limited to the signed-in person's own rows.

const MAX_ITEM_LENGTH = 500;
const MAX_ITEMS_PER_ADD = 500; // a big menu's worth of ingredients
const MAX_LIST_SIZE = 2000;

function cleanText(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'Each item needs some text');
  const text = value.trim();
  if (!text) throw new HttpError(400, 'Each item needs some text');
  if (text.length > MAX_ITEM_LENGTH) throw new HttpError(400, `An item can be at most ${MAX_ITEM_LENGTH} characters`);
  return text;
}

const ITEM_COLUMNS = 'id, text, checked, recipe_id, recipe_title, created_at';
const shapeItem = (row) => ({ ...row, checked: row.checked === 1 });

function createShoppingRouter({ db }) {
  const router = express.Router();

  const listItems = async (userId) =>
    (await db.all(`SELECT ${ITEM_COLUMNS} FROM shopping_items WHERE user_id = ? ORDER BY id`, [userId])).map(shapeItem);

  const findOwnItem = async (id, userId) => {
    const item = await db.get(`SELECT ${ITEM_COLUMNS} FROM shopping_items WHERE id = ? AND user_id = ?`, [id, userId]);
    if (!item) throw new HttpError(404, 'Item not found'); // someone else's item is "not found" too
    return item;
  };

  // ---- shopping list ----

  router.get('/shopping', asyncHandler(async (req, res) => {
    res.json({ items: await listItems(req.user.id) });
  }));

  // Adds one or many lines: { items: [{ text, recipe_id?, checked? }] }. Lines
  // from a recipe carry its title (looked up here, not trusted from the
  // browser). `checked` lets Undo put a ticked-off line back as it was.
  router.post('/shopping/items', asyncHandler(async (req, res) => {
    const input = req.body?.items;
    if (!Array.isArray(input) || input.length === 0) throw new HttpError(400, 'Send at least one item');
    if (input.length > MAX_ITEMS_PER_ADD) throw new HttpError(400, `At most ${MAX_ITEMS_PER_ADD} items at a time`);

    const titles = new Map();
    const rows = [];
    for (const item of input) {
      const text = cleanText(item?.text);
      const checked = item.checked ?? false;
      if (typeof checked !== 'boolean') throw new HttpError(400, 'checked must be true or false');
      let recipeId = item?.recipe_id ?? null;
      if (recipeId !== null) {
        recipeId = Number(recipeId);
        if (!titles.has(recipeId)) {
          const recipe = Number.isInteger(recipeId) ? await db.get('SELECT title FROM recipes WHERE id = ?', [recipeId]) : null;
          if (!recipe) throw new HttpError(404, 'Recipe not found');
          titles.set(recipeId, recipe.title);
        }
      }
      rows.push([req.user.id, text, recipeId, recipeId === null ? null : titles.get(recipeId), checked ? 1 : 0]);
    }

    const { n } = await db.get('SELECT COUNT(*) AS n FROM shopping_items WHERE user_id = ?', [req.user.id]);
    if (n + rows.length > MAX_LIST_SIZE) throw new HttpError(400, `A shopping list can hold at most ${MAX_LIST_SIZE} items`);

    await db.transaction(async (tx) => {
      for (const row of rows) {
        await tx.run('INSERT INTO shopping_items (user_id, text, recipe_id, recipe_title, checked) VALUES (?, ?, ?, ?, ?)', row);
      }
    });
    res.status(201).json({ items: await listItems(req.user.id) });
  }));

  // Changes an item's text (e.g. the quantity) and/or ticks it off.
  router.patch('/shopping/items/:id', asyncHandler(async (req, res) => {
    const item = await findOwnItem(req.params.id, req.user.id);
    const { text, checked } = req.body || {};
    if (text === undefined && checked === undefined) throw new HttpError(400, 'Nothing to change');
    if (checked !== undefined && typeof checked !== 'boolean') throw new HttpError(400, 'checked must be true or false');
    const newText = text === undefined ? item.text : cleanText(text);
    const newChecked = checked === undefined ? item.checked : (checked ? 1 : 0);
    await db.run('UPDATE shopping_items SET text = ?, checked = ? WHERE id = ?', [newText, newChecked, item.id]);
    res.json(shapeItem(await findOwnItem(item.id, req.user.id)));
  }));

  router.delete('/shopping/items/:id', asyncHandler(async (req, res) => {
    const item = await findOwnItem(req.params.id, req.user.id);
    await db.run('DELETE FROM shopping_items WHERE id = ?', [item.id]);
    res.json({ message: 'Item removed' });
  }));

  // Clears ticked-off items, or with ?all=1 the whole list.
  router.delete('/shopping/items', asyncHandler(async (req, res) => {
    const all = req.query.all === '1';
    await db.run(`DELETE FROM shopping_items WHERE user_id = ?${all ? '' : ' AND checked = 1'}`, [req.user.id]);
    res.json({ items: await listItems(req.user.id) });
  }));

  // ---- menu ----

  const listMenu = (userId) => db.all(
    `SELECT r.id, r.title, r.image_path, r.category_id, c.name AS category_name, m.added_at
     FROM menu_recipes m JOIN recipes r ON r.id = m.recipe_id LEFT JOIN categories c ON c.id = r.category_id
     WHERE m.user_id = ? ORDER BY m.added_at, m.rowid`,
    [userId]
  );

  router.get('/menu', asyncHandler(async (req, res) => {
    res.json({ recipes: await listMenu(req.user.id) });
  }));

  router.put('/recipes/:id/menu', asyncHandler(async (req, res) => {
    const onMenu = req.body?.on_menu;
    if (typeof onMenu !== 'boolean') throw new HttpError(400, 'on_menu must be true or false');
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    if (onMenu) {
      await db.run('INSERT OR IGNORE INTO menu_recipes (user_id, recipe_id) VALUES (?, ?)', [req.user.id, recipe.id]);
    } else {
      await db.run('DELETE FROM menu_recipes WHERE user_id = ? AND recipe_id = ?', [req.user.id, recipe.id]);
    }
    res.json({ on_my_menu: onMenu });
  }));

  router.delete('/menu', asyncHandler(async (req, res) => {
    await db.run('DELETE FROM menu_recipes WHERE user_id = ?', [req.user.id]);
    res.json({ recipes: [] });
  }));

  return router;
}

module.exports = { createShoppingRouter };
