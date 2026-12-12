import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';
import { scaleLine, SCALES } from '../utils/scale';

// Picks ingredients from one or more recipes for your shopping list. Every line
// starts ticked; untick what you already have. The scale (½× to 3×) changes the
// amount at the start of each line, shown before anything is added. Lines can
// be edited by hand on the shopping list afterwards.
function AddToShoppingList({ recipes, onAdded, onCancel }) {
  const lines = useMemo(() => recipes.flatMap((recipe) =>
    (recipe.ingredients || [])
      .map((ing, i) => ({ key: `${recipe.id}:${i}`, recipe, text: (ing.text || '').trim(), section: ing.section || null }))
      .filter((line) => line.text)), [recipes]);
  const [unticked, setUnticked] = useState(() => new Set());
  const [factor, setFactor] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const chosen = lines.filter((line) => !unticked.has(line.key));
  const toggle = (key) => setUnticked((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const add = async () => {
    if (saving || chosen.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      await axios.post('/api/shopping/items', {
        items: chosen.map((line) => ({ text: scaleLine(line.text, factor), recipe_id: line.recipe.id })),
      });
      onAdded(chosen.length);
    } catch (err) {
      setError(describeError(err, "Couldn't add to your shopping list"));
      setSaving(false);
    }
  };

  if (lines.length === 0) {
    return (
      <div className="shopping-picker">
        <p>{recipes.length === 1 ? 'This recipe has' : 'These recipes have'} no ingredients to add.</p>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Close</button>
      </div>
    );
  }

  return (
    <div className="shopping-picker" role="group" aria-label="Add to shopping list">
      <div className="shopping-picker-top">
        <div className="shopping-scale" role="group" aria-label="Scale amounts">
          <span>Amounts</span>
          {SCALES.map((s) => (
            <button
              key={s.factor}
              type="button"
              className={`shopping-scale-option ${factor === s.factor ? 'active' : ''}`}
              aria-pressed={factor === s.factor}
              onClick={() => setFactor(s.factor)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="shopping-picker-all">
          <button type="button" className="link-button" onClick={() => setUnticked(new Set())}>All</button>
          {' · '}
          <button type="button" className="link-button" onClick={() => setUnticked(new Set(lines.map((l) => l.key)))}>None</button>
        </div>
      </div>

      {recipes.map((recipe) => {
        const mine = lines.filter((line) => line.recipe.id === recipe.id);
        if (mine.length === 0) return null;
        return (
          <div key={recipe.id} className="shopping-picker-recipe">
            {recipes.length > 1 && <h4>{recipe.title}</h4>}
            <ul>
              {mine.map((line, i) => (
                <React.Fragment key={line.key}>
                  {line.section && line.section !== mine[i - 1]?.section && <li className="shopping-picker-section">{line.section}</li>}
                  <li>
                    <label>
                      <input type="checkbox" checked={!unticked.has(line.key)} onChange={() => toggle(line.key)} />
                      {' '}{scaleLine(line.text, factor)}
                    </label>
                  </li>
                </React.Fragment>
              ))}
            </ul>
          </div>
        );
      })}

      {error && <div className="error-message" role="alert">{error}</div>}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={add} disabled={saving || chosen.length === 0}>
          {saving ? 'Adding…' : `Add ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}`}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </div>
  );
}

export default AddToShoppingList;
