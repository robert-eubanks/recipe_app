const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { saveResizedPhoto, UnreadableImageError } = require('../image-helpers');
const { safeGet, BlockedUrlError } = require('../safe-fetch');
const { HttpError, asyncHandler } = require('../errors');
const { requireRecipeEditor, canModifyRecipe } = require('../permissions');
const svc = require('../recipe-service');

const MAX_PHOTO_MB = 25;

function createRecipesRouter({ db, uploadsDir }) {
  const router = express.Router();
  const requireEditor = requireRecipeEditor(db);

  // Photos are held in memory, then resized and written by saveResizedPhoto.
  // No mimetype filter: browsers report HEIC and others inconsistently, so
  // saveResizedPhoto decides from the file's actual bytes.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_MB * 1024 * 1024 } });

  const unlinkPhoto = (imagePath) => {
    if (!imagePath) return;
    fs.unlink(path.join(uploadsDir, path.basename(imagePath)), (err) => {
      if (err && err.code !== 'ENOENT') console.error('Error deleting file', imagePath, err);
    });
  };

  // Shared by the multipart upload and the photo-from-url path. The database is
  // updated first, and the old file is removed only after that succeeded, so a
  // failure can never leave a recipe pointing at a missing photo.
  async function applyRecipePhoto(recipeId, imagePath, rawCredit) {
    const imageCredit = typeof rawCredit === 'string' ? rawCredit.trim() : '';
    const existing = await db.get('SELECT image_path FROM recipes WHERE id = ?', [recipeId]);
    if (!existing) {
      unlinkPhoto(imagePath);
      return null;
    }
    try {
      await db.run('UPDATE recipes SET image_path = ?, image_credit = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [imagePath, imageCredit || null, recipeId]);
    } catch (err) {
      unlinkPhoto(imagePath);
      throw err;
    }
    unlinkPhoto(existing.image_path);
    return { image_path: imagePath, image_credit: imageCredit || null };
  }

  // ---- reading ----

  // How often anyone has cooked a recipe, and when last. Lists and search both
  // carry it, so the Cooked / Not cooked yet filter works on either.
  const COOK_TOTALS_SQL = `(SELECT COUNT(*) FROM cook_log cl WHERE cl.recipe_id = r.id) AS cook_count,
        (SELECT MAX(cl.cooked_on) FROM cook_log cl WHERE cl.recipe_id = r.id) AS last_cooked_on`;

  // ?family=1 (or 0) narrows to family (or other) recipes. With no parameter
  // every recipe is returned, as before; the iPhone app relies on that.
  router.get('/recipes', asyncHandler(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.family !== undefined) {
      where.push('r.is_family = ?');
      params.push(svc.cleanFamilyFlag(String(req.query.family)));
    }
    const recipes = await db.all(`
      SELECT r.*, c.name as category_name, ${COOK_TOTALS_SQL}, ${svc.recipeExtrasSql(req.user.id)}
      FROM recipes r
      LEFT JOIN categories c ON r.category_id = c.id
      ${svc.OWNER_JOIN}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.title
    `, params);
    await svc.attachDetails(db, recipes);
    res.json(recipes.map((r) => svc.shapeRecipe(r, req.user)));
  }));

  router.get('/recipes/:id', asyncHandler(async (req, res) => {
    const recipe = await db.get(
      `SELECT r.*, c.name as category_name, ${svc.recipeExtrasSql(req.user.id)}
       FROM recipes r LEFT JOIN categories c ON r.category_id = c.id ${svc.OWNER_JOIN} WHERE r.id = ?`,
      [req.params.id]
    );
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    await svc.attachDetails(db, [recipe]);
    await svc.attachFavoriters(db, recipe, req.user);
    res.json(svc.shapeRecipe(recipe, req.user));
  }));

  router.get('/search', asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').slice(0, 200);
    const categoryId = req.query.category || null;
    const pattern = svc.likePattern(q);

    let sql = `
      SELECT r.*, c.name as category_name, ${COOK_TOTALS_SQL}, ${svc.recipeExtrasSql(req.user.id)}
      FROM recipes r
      LEFT JOIN categories c ON r.category_id = c.id
      ${svc.OWNER_JOIN}
      WHERE (r.title LIKE ? ESCAPE '\\'
        OR r.author LIKE ? ESCAPE '\\'
        OR r.description LIKE ? ESCAPE '\\'
        OR r.tips LIKE ? ESCAPE '\\'
        OR c.name LIKE ? ESCAPE '\\'
        OR r.id IN (SELECT recipe_id FROM ingredients WHERE text LIKE ? ESCAPE '\\')
        OR r.id IN (SELECT recipe_id FROM instructions WHERE text LIKE ? ESCAPE '\\')
        OR r.id IN (SELECT recipe_id FROM comments WHERE body LIKE ? ESCAPE '\\')
        OR r.id IN (SELECT rt.recipe_id FROM recipe_tags rt JOIN tags t ON t.id = rt.tag_id WHERE t.name LIKE ? ESCAPE '\\'))
    `;
    const params = Array(9).fill(pattern);
    if (categoryId) {
      sql += ' AND r.category_id = ?';
      params.push(categoryId);
    }
    sql += ' ORDER BY r.title';

    const results = await db.all(sql, params);
    await svc.attachDetails(db, results);
    res.json(results.map((r) => svc.shapeRecipe(r, req.user)));
  }));

  // ---- writing ----

  router.post('/recipes', asyncHandler(async (req, res) => {
    const body = req.body || {};
    const { value: ratingValue, error: ratingError } = svc.validateRating(body.rating);
    if (ratingError) throw new HttpError(400, ratingError);
    const firstComment = typeof body.notes === 'string' ? body.notes.trim() : '';
    if (firstComment.length > svc.MAX_COMMENT_LENGTH) {
      throw new HttpError(400, `Notes must be ${svc.MAX_COMMENT_LENGTH.toLocaleString('en-US')} characters or fewer`);
    }
    const { fields, ingredients, instructions, tags } = await svc.readRecipeFields(db, body, { requireTitle: true });

    // Everything is saved together or not at all. The creator owns the recipe; a
    // rating given while adding it is their own rating, and any notes typed
    // become their first comment.
    const id = await db.transaction(async (tx) => {
      const columns = ['owner_id', ...Object.keys(fields)];
      const result = await tx.run(
        `INSERT INTO recipes (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        [req.user.id, ...Object.values(fields)]
      );
      const recipeId = result.lastID;
      // The creator's recipe starts in their own box; they can remove it later.
      await tx.run('INSERT INTO recipe_box (user_id, recipe_id) VALUES (?, ?)', [req.user.id, recipeId]);
      if (ratingValue) await tx.run('INSERT INTO ratings (recipe_id, user_id, value) VALUES (?, ?, ?)', [recipeId, req.user.id, ratingValue]);
      if (firstComment) await tx.run('INSERT INTO comments (recipe_id, user_id, body) VALUES (?, ?, ?)', [recipeId, req.user.id, firstComment]);
      await svc.insertItems(tx, 'ingredients', recipeId, ingredients || []);
      await svc.insertItems(tx, 'instructions', recipeId, instructions || []);
      await svc.setRecipeTags(tx, recipeId, tags || []);
      return recipeId;
    });

    res.status(201).json({ id, message: 'Recipe created' });
  }));

  // Only the fields that are sent are changed. Ratings and notes are per-person
  // now (see /rating and /comments), so editing a recipe never touches them.
  router.put('/recipes/:id', requireEditor, asyncHandler(async (req, res) => {
    const body = req.body || {};
    const { fields, ingredients, instructions, tags } = await svc.readRecipeFields(db, body, { requireTitle: false });
    const removePhoto = Boolean(body.remove_photo);
    const id = req.recipe.id;

    const removedPath = await db.transaction(async (tx) => {
      const existing = await tx.get('SELECT image_path FROM recipes WHERE id = ?', [id]);
      const sets = Object.keys(fields).map((f) => `${f} = ?`);
      const params = Object.values(fields);
      if (removePhoto) sets.push('image_path = NULL', 'image_credit = NULL');
      sets.push('updated_at = CURRENT_TIMESTAMP');
      await tx.run(`UPDATE recipes SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);

      if (ingredients) await svc.replaceItems(tx, 'ingredients', id, ingredients);
      if (instructions) await svc.replaceItems(tx, 'instructions', id, instructions);
      if (tags) await svc.setRecipeTags(tx, id, tags);
      return removePhoto ? existing && existing.image_path : null;
    });

    unlinkPhoto(removedPath); // only once the change is safely saved
    res.json({ message: 'Recipe updated' });
  }));

  // Set, change or clear the signed-in user's own rating (0 clears it). Everyone
  // sees the average; each person has exactly one rating per recipe.
  router.put('/recipes/:id/rating', asyncHandler(async (req, res) => {
    const { value, error } = svc.validateRating(req.body?.rating);
    if (error) throw new HttpError(400, error);
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');

    if (value === null) {
      await db.run('DELETE FROM ratings WHERE recipe_id = ? AND user_id = ?', [recipe.id, req.user.id]);
    } else {
      await db.run(
        `INSERT INTO ratings (recipe_id, user_id, value) VALUES (?, ?, ?)
         ON CONFLICT (recipe_id, user_id) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
        [recipe.id, req.user.id, value]
      );
    }
    const summary = await db.get('SELECT ROUND(AVG(value), 2) AS rating_avg, COUNT(*) AS rating_count FROM ratings WHERE recipe_id = ?', [recipe.id]);
    res.json({ my_rating: value, ...summary });
  }));

  // Adds or removes a recipe from the signed-in user's own recipe box. Any signed-in
  // user can box any recipe, and can take any recipe out again, including their own.
  // This only changes their box; the recipe itself is untouched.
  router.put('/recipes/:id/box', asyncHandler(async (req, res) => {
    const inBox = req.body?.in_box;
    if (typeof inBox !== 'boolean') throw new HttpError(400, 'in_box must be true or false');
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');

    if (inBox) {
      await db.run('INSERT OR IGNORE INTO recipe_box (user_id, recipe_id) VALUES (?, ?)', [req.user.id, recipe.id]);
    } else {
      await db.run('DELETE FROM recipe_box WHERE user_id = ? AND recipe_id = ?', [req.user.id, recipe.id]);
    }
    const row = await db.get(
      'SELECT COUNT(*) AS n FROM recipe_box WHERE recipe_id = ? AND user_id = ?',
      [recipe.id, req.user.id]
    );
    res.json({ box_added: row.n > 0, in_my_box: row.n > 0 });
  }));

  // Marks or unmarks a recipe as one of the signed-in user's favorites. Favoriting
  // also puts it in their recipe box; unfavoriting leaves the box alone.
  router.put('/recipes/:id/favorite', asyncHandler(async (req, res) => {
    const favorite = req.body?.favorite;
    if (typeof favorite !== 'boolean') throw new HttpError(400, 'favorite must be true or false');
    const recipe = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');

    if (favorite) {
      await db.transaction(async (tx) => {
        await tx.run('INSERT OR IGNORE INTO recipe_favorites (user_id, recipe_id) VALUES (?, ?)', [req.user.id, recipe.id]);
        await tx.run('INSERT OR IGNORE INTO recipe_box (user_id, recipe_id) VALUES (?, ?)', [req.user.id, recipe.id]);
      });
    } else {
      await db.run('DELETE FROM recipe_favorites WHERE user_id = ? AND recipe_id = ?', [req.user.id, recipe.id]);
    }
    const row = await db.get(
      `SELECT (SELECT COUNT(*) FROM recipe_favorites WHERE recipe_id = ?) AS fav_count,
              (SELECT COUNT(*) FROM recipe_favorites WHERE recipe_id = ? AND user_id = ?) AS i_favorited,
              (SELECT COUNT(*) FROM recipe_box WHERE recipe_id = ? AND user_id = ?) AS in_my_box`,
      [recipe.id, recipe.id, req.user.id, recipe.id, req.user.id]
    );
    const { favorited_by } = await svc.attachFavoriters(db, { id: recipe.id }, req.user);
    res.json({ fav_count: row.fav_count, i_favorited: row.i_favorited > 0, in_my_box: row.in_my_box > 0, favorited_by });
  }));

  router.delete('/recipes/:id', requireEditor, asyncHandler(async (req, res) => {
    const existing = await db.get('SELECT image_path, card_scan_path FROM recipes WHERE id = ?', [req.recipe.id]);
    await db.run('DELETE FROM recipes WHERE id = ?', [req.recipe.id]);
    if (existing) {
      unlinkPhoto(existing.image_path);
      unlinkPhoto(existing.card_scan_path);
    }
    res.json({ message: 'Recipe deleted' });
  }));

  // Marks many recipes as family recipes (or not) at once. All or nothing: if
  // any of them is missing or not yours to change, none are changed.
  const MAX_BULK = 500;
  router.post('/recipes/bulk-family', asyncHandler(async (req, res) => {
    const { ids, is_family: rawFlag } = req.body || {};
    if (typeof rawFlag !== 'boolean') throw new HttpError(400, 'is_family must be true or false');
    if (!Array.isArray(ids) || ids.length === 0) throw new HttpError(400, 'Choose at least one recipe');
    if (ids.length > MAX_BULK) throw new HttpError(400, `Choose at most ${MAX_BULK} recipes at a time`);
    if (!ids.every((id) => Number.isInteger(id) && id > 0)) throw new HttpError(400, 'Each recipe id must be a whole number');
    const unique = [...new Set(ids)];

    const updated = await db.transaction(async (tx) => {
      const rows = await tx.all(`SELECT id, owner_id FROM recipes WHERE id IN (${unique.map(() => '?').join(',')})`, unique);
      if (rows.length !== unique.length) throw new HttpError(404, 'Some of those recipes no longer exist');
      if (!rows.every((r) => canModifyRecipe(req.user, r))) {
        throw new HttpError(403, 'You can only move recipes you added. Ask an administrator if one needs moving.');
      }
      const result = await tx.run(
        `UPDATE recipes SET is_family = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${unique.map(() => '?').join(',')})`,
        [rawFlag ? 1 : 0, ...unique]
      );
      return result.changes;
    });
    res.json({ updated, is_family: rawFlag });
  }));

  // ---- photos ----

  // Checked before the photo is processed, so a bad credit never leaves a file behind.
  const checkCredit = (credit) => {
    if (credit !== undefined && credit !== null && typeof credit !== 'string') throw new HttpError(400, 'The photo credit must be text');
    if (typeof credit === 'string' && credit.trim().length > svc.MAX_IMAGE_CREDIT_LENGTH) {
      throw new HttpError(400, `The photo credit must be ${svc.MAX_IMAGE_CREDIT_LENGTH} characters or fewer`);
    }
  };

  router.post('/recipes/:id/photo', requireEditor, upload.single('photo'), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No photo file provided');
    checkCredit(req.body.image_credit);
    let filename;
    try {
      filename = await saveResizedPhoto(req.file.buffer, uploadsDir, req.recipe.id);
    } catch (e) {
      if (e instanceof UnreadableImageError) throw new HttpError(400, e.message);
      throw e;
    }
    const result = await applyRecipePhoto(req.recipe.id, `/uploads/${filename}`, req.body.image_credit);
    if (!result) throw new HttpError(404, 'Recipe not found');
    res.json(result);
  }));

  // A scan or photo of the original handwritten card, shown on the back of the
  // family index card. Kept separately from the recipe's main photo.
  router.post('/recipes/:id/card-scan', requireEditor, upload.single('scan'), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No scan file provided');
    let filename;
    try {
      filename = await saveResizedPhoto(req.file.buffer, uploadsDir, req.recipe.id);
    } catch (e) {
      if (e instanceof UnreadableImageError) throw new HttpError(400, e.message);
      throw e;
    }
    const scanPath = `/uploads/${filename}`;
    const existing = await db.get('SELECT card_scan_path FROM recipes WHERE id = ?', [req.recipe.id]);
    try {
      await db.run('UPDATE recipes SET card_scan_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [scanPath, req.recipe.id]);
    } catch (err) {
      unlinkPhoto(scanPath);
      throw err;
    }
    if (existing) unlinkPhoto(existing.card_scan_path);
    res.json({ card_scan_path: scanPath });
  }));

  router.delete('/recipes/:id/card-scan', requireEditor, asyncHandler(async (req, res) => {
    const existing = await db.get('SELECT card_scan_path FROM recipes WHERE id = ?', [req.recipe.id]);
    await db.run('UPDATE recipes SET card_scan_path = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [req.recipe.id]);
    if (existing) unlinkPhoto(existing.card_scan_path);
    res.json({ card_scan_path: null });
  }));

  // Attach a photo to a recipe by fetching it from a URL (used by imports)
  router.post('/recipes/:id/photo-from-url', requireEditor, asyncHandler(async (req, res) => {
    const { url, credit } = req.body || {};
    if (!url || typeof url !== 'string') throw new HttpError(400, 'No image URL provided');
    checkCredit(credit);

    let response;
    try {
      response = await safeGet(url, { headers: { Accept: 'image/*,*/*;q=0.5' }, maxBytes: MAX_PHOTO_MB * 1024 * 1024 });
    } catch (e) {
      if (e instanceof BlockedUrlError) throw new HttpError(400, e.message);
      throw new HttpError(400, `Couldn't download image: ${e.message}`);
    }
    if (!response.ok) throw new HttpError(400, `Couldn't download image: HTTP ${response.status}`);
    const contentType = String(response.headers['content-type'] || '').split(';')[0];
    // Servers often mislabel images (octet-stream, blank), so only turn away types
    // that are clearly not images; saveResizedPhoto checks the real bytes.
    if (/^(text\/|application\/(json|xml|pdf))/.test(contentType)) throw new HttpError(400, 'URL did not return an image');

    let filename;
    try {
      filename = await saveResizedPhoto(response.body, uploadsDir, req.recipe.id);
    } catch (e) {
      if (e instanceof UnreadableImageError) throw new HttpError(400, `The image at that URL could not be used. ${e.message}`);
      throw e;
    }
    res.json(await applyRecipePhoto(req.recipe.id, `/uploads/${filename}`, credit));
  }));

  return router;
}

module.exports = { createRecipesRouter, MAX_PHOTO_MB };
