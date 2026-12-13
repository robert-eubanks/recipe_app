import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';

// On a recipe: tick which of your named menus it is on, or start a new menu
// with it. (Your running menu has its own "Add to menu" button.)
function MenuPicker({ recipe, onClose, onOpenMenus }) {
  const [menus, setMenus] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // id of the menu being changed
  const [name, setName] = useState('');

  useEffect(() => {
    let live = true;
    axios.get(`/api/menus?recipe_id=${recipe.id}`)
      .then((res) => { if (live) setMenus(res.data.mine); })
      .catch((err) => { if (live) setError(describeError(err, "Couldn't load your menus")); });
    return () => { live = false; };
  }, [recipe.id]);

  const put = async (menuId, onMenu) => {
    const res = await axios.put(`/api/menus/${menuId}/recipes/${recipe.id}`, { on_menu: onMenu });
    const menu = { ...res.data.menu, has_recipe: onMenu };
    setMenus((prev) => {
      const others = prev.filter((m) => m.id !== menuId);
      return [...others, menu].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id - b.id);
    });
  };

  const toggle = async (menu) => {
    setBusy(menu.id);
    setError(null);
    try {
      await put(menu.id, !menu.has_recipe);
    } catch (err) {
      setError(describeError(err, "Couldn't change that menu"));
    } finally {
      setBusy(null);
    }
  };

  const create = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy('new');
    setError(null);
    try {
      const res = await axios.post('/api/menus', { name });
      setMenus((prev) => [...prev, { ...res.data.menu, has_recipe: false }]);
      await put(res.data.menu.id, true);
      setName('');
    } catch (err) {
      setError(describeError(err, "Couldn't make that menu"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="menu-picker" role="group" aria-label={`Menus for ${recipe.title}`}>
      <div className="menu-picker-header">
        <strong>Put on a menu</strong>
        <button type="button" className="link-button" onClick={onClose}>Done</button>
      </div>
      {error && <div className="error-message" role="alert">{error}</div>}
      {menus && menus.length === 0 && <p className="menu-picker-empty">You have no named menus yet. Start one below.</p>}
      {menus && menus.length > 0 && (
        <ul className="menu-picker-list">
          {menus.map((m) => (
            <li key={m.id}>
              <label>
                <input type="checkbox" checked={!!m.has_recipe} disabled={busy !== null} onChange={() => toggle(m)} />
                {' '}{m.name}
                <span className="menu-picker-meta"> ({m.recipe_count}{m.shared ? ', shared' : ''})</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <form className="menu-picker-new" onSubmit={create}>
        <input
          type="text"
          aria-label="New menu name"
          placeholder="New menu, e.g. Thanksgiving"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary" disabled={!name.trim() || busy !== null}>Add to new menu</button>
      </form>
      {onOpenMenus && (
        <button type="button" className="link-button menu-picker-all" onClick={onOpenMenus}>See all menus</button>
      )}
    </div>
  );
}

export default MenuPicker;
