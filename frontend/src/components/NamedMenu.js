import React, { useEffect, useState } from 'react';
import axios from 'axios';
import AddToShoppingList from './AddToShoppingList';
import { describeError } from '../utils/errors';
import { usePageTitle } from '../hooks/usePageTitle';

// One named menu. Its owner can rename it, share it with the family or stop,
// take recipes off, and delete it. Anyone who can see it can open its recipes
// and copy their ingredients to their own shopping list.
// `allRecipes` is the app's full list, which carries the ingredients.
function NamedMenu({ menuId, allRecipes, onSelectRecipe, onOpenShoppingList, onDeleted }) {
  const [data, setData] = useState(null); // { menu, recipes }
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState(null);
  const [renaming, setRenaming] = useState(null); // the name being typed, or null
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState(null);
  usePageTitle(data?.menu.name);

  useEffect(() => {
    let live = true;
    setData(null);
    setMissing(false);
    axios.get(`/api/menus/${menuId}`)
      .then((res) => { if (live) setData(res.data); })
      .catch((err) => {
        if (!live) return;
        if (err.response?.status === 404) setMissing(true);
        else setError(describeError(err, "Couldn't load this menu"));
      });
    return () => { live = false; };
  }, [menuId]);

  if (missing) return <p className="recipe-grid-empty">That menu could not be found. It may have been deleted, or it isn't shared.</p>;
  if (!data) return error ? <div className="error-message" role="alert">{error}</div> : null;

  const { menu } = data;
  const byId = new Map(allRecipes.map((r) => [r.id, r]));
  const recipes = data.recipes.map((r) => byId.get(r.id) || r);
  const list = { label: menu.name, ids: recipes.map((r) => r.id) };

  const change = async (request, fallback) => {
    setError(null);
    try {
      const res = await request();
      return res;
    } catch (err) {
      setError(describeError(err, fallback));
      return null;
    }
  };

  const saveName = async (e) => {
    e.preventDefault();
    const res = await change(() => axios.patch(`/api/menus/${menu.id}`, { name: renaming }), "Couldn't rename this menu");
    if (res) {
      setData((prev) => ({ ...prev, menu: res.data.menu }));
      setRenaming(null);
    }
  };

  const toggleShared = async () => {
    const res = await change(() => axios.patch(`/api/menus/${menu.id}`, { shared: !menu.shared }), "Couldn't change who can see this menu");
    if (res) setData((prev) => ({ ...prev, menu: res.data.menu }));
  };

  const remove = async (recipe) => {
    const res = await change(() => axios.put(`/api/menus/${menu.id}/recipes/${recipe.id}`, { on_menu: false }), "Couldn't take that recipe off");
    if (res) setData((prev) => ({ menu: res.data.menu, recipes: prev.recipes.filter((r) => r.id !== recipe.id) }));
  };

  const deleteMenu = async () => {
    if (!window.confirm(`Delete the menu "${menu.name}"? The recipes themselves are not deleted.`)) return;
    const res = await change(() => axios.delete(`/api/menus/${menu.id}`), "Couldn't delete this menu");
    if (res) onDeleted();
  };

  return (
    <section className="my-menu named-menu">
      <div className="browse-header">
        {renaming === null ? (
          <h2 className="browse-heading">{menu.name} ({recipes.length})</h2>
        ) : (
          <form className="named-menu-rename" onSubmit={saveName}>
            <input
              type="text"
              aria-label="Menu name"
              maxLength={100}
              value={renaming}
              onChange={(e) => setRenaming(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary" disabled={!renaming.trim()}>Save</button>
            <button type="button" className="btn btn-secondary" onClick={() => setRenaming(null)}>Cancel</button>
          </form>
        )}
        {recipes.length > 0 && !picking && (
          <div className="browse-controls">
            <button type="button" className="btn btn-primary" onClick={() => { setAdded(null); setPicking(true); }}>
              Add all to shopping list
            </button>
          </div>
        )}
      </div>

      <p className="named-menu-about">
        {menu.is_mine ? (
          <>
            {menu.shared ? 'Shared with family: everyone can see it; only you can change it.' : 'Private: only you can see it.'}{' '}
            <button type="button" className="link-button" onClick={toggleShared}>
              {menu.shared ? 'Stop sharing' : 'Share with family'}
            </button>
            {renaming === null && (
              <>
                {' · '}
                <button type="button" className="link-button" onClick={() => setRenaming(menu.name)}>Rename</button>
              </>
            )}
            {' · '}
            <button type="button" className="link-button named-menu-delete" onClick={deleteMenu}>Delete menu</button>
          </>
        ) : (
          <>Shared by {menu.owner}. Only they can change it.</>
        )}
      </p>

      {error && <div className="error-message" role="alert">{error}</div>}

      {added !== null && (
        <p className="shopping-added" role="status">
          Added {added} {added === 1 ? 'item' : 'items'} to your shopping list.{' '}
          <button type="button" className="link-button" onClick={onOpenShoppingList}>View list</button>
        </p>
      )}

      {picking && (
        <AddToShoppingList
          recipes={recipes}
          onAdded={(n) => { setPicking(false); setAdded(n); }}
          onCancel={() => setPicking(false)}
        />
      )}

      {recipes.length === 0 ? (
        <p className="recipe-grid-empty">
          {menu.is_mine ? 'Nothing on this menu yet. Open a recipe and choose "Add to saved menu…" to add it here.' : 'Nothing on this menu yet.'}
        </p>
      ) : (
        <ul className="my-menu-list">
          {recipes.map((r) => (
            <li key={r.id}>
              <button type="button" className="my-menu-recipe" onClick={() => onSelectRecipe(r, list)}>
                {r.image_path ? <img src={r.image_path} alt="" loading="lazy" /> : <span className="my-menu-placeholder" aria-hidden="true" />}
                <span className="my-menu-title">{r.title}</span>
                <span className="my-menu-category">{r.category_name || 'Uncategorized'}</span>
              </button>
              {menu.is_mine && (
                <button type="button" className="btn btn-secondary my-menu-remove" onClick={() => remove(r)} aria-label={`Take ${r.title} off ${menu.name}`}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default NamedMenu;
