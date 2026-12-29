const express = require('express');
const { HttpError, asyncHandler } = require('../errors');
const { activityFilter, HIDDEN_NAME } = require('../visibility');

// Named menus ("Thanksgiving", "Week of the 14th"), alongside each person's
// running menu (routes/shopping.js). A menu is private to its owner unless the
// owner shares it with the family. Only the owner can change a menu; anyone it
// is shared with can look at it (and copy its ingredients to their own
// shopping list, which needs nothing from here). To everyone else a private
// menu does not exist: they get 404, never 403.

const MAX_NAME_LENGTH = 100;
const MAX_MENUS_PER_PERSON = 100;
const MAX_RECIPES_PER_MENU = 500;

function cleanName(value) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, 'A menu needs a name');
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length > MAX_NAME_LENGTH) throw new HttpError(400, `A menu name can be at most ${MAX_NAME_LENGTH} characters`);
  return name;
}

function cleanShared(value) {
  if (typeof value !== 'boolean') throw new HttpError(400, 'shared must be true or false');
  return value;
}

const MENU_COLUMNS = `m.id, m.name, m.shared, m.user_id, m.created_at, COALESCE(u.display_name, u.username) AS owner,
  (SELECT COUNT(*) FROM menu_entries e WHERE e.menu_id = m.id) AS recipe_count`;

