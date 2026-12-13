import React from 'react';

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id;

// The recipes before and after `recipe`. When it was opened from a list
// (`list`: { label, ids }, in the order that list showed), that list is stepped
// through, skipping any recipe since deleted. Otherwise it is the recipe's own
// category, alphabetically; recipes without one are stepped through together as
// "Uncategorized".
export function neighbors(recipes, recipe, list = null) {
  let group;
  let label;
  if (list && list.ids.includes(recipe.id)) {
    const byId = new Map(recipes.map((r) => [r.id, r]));
    group = list.ids.map((id) => byId.get(id)).filter(Boolean);
    label = list.label;
  } else {
    group = recipes.filter((r) => (r.category_id || null) === (recipe.category_id || null)).sort(byTitle);
    label = recipe.category_name || 'Uncategorized';
  }
  const index = group.findIndex((r) => r.id === recipe.id);
  return {
    label,
    prev: index > 0 ? group[index - 1] : null,
    next: index >= 0 && index < group.length - 1 ? group[index + 1] : null,
    position: index + 1,
    total: group.length,
  };
}

// Previous / Next buttons for stepping through a list without going back to it.
function RecipeNav({ recipes, recipe, list, onSelectRecipe }) {
  const { prev, next, position, total, label: groupName } = neighbors(recipes, recipe, list);
  if (total < 2) return null;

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
