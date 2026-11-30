const { HttpError, asyncHandler } = require('./errors');

// ---- Who can do what ----
// Everyone signed in can view every recipe, add recipes, rate and comment.
// You can change or delete a recipe only if you added it; admins can change any.
// Recipes from before accounts that nobody has adopted are admin-only.
const isAdmin = (user) => user.role === 'admin';
const canModifyRecipe = (user, recipe) => isAdmin(user) || (recipe.owner_id != null && recipe.owner_id === user.id);

// Resolves the recipe and checks the signed-in user may modify it. Runs before
// uploads are parsed, so a rejected request never reads the file.
const requireRecipeEditor = (db) =>
  asyncHandler(async (req, res, next) => {
    const recipe = await db.get('SELECT id, owner_id FROM recipes WHERE id = ?', [req.params.id]);
    if (!recipe) throw new HttpError(404, 'Recipe not found');
    if (!canModifyRecipe(req.user, recipe)) {
      throw new HttpError(403, 'You can only change recipes you added. Ask an administrator if this one needs fixing.');
    }
    req.recipe = recipe;
    next();
  });

module.exports = { isAdmin, canModifyRecipe, requireRecipeEditor };
