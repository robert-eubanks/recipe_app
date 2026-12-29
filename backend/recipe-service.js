const { HttpError } = require('./errors');
const { canModifyRecipe } = require('./permissions');
const { activityFilter, HIDDEN_NAME } = require('./visibility');

// ---- Reading ----

// Per-recipe extras shared by the list, detail and search queries: who added it,
// the average rating across everyone, this user's own rating, comment count,
// whether the recipe is in this user's recipe box, and its favorites.
const OWNER_JOIN = 'LEFT JOIN users ou ON ou.id = r.owner_id';
const recipeExtrasSql = (userId) => `
  ou.username AS owner_username,
  COALESCE(ou.display_name, ou.username) AS owner_name,
  (SELECT ROUND(AVG(value), 2) FROM ratings WHERE recipe_id = r.id) AS rating_avg,
  (SELECT COUNT(*) FROM ratings WHERE recipe_id = r.id) AS rating_count,
  (SELECT value FROM ratings WHERE recipe_id = r.id AND user_id = ${Number(userId)}) AS my_rating,
  (SELECT COUNT(*) FROM comments WHERE recipe_id = r.id) AS comment_count,
  (SELECT COUNT(*) FROM recipe_box WHERE recipe_id = r.id AND user_id = ${Number(userId)}) AS box_added,
  (r.owner_id = ${Number(userId)}) AS owned_by_me,
  (SELECT COUNT(*) FROM recipe_favorites WHERE recipe_id = r.id) AS fav_count,
  (SELECT COUNT(*) FROM recipe_favorites WHERE recipe_id = r.id AND user_id = ${Number(userId)}) AS i_favorited,
  (SELECT COUNT(*) FROM recipe_box WHERE recipe_id = r.id AND user_id = ${Number(userId)}) AS in_my_box,
  (SELECT COUNT(*) FROM recipe_made_before WHERE recipe_id = r.id) AS made_before_count,
  (SELECT COUNT(*) FROM recipe_made_before WHERE recipe_id = r.id AND user_id = ${Number(userId)}) AS i_made_before,
  (SELECT COUNT(*) FROM menu_recipes WHERE recipe_id = r.id AND user_id = ${Number(userId)}) AS on_my_menu`;

// Who favorited a recipe, oldest first. Names the viewer may not see (see
// visibility.js) are replaced, so the list still matches the count.
async function attachFavoriters(db, recipe, viewer) {
  const rows = await db.all(
    `SELECT f.user_id, COALESCE(u.display_name, u.username) AS name FROM recipe_favorites f JOIN users u ON u.id = f.user_id
     WHERE f.recipe_id = ? AND u.username IS NOT NULL ORDER BY f.created_at, u.username`,
    [recipe.id]
  );
  const canSee = await activityFilter(db, viewer);
  recipe.favorited_by = rows.map((r) => (canSee(r.user_id) ? r.name : HIDDEN_NAME));
  return recipe;
}

const CHUNK = 500; // stays well under SQLite's bound-variable limit

async function rowsByRecipe(db, sql, ids) {
  const grouped = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    const rows = await db.all(sql.replace('(?)', `(${slice.map(() => '?').join(',')})`), slice);
    for (const row of rows) grouped.get(row.recipe_id)?.push(row);
  }
  return grouped;
}

// Attaches ingredients, instructions and tags to many recipes using three
// queries in total, instead of three per recipe.
async function attachDetails(db, recipes) {
  if (recipes.length === 0) return recipes;
  const ids = recipes.map((r) => r.id);
  const [ingredients, instructions, tags] = await Promise.all([
    rowsByRecipe(db, 'SELECT recipe_id, id, text, section FROM ingredients WHERE recipe_id IN (?) ORDER BY order_num, id', ids),
    rowsByRecipe(db, 'SELECT recipe_id, id, text, section FROM instructions WHERE recipe_id IN (?) ORDER BY order_num, id', ids),
    rowsByRecipe(db, 'SELECT rt.recipe_id, t.name FROM recipe_tags rt JOIN tags t ON t.id = rt.tag_id WHERE rt.recipe_id IN (?) ORDER BY t.name', ids),
  ]);
  const strip = ({ recipe_id, ...rest }) => rest; // eslint-disable-line no-unused-vars
  for (const recipe of recipes) {
    recipe.ingredients = ingredients.get(recipe.id).map(strip);
    recipe.instructions = instructions.get(recipe.id).map(strip);
    recipe.tags = tags.get(recipe.id).map((t) => t.name);
  }
  return recipes;
}

