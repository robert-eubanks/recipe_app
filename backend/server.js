const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { saveResizedPhoto, UnreadableImageError } = require('./image-helpers');
const { createMailer } = require('./auth/mailer');
const { getConfig } = require('./auth/config');
const { loadUser, requireUser } = require('./auth/middleware');
const { createAuthRouter, createAdminRouter } = require('./auth/routes');
const { inviteFirstAdmin } = require('./auth/bootstrap');
const authService = require('./auth/service');
const db = require('./database');
const {
  fetchAndParseRecipeUrl,
  extractUrlFromWebloc,
  parsePdfText,
  isPrivateOrLocalHost,
} = require('./import-helpers');

const app = express();
const PORT = process.env.PORT || 5001;
const config = getConfig();
const IS_PRODUCTION = config.isProduction;
const mailer = createMailer();
// Behind Fly's proxy: trust it so req.ip is the real client and req.secure reflects HTTPS.
if (IS_PRODUCTION) app.set('trust proxy', 1);

const UPLOADS_DIR = path.join(process.env.DATA_DIR || __dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Photos are held in memory, then resized and written by saveResizedPhoto.
const MAX_PHOTO_MB = 25;
const MAX_IMPORT_FILE_MB = 15;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_MB * 1024 * 1024 }
  // No mimetype filter: browsers report HEIC and others inconsistently, so
  // saveResizedPhoto decides from the file's actual bytes.
});

// For import files (.pdf/.webloc) — kept in memory only, never written to
// UPLOADS_DIR, which stays reserved for actual recipe photos.
const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMPORT_FILE_MB * 1024 * 1024 }
});

function deleteUploadedFile(imagePath) {
  if (!imagePath) return;
  fs.unlink(path.join(UPLOADS_DIR, path.basename(imagePath)), (err) => {
    if (err && err.code !== 'ENOENT') console.error('Error deleting file', imagePath, err);
  });
}

// Shared by the multipart photo upload and the photo-from-url import path:
// both get bytes onto disk their own way, then converge here to delete the
// old photo (if any) and update the DB row.
async function applyRecipePhoto(recipeId, image_path, imageCredit) {
  const existing = await db.get('SELECT image_path FROM recipes WHERE id = ?', [recipeId]);
  if (!existing) return null;
  deleteUploadedFile(existing.image_path);
  await db.run(
    'UPDATE recipes SET image_path = ?, image_credit = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [image_path, imageCredit || null, recipeId]
  );
  return { image_path, image_credit: imageCredit || null };
}

function validateRating(rating) {
  if (rating === undefined || rating === null || rating === '' || rating === 0 || rating === '0') return { value: null, error: null };
  const r = parseInt(rating, 10);
  if (!Number.isInteger(r) || r < 1 || r > 5) {
    return { value: null, error: 'rating must be an integer 1-5' };
  }
  return { value: r, error: null };
}

// Shared by the ingredients/instructions insert loops in both create and
// update: each item is {text, section}, section optional (null = ungrouped).
async function insertRecipeItems(table, recipeId, items) {
  for (let i = 0; i < items.length; i++) {
    const { text, section } = items[i];
    await db.run(
      `INSERT INTO ${table} (recipe_id, text, section, order_num) VALUES (?, ?, ?, ?)`,
      [recipeId, text, section || null, i]
    );
  }
}

// Accepts a comma-delimited string (or an array) and returns de-duplicated,
// trimmed, non-empty tag names (case-insensitive dedupe, first spelling wins).
function parseTags(input) {
  const raw = Array.isArray(input) ? input : String(input || '').split(',');
  const seen = new Set();
  const tags = [];
  for (const t of raw) {
    const name = String(t).trim().replace(/\s+/g, ' ');
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      tags.push(name);
    }
  }
  return tags;
}

// Replaces a recipe's tag set with `input`.
async function setRecipeTags(recipeId, input) {
  await db.run('DELETE FROM recipe_tags WHERE recipe_id = ?', [recipeId]);
  for (const name of parseTags(input)) {
    await db.run('INSERT OR IGNORE INTO tags (name) VALUES (?)', [name]);
    const tag = await db.get('SELECT id FROM tags WHERE name = ?', [name]);
    await db.run('INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id) VALUES (?, ?)', [recipeId, tag.id]);
  }
  // Drop tags no recipe uses any more so the tag index stays clean
  await db.run('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM recipe_tags)');
}

