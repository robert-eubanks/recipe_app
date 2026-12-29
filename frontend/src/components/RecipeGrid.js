import React from 'react';
import { formatDay } from '../utils/dates';

// Card grid: photo (or a "Food" placeholder until a default image exists),
// title, category, when it was last cooked, and its rating.
// With `selected` (a Set of ids), each card is a checkbox instead of a link,
// for picking several recipes at once (see BulkMadeBar). `isSelectable` can
// leave some cards out of the picking (shown dimmed, not tickable).
function RecipeGrid({ recipes, onSelectRecipe, emptyMessage = 'No recipes found', selected = null, onToggleSelected, isSelectable }) {
  if (recipes.length === 0) {
    return <div className="recipe-grid-empty">{emptyMessage}</div>;
  }

  return (
    <ul className="recipe-grid">
      {recipes.map((recipe) => (
        <li key={recipe.id}>
          <CardShell recipe={recipe} onSelectRecipe={onSelectRecipe} selected={selected} onToggleSelected={onToggleSelected} isSelectable={isSelectable}>
            <div className="recipe-card-image">
              {recipe.image_path ? (
                <img src={recipe.image_path} alt="" loading="lazy" />
              ) : (
                <span className="recipe-card-placeholder">Food</span>
              )}
            </div>
            <div className="recipe-card-title">{recipe.title}</div>
            <div className="recipe-card-category">
              {recipe.category_name || 'Uncategorized'}
              {recipe.is_family && <span className="recipe-card-family"> · Family</span>}
            </div>
            {recipe.cook_count > 0 && recipe.last_cooked_on && (
              <div className="recipe-card-cooked">
                Cooked {recipe.cook_count === 1 ? 'once' : `${recipe.cook_count}×`} · last {formatDay(recipe.last_cooked_on)}
              </div>
            )}
            {!recipe.cook_count && recipe.made_before_count > 0 && (
              <div className="recipe-card-cooked">Made before</div>
            )}
            {recipe.rating_count > 0 && (
              <div className="recipe-card-rating" aria-label={`Average rating ${Number(recipe.rating_avg).toFixed(1)} out of 5 from ${recipe.rating_count} ${recipe.rating_count === 1 ? 'rating' : 'ratings'}`}>
                <span aria-hidden="true">★ {Number(recipe.rating_avg).toFixed(1)}</span>
                <span className="recipe-card-rating-count" aria-hidden="true"> ({recipe.rating_count})</span>
              </div>
            )}
          </CardShell>
        </li>
      ))}
    </ul>
  );
}

function CardShell({ recipe, onSelectRecipe, selected, onToggleSelected, isSelectable, children }) {
  if (selected && isSelectable && !isSelectable(recipe)) {
    return (
      <div className="recipe-card recipe-card-unselectable" title="Only the person who added this recipe can move it">
        {children}
      </div>
    );
  }
  if (!selected) {
    return (
      <button type="button" className="recipe-card" data-recipe-id={recipe.id} onClick={() => onSelectRecipe(recipe)}>
        {children}
      </button>
    );
  }
  const checked = selected.has(recipe.id);
  return (
    <label className={`recipe-card recipe-card-selectable ${checked ? 'recipe-card-checked' : ''}`}>
      <input
        type="checkbox"
        className="recipe-card-check"
        checked={checked}
        onChange={() => onToggleSelected(recipe.id)}
        aria-label={`Select ${recipe.title}`}
      />
      {children}
    </label>
  );
}

export default RecipeGrid;