// The old single rating/notes columns are replaced by per-person ratings and
// comments, so they are not exposed any more.
function shapeRecipe(recipe, user) {
  delete recipe.rating;
  delete recipe.notes;
  recipe.can_edit = canModifyRecipe(user, recipe);
  recipe.is_family = Boolean(recipe.is_family);
  return recipe;
}

// ---- Validating input ----

const MAX_COMMENT_LENGTH = 5000;
const MAX_ITEMS = 300;
const MAX_TAGS = 30;
const MAX_IMAGE_CREDIT_LENGTH = 300;

// How a family recipe's index card is written. null = the default (typewriter).
const CARD_STYLES = ['typewriter', 'courier', 'script', 'script-neat'];

function cleanFamilyFlag(value) {
  if (value === undefined) return undefined;
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false' || value === null) return 0;
  throw new HttpError(400, 'is_family must be true or false');
}

function cleanCardStyle(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (!CARD_STYLES.includes(value)) throw new HttpError(400, `The card style must be one of: ${CARD_STYLES.join(', ')}`);
  return value;
}

// column -> max length. Everything here is optional text.
const TEXT_FIELDS = {
  title: 300, servings: 100, prep_time: 100, cook_time: 100, total_time: 100, url: 2000, source_file: 500,
  subtitle: 300, author: 200, description: 5000, tips: 5000,
  nutrition_calories: 50, nutrition_protein: 50, nutrition_fat: 50, nutrition_carbs: 50,
  nutrition_fiber: 50, nutrition_sugar: 50, nutrition_sodium: 50, nutrition_cholesterol: 50,
};
const FIELD_LABELS = { prep_time: 'prep time', cook_time: 'cook time', total_time: 'total time', source_file: 'source file' };
const label = (field) => FIELD_LABELS[field] || field.replace(/^nutrition_/, '');

function cleanText(field, value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' && typeof value !== 'number') throw new HttpError(400, `The ${label(field)} must be text`);
  const text = String(value).trim();
  if (text.length > TEXT_FIELDS[field]) throw new HttpError(400, `The ${label(field)} must be ${TEXT_FIELDS[field].toLocaleString('en-US')} characters or fewer`);
  return text === '' ? null : text;
}

function cleanItems(name, value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new HttpError(400, `${name} must be a list`);
  const items = [];
  for (const raw of value) {
    const item = typeof raw === 'string' ? { text: raw } : raw;
    if (!item || typeof item !== 'object') throw new HttpError(400, `Each of the ${name.toLowerCase()} must be text`);
    if (item.text !== undefined && typeof item.text !== 'string') throw new HttpError(400, `Each of the ${name.toLowerCase()} must be text`);
    const text = (item.text || '').trim();
    if (!text) continue; // blank rows from the form are dropped
    if (text.length > 2000) throw new HttpError(400, `Each of the ${name.toLowerCase()} must be 2,000 characters or fewer`);
    const section = typeof item.section === 'string' ? item.section.trim().slice(0, 100) : '';
    items.push({ text, section: section || null });
  }
  if (items.length > MAX_ITEMS) throw new HttpError(400, `A recipe can have at most ${MAX_ITEMS} ${name.toLowerCase()}`);
  return items;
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
  if (tags.length > MAX_TAGS) throw new HttpError(400, `A recipe can have at most ${MAX_TAGS} tags`);
  if (tags.some((t) => t.length > 50)) throw new HttpError(400, 'Each tag must be 50 characters or fewer');
  return tags;
}

