import React from 'react';
import { groupByLetter, groupByCategory } from '../utils/indexing';

// An index of every recipe, listed two ways: by name (A-Z, with letter
// headings), and by category (category names A-Z, recipes A-Z inside each).
// Recipes with the same name are each listed; nothing is merged.
function RecipeIndex({ recipes, categories, onSelectRecipe }) {
  if (recipes.length === 0) return <div className="recipe-grid-empty">No recipes yet</div>;

  const byLetter = groupByLetter(recipes);
  const byCategory = groupByCategory(recipes, categories);

  const entry = (recipe, showCategory) => (
    <li key={recipe.id}>
      <button type="button" className="index-entry" onClick={() => onSelectRecipe(recipe)}>
        <span className="index-entry-title">{recipe.title}</span>
        {showCategory && <span className="index-entry-category">{recipe.category_name || 'No category'}</span>}
      </button>
    </li>
  );

  return (
    <div className="recipe-index">
      <nav className="index-letters" aria-label="Jump to letter">
        {byLetter.map(({ letter }) => (
          <a key={letter} href={`#index-letter-${letter === '#' ? 'other' : letter}`}>{letter}</a>
        ))}
      </nav>

      <section aria-labelledby="index-by-name">
        <h3 id="index-by-name" className="index-section-heading">By name ({recipes.length})</h3>
        {byLetter.map(({ letter, recipes: items }) => (
          <div key={letter} className="index-group" id={`index-letter-${letter === '#' ? 'other' : letter}`}>
            <h4 className="index-group-heading">{letter}</h4>
            <ul className="index-list">{items.map((r) => entry(r, true))}</ul>
          </div>
        ))}
      </section>

      <section aria-labelledby="index-by-category">
        <h3 id="index-by-category" className="index-section-heading">By category</h3>
        {byCategory.map((group) => (
          <div key={group.id} className="index-group">
            <h4 className="index-group-heading">{group.name} <span className="index-count">({group.recipes.length})</span></h4>
            <ul className="index-list">{group.recipes.map((r) => entry(r, false))}</ul>
          </div>
        ))}
      </section>
    </div>
  );
}

export default RecipeIndex;