async function getRecipeTags(recipeId) {
  const rows = await db.all(
    'SELECT t.name FROM tags t JOIN recipe_tags rt ON rt.tag_id = t.id WHERE rt.recipe_id = ? ORDER BY t.name',
    [recipeId]
  );
  return rows.map((r) => r.name);
}

// Middleware
// In production the frontend is served from this same server, so CORS is only needed in dev.
if (!IS_PRODUCTION) app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Baseline security headers. no-referrer keeps invite/reset tokens in link
// URLs from leaking to other sites; API responses are per-user, so never cached.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// ---- Accounts ----
// Sign-in, invitations and password reset are public; everything else under
// /api and /uploads requires a signed-in user.
app.use(['/api', '/uploads'], loadUser(db));
app.use('/api/auth', createAuthRouter({ db, mailer, config }));
app.use(['/api', '/uploads'], (req, res, next) => {
  if (req.baseUrl === '/api' && req.path === '/health') return next();
  requireUser(req, res, next);
});
app.use('/api/admin', createAdminRouter({ db, mailer, config }));

// Serve uploaded recipe photos
app.use('/uploads', express.static(UPLOADS_DIR));

// Serve static files from frontend build (for production)
app.use(express.static(path.join(__dirname, '../frontend/build')));

// ==================== RECIPES ====================