async function cleanCategory(db, value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(id)) throw new HttpError(400, 'That category is not valid');
  if (!(await db.get('SELECT 1 FROM categories WHERE id = ?', [id]))) throw new HttpError(400, 'That category does not exist');
  return id;
}

const isWebUrl = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

// Returns only the fields that were sent, cleaned. `requireTitle` is for create.
async function readRecipeFields(db, body, { requireTitle }) {
  const fields = {};
  for (const field of Object.keys(TEXT_FIELDS)) {
    const value = cleanText(field, body[field]);
    if (value !== undefined) fields[field] = value;
  }
  // The source link is shown as a clickable link, so only web addresses are
  // allowed (never javascript: or data: links).
  if (fields.url && !isWebUrl(fields.url)) throw new HttpError(400, 'The source link must start with http:// or https://');
  if (requireTitle || fields.title !== undefined) {
    if (!fields.title) throw new HttpError(400, 'A recipe needs a title');
  }
  const category = await cleanCategory(db, body.category_id);
  if (category !== undefined) fields.category_id = category;
  const isFamily = cleanFamilyFlag(body.is_family);
  if (isFamily !== undefined) fields.is_family = isFamily;
  const cardStyle = cleanCardStyle(body.card_style);
  if (cardStyle !== undefined) fields.card_style = cardStyle;
  return {
    fields,
    ingredients: cleanItems('Ingredients', body.ingredients),
    instructions: cleanItems('Instructions', body.instructions),
    tags: body.tags === undefined ? undefined : parseTags(body.tags),
  };
}

function validateRating(rating) {
  if (rating === undefined || rating === null || rating === '' || rating === 0 || rating === '0') return { value: null, error: null };
  // Whole numbers only: 4 or "4", but not 2.5 or "4abc" (parseInt would quietly truncate those).
  const r = typeof rating === 'string' && /^\d+$/.test(rating.trim()) ? Number(rating) : rating;
  if (!Number.isInteger(r) || r < 1 || r > 5) {
    return { value: null, error: 'rating must be a whole number from 1 to 5' };
  }
  return { value: r, error: null };
}

// ---- Writing (always called with a transaction connection) ----

async function insertItems(tx, table, recipeId, items) {
  for (let i = 0; i < items.length; i++) {
    await tx.run(`INSERT INTO ${table} (recipe_id, text, section, order_num) VALUES (?, ?, ?, ?)`, [recipeId, items[i].text, items[i].section, i]);
  }
}

async function replaceItems(tx, table, recipeId, items) {
  await tx.run(`DELETE FROM ${table} WHERE recipe_id = ?`, [recipeId]);
  await insertItems(tx, table, recipeId, items);
}

// Replaces a recipe's tag set with `names`.
async function setRecipeTags(tx, recipeId, names) {
  await tx.run('DELETE FROM recipe_tags WHERE recipe_id = ?', [recipeId]);
  for (const name of names) {
    await tx.run('INSERT OR IGNORE INTO tags (name) VALUES (?)', [name]);
    const tag = await tx.get('SELECT id FROM tags WHERE name = ?', [name]);
    await tx.run('INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id) VALUES (?, ?)', [recipeId, tag.id]);
  }
  // Drop tags no recipe uses any more so the tag index stays clean
  await tx.run('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM recipe_tags)');
}

// Escapes % and _ so a search for "100%" means the literal text.
const likePattern = (q) => `%${String(q).replace(/[\\%_]/g, '\\$&')}%`;

module.exports = {
  OWNER_JOIN, recipeExtrasSql, attachDetails, attachFavoriters, shapeRecipe,
  MAX_COMMENT_LENGTH, MAX_IMAGE_CREDIT_LENGTH, TEXT_FIELDS, CARD_STYLES, cleanFamilyFlag, isWebUrl, readRecipeFields, validateRating, parseTags,
  insertItems, replaceItems, setRecipeTags, likePattern,
};
