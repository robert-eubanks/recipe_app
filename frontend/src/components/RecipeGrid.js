import React from 'react';

// Card grid: photo (or a "Food" placeholder until a default image exists),
// title, and category.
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
          </button>
        </li>
      ))}
    </ul>
  );
}

export default RecipeGrid;