// Get all recipes with ingredients and instructions
app.get('/api/recipes', async (req, res) => {
  try {
    const recipes = await db.all(`
      SELECT r.*, c.name as category_name,
        (SELECT COUNT(*) FROM cook_log cl WHERE cl.recipe_id = r.id) AS cook_count
      FROM recipes r
      LEFT JOIN categories c ON r.category_id = c.id
      ORDER BY r.title
    `);

    // Get ingredients and instructions for each recipe
    for (let recipe of recipes) {
      recipe.ingredients = await db.all(
        'SELECT id, text, section FROM ingredients WHERE recipe_id = ? ORDER BY order_num',
        [recipe.id]
      );
      recipe.instructions = await db.all(
        'SELECT id, text, section FROM instructions WHERE recipe_id = ? ORDER BY order_num',
        [recipe.id]
      );
      recipe.tags = await getRecipeTags(recipe.id);
    }

    res.json(recipes);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get single recipe
app.get('/api/recipes/:id', async (req, res) => {
  try {
    const recipe = await db.get(
      'SELECT r.*, c.name as category_name FROM recipes r LEFT JOIN categories c ON r.category_id = c.id WHERE r.id = ?',
      [req.params.id]
    );

    if (!recipe) {
      return res.status(404).json({ error: 'Recipe not found' });
    }

    recipe.ingredients = await db.all(
      'SELECT id, text, section FROM ingredients WHERE recipe_id = ? ORDER BY order_num',
      [recipe.id]
    );
    recipe.instructions = await db.all(
      'SELECT id, text, section FROM instructions WHERE recipe_id = ? ORDER BY order_num',
      [recipe.id]
    );
    recipe.tags = await getRecipeTags(recipe.id);

    res.json(recipe);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create new recipe
app.post('/api/recipes', async (req, res) => {
  try {
    const {
      title, category_id, servings, prep_time, cook_time, total_time, notes, url, source_file, ingredients, instructions,
      subtitle, author, description, rating, tags,
      nutrition_calories, nutrition_protein, nutrition_fat, nutrition_carbs,
      nutrition_fiber, nutrition_sugar, nutrition_sodium, nutrition_cholesterol
    } = req.body;

    const { value: ratingValue, error: ratingError } = validateRating(rating);
    if (ratingError) return res.status(400).json({ error: ratingError });

    const result = await db.run(
      `INSERT INTO recipes (
         title, category_id, servings, prep_time, cook_time, total_time, notes, url, source_file,
         subtitle, author, description, rating,
         nutrition_calories, nutrition_protein, nutrition_fat, nutrition_carbs,
         nutrition_fiber, nutrition_sugar, nutrition_sodium, nutrition_cholesterol
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title, category_id, servings, prep_time, cook_time, total_time, notes, url, source_file,
        subtitle, author, description, ratingValue,
        nutrition_calories, nutrition_protein, nutrition_fat, nutrition_carbs,
        nutrition_fiber, nutrition_sugar, nutrition_sodium, nutrition_cholesterol
      ]
    );

    const recipeId = result.lastID;

    // Add ingredients
    if (ingredients && Array.isArray(ingredients)) {
      await insertRecipeItems('ingredients', recipeId, ingredients);
    }

    // Add instructions
    if (instructions && Array.isArray(instructions)) {
      await insertRecipeItems('instructions', recipeId, instructions);
    }

    await setRecipeTags(recipeId, tags);

    res.status(201).json({ id: recipeId, message: 'Recipe created' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update recipe
app.put('/api/recipes/:id', async (req, res) => {
  try {
    const {
      title, category_id, servings, prep_time, cook_time, total_time, notes, url, ingredients, instructions,
      subtitle, author, description, rating, tags, remove_photo,
      nutrition_calories, nutrition_protein, nutrition_fat, nutrition_carbs,
      nutrition_fiber, nutrition_sugar, nutrition_sodium, nutrition_cholesterol
    } = req.body;

    const { value: ratingValue, error: ratingError } = validateRating(rating);
    if (ratingError) return res.status(400).json({ error: ratingError });

    if (remove_photo) {
      const existing = await db.get('SELECT image_path FROM recipes WHERE id = ?', [req.params.id]);
      if (existing) deleteUploadedFile(existing.image_path);
    }

    await db.run(
      `UPDATE recipes SET
         title = ?, category_id = ?, servings = ?, prep_time = ?, cook_time = ?, total_time = ?, notes = ?, url = ?,
         subtitle = ?, author = ?, description = ?, rating = ?,
         nutrition_calories = ?, nutrition_protein = ?, nutrition_fat = ?, nutrition_carbs = ?,
         nutrition_fiber = ?, nutrition_sugar = ?, nutrition_sodium = ?, nutrition_cholesterol = ?,
         image_path = CASE WHEN ? THEN NULL ELSE image_path END,
         image_credit = CASE WHEN ? THEN NULL ELSE image_credit END,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        title, category_id, servings, prep_time, cook_time, total_time, notes, url,
        subtitle, author, description, ratingValue,
        nutrition_calories, nutrition_protein, nutrition_fat, nutrition_carbs,
        nutrition_fiber, nutrition_sugar, nutrition_sodium, nutrition_cholesterol,
        !!remove_photo, !!remove_photo,
        req.params.id
      ]
    );

    // Update ingredients
    if (ingredients && Array.isArray(ingredients)) {
      await db.run('DELETE FROM ingredients WHERE recipe_id = ?', [req.params.id]);
      await insertRecipeItems('ingredients', req.params.id, ingredients);
    }

    // Update instructions
    if (instructions && Array.isArray(instructions)) {
      await db.run('DELETE FROM instructions WHERE recipe_id = ?', [req.params.id]);
      await insertRecipeItems('instructions', req.params.id, instructions);
    }

    // Only touch tags when the client sent them
    if (tags !== undefined) await setRecipeTags(req.params.id, tags);

    res.json({ message: 'Recipe updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Set just the rating (usable outside edit mode)
app.put('/api/recipes/:id/rating', async (req, res) => {
  try {
    const { value, error } = validateRating(req.body.rating);
    if (error) return res.status(400).json({ error });
    const result = await db.run('UPDATE recipes SET rating = ? WHERE id = ?', [value, req.params.id]);
    if (!result.changes) return res.status(404).json({ error: 'Recipe not found' });
    res.json({ rating: value });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Set or clear a recipe's notes without touching anything else (used by the
// inline note editor in view mode; the full PUT rewrites ingredients and steps too).
const MAX_NOTES_LENGTH = 10000;
app.put('/api/recipes/:id/notes', async (req, res) => {
  try {
    if (req.body?.notes !== undefined && req.body?.notes !== null && typeof req.body.notes !== 'string') {
      return res.status(400).json({ error: 'notes must be text' });
    }
    const notes = (req.body?.notes || '').trim() || null;
    if (notes && notes.length > MAX_NOTES_LENGTH) {
      return res.status(400).json({ error: `Notes must be ${MAX_NOTES_LENGTH.toLocaleString('en-US')} characters or fewer` });
    }
    const result = await db.run('UPDATE recipes SET notes = ? WHERE id = ?', [notes, req.params.id]);
    if (!result.changes) return res.status(404).json({ error: 'Recipe not found' });
    res.json({ notes });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== COOK LOG ====================

// Paginated cook history for a recipe, newest first
app.get('/api/recipes/:id/cooks', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 5, 1), 50);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const { total } = await db.get('SELECT COUNT(*) AS total FROM cook_log WHERE recipe_id = ?', [req.params.id]);
    const entries = await db.all(
      `SELECT id, recipe_id, cooked_on, review, cooked_by, created_at FROM cook_log
       WHERE recipe_id = ? ORDER BY cooked_on DESC, id DESC LIMIT ? OFFSET ?`,
      [req.params.id, limit, (page - 1) * limit]
    );
    res.json({ entries, total, page, limit, pages: Math.max(Math.ceil(total / limit), 1) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Record that a recipe was cooked, with an optional review
app.post('/api/recipes/:id/cooks', async (req, res) => {
  try {
    const { cooked_on, review, cooked_by } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cooked_on || '') || Number.isNaN(Date.parse(cooked_on))) {
      return res.status(400).json({ error: 'cooked_on must be a date in YYYY-MM-DD format' });
    }
    const existing = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Recipe not found' });
    const result = await db.run(
      'INSERT INTO cook_log (recipe_id, cooked_on, review, cooked_by) VALUES (?, ?, ?, ?)',
      [req.params.id, cooked_on, (review || '').trim() || null, (cooked_by || '').trim() || null]
    );
    res.status(201).json({ id: result.lastID });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/cooks/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM cook_log WHERE id = ?', [req.params.id]);
    res.json({ message: 'Entry deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Upload/replace a recipe's photo
app.post('/api/recipes/:id/photo', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No photo file provided' });
    let filename;
    try {
      filename = await saveResizedPhoto(req.file.buffer, UPLOADS_DIR, req.params.id);
    } catch (e) {
      if (e instanceof UnreadableImageError) return res.status(400).json({ error: e.message });
      throw e;
    }
    const result = await applyRecipePhoto(req.params.id, `/uploads/${filename}`, req.body.image_credit);
    if (!result) return res.status(404).json({ error: 'Recipe not found' });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Attach a photo to a recipe by fetching it from a URL (used by imports)
app.post('/api/recipes/:id/photo-from-url', async (req, res) => {
  try {
    const { url, credit } = req.body;
    if (!url) return res.status(400).json({ error: 'No image URL provided' });
    if (isPrivateOrLocalHost(url)) return res.status(400).json({ error: 'That URL is not allowed' });

    const existing = await db.get('SELECT id FROM recipes WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Recipe not found' });

    const imgRes = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!imgRes.ok) return res.status(400).json({ error: `Couldn't download image: HTTP ${imgRes.status}` });
    const contentType = (imgRes.headers.get('content-type') || '').split(';')[0];
    // Servers often mislabel images (octet-stream, blank), so only turn away types
    // that are clearly not images; saveResizedPhoto checks the real bytes.
    if (/^(text\/|application\/(json|xml|pdf))/.test(contentType)) return res.status(400).json({ error: 'URL did not return an image' });

    const buffer = Buffer.from(await imgRes.arrayBuffer());
    let filename;
    try {
      filename = await saveResizedPhoto(buffer, UPLOADS_DIR, req.params.id);
    } catch (e) {
      if (e instanceof UnreadableImageError) return res.status(400).json({ error: `The image at that URL could not be used. ${e.message}` });
      throw e;
    }

    const result = await applyRecipePhoto(req.params.id, `/uploads/${filename}`, credit);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete recipe
app.delete('/api/recipes/:id', async (req, res) => {
  try {
    const existing = await db.get('SELECT image_path FROM recipes WHERE id = ?', [req.params.id]);
    await db.run('DELETE FROM recipes WHERE id = ?', [req.params.id]);
    if (existing) deleteUploadedFile(existing.image_path);
    res.json({ message: 'Recipe deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== CATEGORIES ====================

// Get all categories
app.get('/api/categories', async (req, res) => {
  try {
    const categories = await db.all('SELECT * FROM categories ORDER BY name');
    res.json(categories);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create category
app.post('/api/categories', async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    if (!name) return res.status(400).json({ error: 'Category name is required' });
    if (name.length > 50) return res.status(400).json({ error: 'Category name must be 50 characters or fewer' });
    const existing = await db.get('SELECT name FROM categories WHERE LOWER(name) = LOWER(?)', [name]);
    if (existing) return res.status(409).json({ error: `A category named "${existing.name}" already exists` });
    const result = await db.run('INSERT INTO categories (name) VALUES (?)', [name]);
    res.status(201).json({ id: result.lastID, name });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== IMPORT ====================

// If the draft's recipe has a source URL that's already in the DB, flag it
// as a warning rather than blocking — the user decides whether to proceed.
async function flagDuplicateUrl(result) {
  const url = result?.recipe?.url;
  if (!url) return result;
  const existing = await db.get('SELECT id, title FROM recipes WHERE url = ?', [url]);
  if (existing) {
    result.warnings.push(`A recipe with this URL already exists: "${existing.title}" (id ${existing.id})`);
  }
  return result;
}

// Parse a recipe from a URL (schema.org/Recipe JSON-LD). Does not write to
// the DB — returns a draft for the frontend to review before saving via the
// normal POST /api/recipes.
app.post('/api/import/url', async (req, res) => {
  try {
    const categories = await db.all('SELECT * FROM categories');
    const result = await fetchAndParseRecipeUrl(req.body.url, categories);
    res.json(await flagDuplicateUrl(result));
  } catch (error) {
    res.status(500).json({ ok: false, recipe: {}, image: null, warnings: [], errors: [error.message] });
  }
});

// Parse a recipe from an uploaded .pdf or .webloc file. Same draft contract
// as /api/import/url. The uploaded file itself is never persisted to disk.
app.post('/api/import/file', importUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.json({ ok: false, recipe: {}, image: null, warnings: [], errors: ['No file provided'] });
    }
    const ext = path.extname(req.file.originalname).toLowerCase();
    const categories = await db.all('SELECT * FROM categories');

    if (ext === '.webloc') {
      const url = extractUrlFromWebloc(req.file.buffer.toString('utf8'));
      if (!url) {
        return res.json({ ok: false, recipe: {}, image: null, warnings: [], errors: ["Couldn't find a URL inside this .webloc file"] });
      }
      const result = await fetchAndParseRecipeUrl(url, categories);
      return res.json(await flagDuplicateUrl(result));
    }

    if (ext === '.pdf') {
      const { PDFParse } = require('pdf-parse');
      const parser = new PDFParse({ data: req.file.buffer });
      const data = await parser.getText();
      await parser.destroy();
      const { recipe, warnings, errors } = parsePdfText(data.text, req.file.originalname, categories);
      const hasUsableData = (recipe.ingredients && recipe.ingredients.length) || (recipe.instructions && recipe.instructions.length);
      const result = { ok: !!hasUsableData && errors.length === 0, recipe, image: null, warnings, errors };
      return res.json(await flagDuplicateUrl(result));
    }

    return res.json({ ok: false, recipe: {}, image: null, warnings: [], errors: ['Unsupported file type — please upload a .pdf or .webloc file'] });
  } catch (error) {
    res.status(500).json({ ok: false, recipe: {}, image: null, warnings: [], errors: [error.message] });
  }
});

// ==================== SEARCH ====================

// Search recipes
app.get('/api/search', async (req, res) => {
  try {
    const q = req.query.q || '';
    const categoryId = req.query.category || null;

    let sql = `
      SELECT DISTINCT r.*, c.name as category_name
      FROM recipes r
      LEFT JOIN categories c ON r.category_id = c.id
      LEFT JOIN ingredients i ON r.id = i.recipe_id
      WHERE (r.title LIKE ? OR r.notes LIKE ? OR i.text LIKE ? OR r.author LIKE ? OR r.description LIKE ?
        OR r.id IN (SELECT rt.recipe_id FROM recipe_tags rt JOIN tags t ON t.id = rt.tag_id WHERE t.name LIKE ?))
    `;
    let params = [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`];

    if (categoryId) {
      sql += ` AND r.category_id = ?`;
      params.push(categoryId);
    }

    sql += ` ORDER BY r.title`;

    const results = await db.all(sql, params);

    // Get ingredients and instructions
    for (let recipe of results) {
      recipe.ingredients = await db.all(
        'SELECT id, text, section FROM ingredients WHERE recipe_id = ? ORDER BY order_num',
        [recipe.id]
      );
      recipe.instructions = await db.all(
        'SELECT id, text, section FROM instructions WHERE recipe_id = ? ORDER BY order_num',
        [recipe.id]
      );
      recipe.tags = await getRecipeTags(recipe.id);
    }

    res.json(results);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Start server
// Last-resort error handler: always answer with JSON (never an HTML stack
// trace) so the frontend can show people what actually went wrong.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const isImport = req.path.startsWith('/api/import');
      const mb = isImport ? MAX_IMPORT_FILE_MB : MAX_PHOTO_MB;
      return res.status(413).json({ error: `That file is too large (the limit is ${mb} MB)`, errors: [`That file is too large (the limit is ${mb} MB)`] });
    }
    return res.status(400).json({ error: `Upload problem: ${err.message}` });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request was too large' });
  console.error(err);
  res.status(500).json({ error: err.message || 'Unexpected server error' });
});

// Pages like /accept-invite and /reset-password are handled by the React app,
// so any other non-API GET gets index.html (production build only).
const FRONTEND_INDEX = path.join(__dirname, '../frontend/build/index.html');
app.get(/^\/(?!api\/|uploads\/).*/, (req, res, next) => {
  if (!fs.existsSync(FRONTEND_INDEX)) return next();
  res.sendFile(FRONTEND_INDEX);
});

// Expired sessions and used/expired invite and reset tokens are only dead
// weight; sweep them hourly.
function startCleanup() {
  const sweep = () => {
    const now = Date.now();
    db.run('DELETE FROM sessions WHERE expires_at < ?', [now]).catch(() => {});
    db.run('DELETE FROM user_tokens WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)', [now, now - 24 * 3600 * 1000]).catch(() => {});
  };
  sweep();
  setInterval(sweep, 3600 * 1000).unref();
}

async function startServer() {
  await db.ready;
  startCleanup();

  if ((await authService.countUsers(db)) === 0) {
    if (process.env.ADMIN_EMAIL) {
      const result = await inviteFirstAdmin({ db, mailer, config }, process.env.ADMIN_EMAIL);
      console.log(`\n👤 Created administrator invitation for ${process.env.ADMIN_EMAIL}${result.adopted ? ` (${result.adopted} existing recipes adopted)` : ''}`);
      console.log(`   Set up the account here: ${result.link}\n`);
    } else {
      console.log('\n👤 No accounts exist yet. Create the administrator with:\n     npm run create-admin -- you@example.com\n   (or set ADMIN_EMAIL and restart)\n');
    }
  }
  if (IS_PRODUCTION && !config.appUrlConfigured) {
    console.warn('⚠️  APP_URL is not set. Links in emails will point to ' + config.appUrl + '. Set APP_URL to your public address.');
  }
  if (IS_PRODUCTION && mailer.mode !== 'smtp') {
    console.warn('⚠️  SMTP is not configured: emails are not being sent. Admins are shown invite/reset links to pass along by hand.');
  }

  listen();
}

function listen() {
app.listen(PORT, () => {
  console.log(`\n🍳 Recipe API server running on http://localhost:${PORT}`);
  console.log(`📁 Database: recipes.db`);
  console.log(`📧 Email: ${mailer.mode === 'smtp' ? 'SMTP' : 'not configured (printed to this console)'}`);
  console.log(`\nAPI Routes:`);
  console.log(`  GET    /api/recipes          - Get all recipes`);
  console.log(`  GET    /api/recipes/:id      - Get single recipe`);
  console.log(`  POST   /api/recipes          - Create recipe`);
  console.log(`  PUT    /api/recipes/:id      - Update recipe`);
  console.log(`  DELETE /api/recipes/:id      - Delete recipe`);
  console.log(`  PUT    /api/recipes/:id/rating - Set rating`);
  console.log(`  PUT    /api/recipes/:id/notes  - Set notes`);
  console.log(`  GET    /api/recipes/:id/cooks  - Cook history (paged)`);
  console.log(`  POST   /api/recipes/:id/cooks  - Log a cook`);
  console.log(`  GET    /api/categories       - Get all categories`);
  console.log(`  POST   /api/categories       - Create category`);
  console.log(`  GET    /api/search?q=term    - Search recipes`);
  console.log(`  POST   /api/import/url       - Parse a recipe from a URL`);
  console.log(`  POST   /api/import/file      - Parse a recipe from a .pdf/.webloc file\n`);
});
}

startServer().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
