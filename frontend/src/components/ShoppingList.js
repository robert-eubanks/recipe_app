import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';
import { combineItems } from '../utils/combineItems';

const OWN_ITEMS = 'Other items';
const VIEW_KEY = 'shopping-list-view';
const VIEWS = { item: 'By item', recipe: 'By recipe' };
const UNDO_MS = 8000;
const MAX_UNDO = 500; // the most items the server takes at once

function readView() {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    return VIEWS[saved] ? saved : 'item';
  } catch {
    return 'item';
  }
}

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

// One line to tick off. It stands for one saved item, or several combined ones;
// only a single item's text can be changed here.
function ShoppingRow({ row, showRecipes, onTick, onEdit, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.text);
  const single = row.items.length === 1;
  const recipes = [...new Set(row.items.map((i) => i.recipe_title).filter(Boolean))];

  const save = async () => {
    const text = draft.trim();
    setEditing(false);
    if (!text || text === row.text) return;
    await onEdit(row.items[0].id, text);
  };

  return (
    <li className={`shopping-item ${row.checked ? 'checked' : ''}`}>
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
            if (e.key === 'Escape') { setDraft(row.text); setEditing(false); }
          }}
        />
      ) : (
        <label className="shopping-item-label">
          <input type="checkbox" checked={row.checked} onChange={() => onTick(row)} aria-label={`Got ${row.text}`} />
          <span>
            <span className="shopping-item-text">{row.text}</span>
            {showRecipes && recipes.length > 0 && <span className="shopping-item-recipes">{recipes.join(', ')}</span>}
          </span>
        </label>
      )}
      {single && !editing && (
        <button type="button" className="shopping-item-button" onClick={() => { setDraft(row.text); setEditing(true); }} aria-label={`Edit ${row.text}`} title="Edit">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5l3 3L8 19z" /></svg>
        </button>
      )}
      <button type="button" className="shopping-item-button shopping-item-remove" onClick={() => onRemove(row)} aria-label={`Remove ${row.text}`} title="Remove">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </li>
  );
}

// Your own shopping list: lines from recipes and anything you type. "By item"
// adds up lines for the same thing; "By recipe" shows each line as it was added.
function ShoppingList({ onSelectRecipe }) {
  const [items, setItems] = useState(null);
  const [view, setView] = useState(readView);
  const [newItem, setNewItem] = useState('');
  const [error, setError] = useState(null);
  const [removed, setRemoved] = useState(null); // { items, text }: can still be undone

  useEffect(() => {
    axios.get('/api/shopping')
      .then((res) => setItems(res.data.items))
      .catch((err) => setError(describeError(err, "Couldn't load your shopping list")));
  }, []);

  useEffect(() => {
    if (!removed) return undefined;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);

  const changeView = (value) => {
    setView(value);
    try { localStorage.setItem(VIEW_KEY, value); } catch { /* storage unavailable: just this visit */ }
  };

  const fail = (err, message) => {
    setError(describeError(err, message));
    console.error(err);
  };

  const offerUndo = (gone, text) => setRemoved(gone.length > 0 && gone.length <= MAX_UNDO ? { items: gone, text } : null);

  // Runs one request per item. What worked is kept even if another failed, so
  // the list always shows what was really saved.
  const forEachItem = async (list, request, message) => {
    const results = await Promise.allSettled(list.map(request));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) fail(failed.reason, message);
    else setError(null);
    return list.map((item, i) => ({ item, result: results[i] })).filter((r) => r.result.status === 'fulfilled');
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

  const applyChanges = (done) => {
    const updated = new Map(done.map(({ item, result }) => [item.id, result.value.data]));
    setItems((prev) => prev.map((i) => updated.get(i.id) || i));
  };

  const tick = async (row) => applyChanges(await forEachItem(
    row.items, (item) => axios.patch(`/api/shopping/items/${item.id}`, { checked: !row.checked }), "Couldn't save that change"));

  const edit = async (id, text) => applyChanges(await forEachItem(
    [{ id }], () => axios.patch(`/api/shopping/items/${id}`, { text }), "Couldn't save that change"));

  const remove = async (row) => {
    const done = await forEachItem(row.items, (item) => axios.delete(`/api/shopping/items/${item.id}`), "Couldn't remove that");
    const gone = new Set(done.map(({ item }) => item.id));
    if (gone.size === 0) return;
    setItems((prev) => prev.filter((i) => !gone.has(i.id)));
    offerUndo(row.items.filter((i) => gone.has(i.id)), row.text);
  };

  const clear = async (all) => {
    if (all && !window.confirm('Clear your whole shopping list?')) return;
    try {
      const res = await axios.delete('/api/shopping/items', { params: all ? { all: 1 } : {} });
      const left = new Set(res.data.items.map((i) => i.id));
      const gone = items.filter((i) => !left.has(i.id));
      setItems(res.data.items);
      setError(null);
      offerUndo(gone, gone.length === 1 ? gone[0].text : `${gone.length} items`);
    } catch (err) { fail(err, "Couldn't clear the list"); }
  };

  const undo = async () => {
    const back = removed.items.map(({ text, checked, recipe_id }) => ({ text, checked, recipe_id }));
    setRemoved(null);
    try {
      const res = await axios.post('/api/shopping/items', { items: back });
      setItems(res.data.items);
      setError(null);
    } catch (err) {
      setRemoved(removed); // so it can be tried again
      fail(err, "Couldn't put that back");
    }
  };

  if (!items) return error ? <div className="error-message">{error}</div> : <div className="loading">Loading...</div>;

  const checkedCount = items.filter((i) => i.checked).length;
  const byItem = view === 'item';
  const rows = byItem ? combineItems(items) : items.map((i) => ({ key: i.id, text: i.text, checked: i.checked, items: [i] }));
  const toGet = rows.filter((r) => !r.checked).length;
  const renderRow = (row) => (
    <ShoppingRow key={row.key} row={row} showRecipes={byItem} onTick={tick} onEdit={edit} onRemove={remove} />
  );

  return (
    <section className="shopping-list">
      <div className="browse-header">
        <h2 className="browse-heading">Shopping list{items.length > 0 && ` (${toGet} to get)`}</h2>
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

      {items.length > 0 && (
        <div className="cooked-filter shopping-view" role="group" aria-label="Arrange the list">
          {Object.entries(VIEWS).map(([key, label]) => (
            <button key={key} type="button" className={`cooked-filter-option ${view === key ? 'active' : ''}`} aria-pressed={view === key} onClick={() => changeView(key)}>
              {label}
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <p className="recipe-grid-empty">
          Your shopping list is empty. Open a recipe and choose "Add to shopping list", or add items above.
        </p>
      ) : byItem ? (
        <ul className="shopping-items">{rows.map(renderRow)}</ul>
      ) : (
        groupItems(items).map((group) => (
          <div key={group.title} className="shopping-group">
            <h3>
              {group.recipeId ? (
                <button type="button" className="link-button" onClick={() => onSelectRecipe({ id: group.recipeId })}>{group.title}</button>
              ) : group.title}
            </h3>
            <ul className="shopping-items">
              {rows.filter((r) => group.items.includes(r.items[0])).map(renderRow)}
            </ul>
          </div>
        ))
      )}

      <div role="status">
        {removed && (
          <div className="undo-notice">
            <span>Removed {removed.text}</span>
            <button type="button" onClick={undo}>Undo</button>
          </div>
        )}
      </div>
    </section>
  );
}

export default ShoppingList;
