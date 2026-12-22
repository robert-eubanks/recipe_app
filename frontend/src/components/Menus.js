import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';

const count = (n) => `${n} ${n === 1 ? 'recipe' : 'recipes'}`;

// Named menus ("Thanksgiving"): yours, and the ones family members have shared.
// A new menu is private; its owner can share it with the family from its page.
function Menus({ onOpenMenu, onOpenRunningMenu, runningCount }) {
  const [menus, setMenus] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    axios.get('/api/menus')
      .then((res) => { if (live) setMenus(res.data); })
      .catch((err) => { if (live) setError(describeError(err, "Couldn't load your menus")); });
    return () => { live = false; };
  }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await axios.post('/api/menus', { name, shared });
      onOpenMenu(res.data.menu.id);
    } catch (err) {
      setError(describeError(err, "Couldn't make that menu"));
      setSaving(false);
    }
  };

  return (
    <section className="menus">
      <div className="browse-header">
        <h2 className="browse-heading">Saved menus</h2>
      </div>
      {error && <div className="error-message" role="alert">{error}</div>}

      <ul className="menus-list">
        <li>
          <button type="button" className="menus-entry" onClick={onOpenRunningMenu}>
            <span className="menus-name">This week</span>
            <span className="menus-meta">what you plan to cook · {count(runningCount)} · private</span>
          </button>
        </li>
        {menus?.mine.map((m) => (
          <li key={m.id}>
            <button type="button" className="menus-entry" onClick={() => onOpenMenu(m.id)}>
              <span className="menus-name">{m.name}</span>
              <span className="menus-meta">{count(m.recipe_count)} · {m.shared ? 'shared with family' : 'private'}</span>
            </button>
          </li>
        ))}
      </ul>

      <form className="menus-new" onSubmit={create}>
        <label htmlFor="new-menu-name" className="menus-new-label">New menu</label>
        <input
          id="new-menu-name"
          type="text"
          maxLength={100}
          placeholder="e.g. Thanksgiving"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label className="menus-share">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with family
        </label>
        <button type="submit" className="btn btn-primary" disabled={!name.trim() || saving}>
          {saving ? 'Making…' : 'Make menu'}
        </button>
      </form>

      {menus && menus.shared.length > 0 && (
        <>
          <h3 className="menus-heading">Shared by family</h3>
          <ul className="menus-list">
            {menus.shared.map((m) => (
              <li key={m.id}>
                <button type="button" className="menus-entry" onClick={() => onOpenMenu(m.id)}>
                  <span className="menus-name">{m.name}</span>
                  <span className="menus-meta">by {m.owner} · {count(m.recipe_count)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default Menus;
