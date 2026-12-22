import React, { useState } from 'react';
import AddToShoppingList from './AddToShoppingList';

// The recipes on your menu, A-Z.
export const menuRecipes = (recipes) =>
  recipes.filter((r) => r.on_my_menu).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));

// "This week", your running menu: the recipes you plan to cook, private to you. Everything
// on it can go to your shopping list in one step.
function MyMenu({ recipes, onSelectRecipe, onRemove, onClear, onOpenShoppingList }) {
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState(null);
  const menu = menuRecipes(recipes);

  const clear = () => {
    if (window.confirm('Take every recipe off this week?')) onClear();
  };

  return (
    <section className="my-menu">
      <div className="browse-header">
        <h2 className="browse-heading">This week ({menu.length})</h2>
        {menu.length > 0 && !picking && (
          <div className="browse-controls">
            <button type="button" className="btn btn-primary" onClick={() => { setAdded(null); setPicking(true); }}>
              Add all to shopping list
            </button>
            <button type="button" className="btn btn-secondary" onClick={clear}>Clear this week</button>
          </div>
        )}
      </div>

      {added !== null && (
        <p className="shopping-added" role="status">
          Added {added} {added === 1 ? 'item' : 'items'} to your shopping list.{' '}
          <button type="button" className="link-button" onClick={onOpenShoppingList}>View list</button>
        </p>
      )}

      {picking && (
        <AddToShoppingList
          recipes={menu}
          onAdded={(n) => { setPicking(false); setAdded(n); }}
          onCancel={() => setPicking(false)}
        />
      )}

      {menu.length === 0 ? (
        <p className="recipe-grid-empty">
          Nothing planned yet. Open a recipe and choose "Add to this week" to plan what you'll cook.
        </p>
      ) : (
        <ul className="my-menu-list">
          {menu.map((r) => (
            <li key={r.id}>
              <button type="button" className="my-menu-recipe" onClick={() => onSelectRecipe(r)}>
                {r.image_path ? <img src={r.image_path} alt="" loading="lazy" /> : <span className="my-menu-placeholder" aria-hidden="true" />}
                <span className="my-menu-title">{r.title}</span>
                <span className="my-menu-category">{r.category_name || 'Uncategorized'}</span>
              </button>
              <button type="button" className="btn btn-secondary my-menu-remove" onClick={() => onRemove(r.id)} aria-label={`Take ${r.title} off this week`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default MyMenu;
