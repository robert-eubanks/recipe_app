import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';

const OWN_ITEMS = 'Other items';

// Groups items under the recipe they came from, in the order each recipe was
// first added; your own items come last.
function groupItems(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.recipe_title || OWN_ITEMS;
    if (!groups.has(key)) groups.set(key, { title: key, recipeId: item.recipe_id, items: [] });
    groups.get(key).items.push(item);
  }
  const list = [...groups.values()];
  return [...list.filter((g) => g.title !== OWN_ITEMS), ...list.filter((g) => g.title === OWN_ITEMS)];
}

function ShoppingItem({ item, onChange, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);

  const save = async () => {
    const text = draft.trim();
    setEditing(false);
    if (!text || text === item.text) { setDraft(item.text); return; }
    if (!(await onChange(item.id, { text }))) setDraft(item.text);
  };

  return (
    <li className={`shopping-item ${item.checked ? 'checked' : ''}`}>
      <input
        type="checkbox"
        checked={item.checked}
        onChange={() => onChange(item.id, { checked: !item.checked })}
        aria-label={`Got ${item.text}`}
      />
      {editing ? (
        <input
          type="text"
          className="shopping-item-edit"
          value={draft}
          aria-label="Edit item"
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.target.blur();
            if (e.key === 'Escape') { setDraft(item.text); setEditing(false); }
          }}
        />
      ) : (
        <button type="button" className="shopping-item-text" title="Click to change" onClick={() => { setDraft(item.text); setEditing(true); }}>
          {item.text}
        </button>
      )}
      <button type="button" className="shopping-item-remove" onClick={() => onRemove(item.id)} aria-label={`Remove ${item.text}`}>✕</button>
    </li>
  );
}

// Your own shopping list: lines from recipes (grouped by recipe) and anything
// you type. Click a line to change it, tick it off in the store, then clear.
function ShoppingList({ onSelectRecipe }) {
  const [items, setItems] = useState(null);
  const [newItem, setNewItem] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    axios.get('/api/shopping')
      .then((res) => setItems(res.data.items))
      .catch((err) => setError(describeError(err, "Couldn't load your shopping list")));
  }, []);

  const fail = (err, message) => {
    setError(describeError(err, message));
    console.error(err);
  };

  const addItem = async (e) => {
    e.preventDefault();
    const text = newItem.trim();
    if (!text) return;
    try {
      const res = await axios.post('/api/shopping/items', { items: [{ text }] });
      setItems(res.data.items);
      setNewItem('');
      setError(null);
    } catch (err) { fail(err, "Couldn't add that"); }
  };

  const changeItem = async (id, changes) => {
    try {
      const res = await axios.patch(`/api/shopping/items/${id}`, changes);
      setItems((prev) => prev.map((i) => (i.id === id ? res.data : i)));
      setError(null);
      return true;
    } catch (err) { fail(err, "Couldn't save that change"); return false; }
  };

  const removeItem = async (id) => {
    try {
      await axios.delete(`/api/shopping/items/${id}`);
      setItems((prev) => prev.filter((i) => i.id !== id));
      setError(null);
    } catch (err) { fail(err, "Couldn't remove that"); }
  };

  const clear = async (all) => {
    if (all && !window.confirm('Clear your whole shopping list?')) return;
    try {
      const res = await axios.delete('/api/shopping/items', { params: all ? { all: 1 } : {} });
      setItems(res.data.items);
      setError(null);
    } catch (err) { fail(err, "Couldn't clear the list"); }
  };

  if (!items) return error ? <div className="error-message">{error}</div> : <div className="loading">Loading...</div>;

  const checkedCount = items.filter((i) => i.checked).length;

  return (
    <section className="shopping-list">
      <div className="browse-header">
        <h2 className="browse-heading">Shopping list{items.length > 0 && ` (${items.length - checkedCount} to get)`}</h2>
        {items.length > 0 && (
          <div className="browse-controls shopping-list-actions">
            <button type="button" className="btn btn-secondary" onClick={() => clear(false)} disabled={checkedCount === 0}>
              Clear checked{checkedCount > 0 && ` (${checkedCount})`}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => clear(true)}>Clear all</button>
            <button type="button" className="btn btn-secondary" onClick={() => window.print()}>Print</button>
          </div>
        )}
      </div>

      <form className="shopping-add" onSubmit={addItem}>
        <input
          type="text"
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          placeholder="Add an item, like paper towels"
          aria-label="New item"
          maxLength={500}
        />
        <button type="submit" className="btn btn-primary" disabled={!newItem.trim()}>Add</button>
      </form>

      {error && <div className="error-message" role="alert">{error}</div>}

      {items.length === 0 ? (
        <p className="recipe-grid-empty">
          Your shopping list is empty. Open a recipe and choose "Add to shopping list", or add items above.
        </p>
      ) : (
        groupItems(items).map((group) => (
          <div key={group.title} className="shopping-group">
            <h3>
              {group.recipeId ? (
                <button type="button" className="link-button" onClick={() => onSelectRecipe({ id: group.recipeId })}>{group.title}</button>
              ) : group.title}
            </h3>
            <ul className="shopping-items">
              {group.items.map((item) => (
                <ShoppingItem key={item.id} item={item} onChange={changeItem} onRemove={removeItem} />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

export default ShoppingList;