function createMenusRouter({ db }) {
  const router = express.Router();

  // Shapes a menu row for `viewer`: whether it is theirs, and the owner's name
  // only where the visibility rule allows it.
  const shape = (row, viewer, canSee) => ({
    id: row.id,
    name: row.name,
    shared: row.shared === 1,
    is_mine: row.user_id === viewer.id,
    owner: canSee(row.user_id) ? row.owner : HIDDEN_NAME,
    recipe_count: row.recipe_count,
    created_at: row.created_at,
    ...(row.has_recipe !== undefined && { has_recipe: row.has_recipe === 1 }),
  });

  // A menu `viewer` may look at: their own, or one shared by someone whose
  // activity they can see. Anything else is "not found".
  async function findVisible(id, viewer) {
    const row = await db.get(`SELECT ${MENU_COLUMNS} FROM menus m JOIN users u ON u.id = m.user_id WHERE m.id = ?`, [id]);
    const canSee = await activityFilter(db, viewer);
    if (!row || (row.user_id !== viewer.id && !(row.shared === 1 && canSee(row.user_id)))) {
      throw new HttpError(404, 'Menu not found');
    }
    return { row, canSee };
  }

  async function findOwn(id, viewer) {
    const { row, canSee } = await findVisible(id, viewer);
    if (row.user_id !== viewer.id) throw new HttpError(403, "Only the person who made a menu can change it");
    return { row, canSee };
  }

  const ensureNameFree = async (userId, name, exceptId = null) => {
    const clash = await db.get(
      'SELECT id FROM menus WHERE user_id = ? AND name = ? COLLATE NOCASE AND id IS NOT ?',
      [userId, name, exceptId]
    );
    if (clash) throw new HttpError(409, `You already have a menu called "${name}"`);
  };

  const listRecipes = (menuId) => db.all(
    `SELECT r.id, r.title, r.image_path, r.category_id, c.name AS category_name, e.added_at
     FROM menu_entries e JOIN recipes r ON r.id = e.recipe_id LEFT JOIN categories c ON c.id = r.category_id
     WHERE e.menu_id = ? ORDER BY r.title COLLATE NOCASE, r.id`,
    [menuId]
  );

  // Your menus, and the ones others have shared with you. With ?recipe_id=,
  // each of yours says whether that recipe is on it (for the picker on a recipe).
  router.get('/menus', asyncHandler(async (req, res) => {
    const recipeId = req.query.recipe_id === undefined ? null : Number(req.query.recipe_id);
    if (recipeId !== null && !Number.isInteger(recipeId)) throw new HttpError(400, 'recipe_id must be a recipe id');
    const hasRecipe = recipeId === null ? '' : `, EXISTS (SELECT 1 FROM menu_entries e WHERE e.menu_id = m.id AND e.recipe_id = ${recipeId}) AS has_recipe`;
    const canSee = await activityFilter(db, req.user);

    const mine = await db.all(
      `SELECT ${MENU_COLUMNS}${hasRecipe} FROM menus m JOIN users u ON u.id = m.user_id
       WHERE m.user_id = ? ORDER BY m.name COLLATE NOCASE, m.id`,
      [req.user.id]
    );
    const others = await db.all(
      `SELECT ${MENU_COLUMNS} FROM menus m JOIN users u ON u.id = m.user_id
       WHERE m.shared = 1 AND m.user_id != ? ORDER BY m.name COLLATE NOCASE, m.id`,
      [req.user.id]
    );
    res.json({
      mine: mine.map((row) => shape(row, req.user, canSee)),
      shared: others.filter((row) => canSee(row.user_id)).map((row) => shape(row, req.user, canSee)),
    });
  }));

  router.post('/menus', asyncHandler(async (req, res) => {
    const body = req.body || {};
    const name = cleanName(body.name);
    const shared = body.shared === undefined ? false : cleanShared(body.shared);
    const { n } = await db.get('SELECT COUNT(*) AS n FROM menus WHERE user_id = ?', [req.user.id]);
    if (n >= MAX_MENUS_PER_PERSON) throw new HttpError(400, `You can have at most ${MAX_MENUS_PER_PERSON} menus`);
    await ensureNameFree(req.user.id, name);
    const { lastID } = await db.run('INSERT INTO menus (user_id, name, shared) VALUES (?, ?, ?)', [req.user.id, name, shared ? 1 : 0]);
    const { row, canSee } = await findVisible(lastID, req.user);
    res.status(201).json({ menu: shape(row, req.user, canSee) });
  }));

  router.get('/menus/:id', asyncHandler(async (req, res) => {
    const { row, canSee } = await findVisible(req.params.id, req.user);
    res.json({ menu: shape(row, req.user, canSee), recipes: await listRecipes(row.id) });
  }));

  // Rename, or share / stop sharing.
  router.patch('/menus/:id', asyncHandler(async (req, res) => {
    const { row } = await findOwn(req.params.id, req.user);
    const body = req.body || {};
    if (body.name === undefined && body.shared === undefined) throw new HttpError(400, 'Nothing to change');
    const name = body.name === undefined ? row.name : cleanName(body.name);
    const shared = body.shared === undefined ? row.shared === 1 : cleanShared(body.shared);
    if (name !== row.name) await ensureNameFree(req.user.id, name, row.id);
    await db.run('UPDATE menus SET name = ?, shared = ? WHERE id = ?', [name, shared ? 1 : 0, row.id]);
    const updated = await findVisible(row.id, req.user);
    res.json({ menu: shape(updated.row, req.user, updated.canSee) });
  }));

  router.delete('/menus/:id', asyncHandler(async (req, res) => {
    const { row } = await findOwn(req.params.id, req.user);
    await db.run('DELETE FROM menus WHERE id = ?', [row.id]);
    res.json({ deleted: true });
  }));

  // Puts a recipe on one of your menus, or takes it off.
  router.put('/menus/:id/recipes/:recipeId', asyncHandler(async (req, res) => {
    const { row } = await findOwn(req.params.id, req.user);
    const onMenu = req.body?.on_menu;
    if (typeof onMenu !== 'boolean') throw new HttpError(400, 'on_menu must be true or false');
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.recipeId]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    if (onMenu) {
      const { n } = await db.get('SELECT COUNT(*) AS n FROM menu_entries WHERE menu_id = ?', [row.id]);
      const already = await db.get('SELECT 1 FROM menu_entries WHERE menu_id = ? AND recipe_id = ?', [row.id, recipe.id]);
      if (!already && n >= MAX_RECIPES_PER_MENU) throw new HttpError(400, `A menu can hold at most ${MAX_RECIPES_PER_MENU} recipes`);
      await db.run('INSERT OR IGNORE INTO menu_entries (menu_id, recipe_id) VALUES (?, ?)', [row.id, recipe.id]);
    } else {
      await db.run('DELETE FROM menu_entries WHERE menu_id = ? AND recipe_id = ?', [row.id, recipe.id]);
    }
    const updated = await findVisible(row.id, req.user);
    res.json({ menu: shape(updated.row, req.user, updated.canSee), on_menu: onMenu });
  }));

  return router;
}

module.exports = { createMenusRouter };
