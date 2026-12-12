import React from 'react';
import { formatDay } from '../utils/dates';

// Card grid: photo (or a "Food" placeholder until a default image exists),
// title, category, when it was last cooked, and its rating.
function RecipeGrid({ recipes, onSelectRecipe, emptyMessage = 'No recipes found' }) {
  if (recipes.length === 0) {
    return <div className="recipe-grid-empty">{emptyMessage}</div>;
  }

  return (
    <ul className="recipe-grid">
      {recipes.map((recipe) => (
        <li key={recipe.id}>
          <button type="button" className="recipe-card" onClick={() => onSelectRecipe(recipe)}>
            <div className="recipe-card-image">
              {recipe.image_path ? (
                <img src={recipe.image_path} alt="" loading="lazy" />
              ) : (
                <span className="recipe-card-placeholder">Food</span>
              )}
            </div>
            <div className="recipe-card-title">{recipe.title}</div>
            <div className="recipe-card-category">{recipe.category_name || 'Uncategorized'}</div>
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
          </button>
        </li>
      ))}
    </ul>
  );
}

export default RecipeGrid;
