import React from 'react';

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id;

// The recipes before and after `recipe` in its own category, alphabetically.
// Recipes without a category are stepped through together as "Uncategorized".
export function neighbors(recipes, recipe) {
  const group = recipes.filter((r) => (r.category_id || null) === (recipe.category_id || null)).sort(byTitle);
  const index = group.findIndex((r) => r.id === recipe.id);
  return {
    prev: index > 0 ? group[index - 1] : null,
    next: index >= 0 && index < group.length - 1 ? group[index + 1] : null,
    position: index + 1,
    total: group.length,
  };
}

// Previous / Next buttons for stepping through a category without going back to the list.
function RecipeNav({ recipes, recipe, onSelectRecipe }) {
  const { prev, next, position, total } = neighbors(recipes, recipe);
  if (total < 2) return null;
  const groupName = recipe.category_name || 'Uncategorized';

  return (
    <nav className="recipe-nav" aria-label={`Recipes in ${groupName}`}>
      <button
        type="button"
        className="btn btn-secondary recipe-nav-prev"
        onClick={() => onSelectRecipe(prev)}
        disabled={!prev}
        title={prev ? prev.title : undefined}
      >
        ‹ Previous
      </button>
      <span className="recipe-nav-position">{position} of {total} in {groupName}</span>
      <button
        type="button"
        className="btn btn-secondary recipe-nav-next"
        onClick={() => onSelectRecipe(next)}
        disabled={!next}
        title={next ? next.title : undefined}
      >
        Next ›
      </button>
    </nav>
  );
}

export default RecipeNav;
