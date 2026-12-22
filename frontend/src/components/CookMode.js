import React, { useEffect, useRef } from 'react';
import { groupBySections } from '../layouts/DefaultRecipeLayout';
import { useWakeLock } from '../hooks/useWakeLock';

// The recipe on its own, in large text, for following at the counter: tick off
// ingredients and steps, with the screen kept on. `done` is a Set of ticked
// keys, held by the recipe page so closing this by accident loses nothing.
function CookMode({ recipe, done, onToggle, onClose }) {
  const dialogRef = useRef(null);
  const awake = useWakeLock();

  // A modal <dialog> keeps the keyboard inside and hides the page behind it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => { if (dialog.close) dialog.close(); };
  }, []);

  const row = (key, text, label) => (
    <li key={key}>
      <label className={`cook-mode-row ${done.has(key) ? 'done' : ''}`}>
        <input type="checkbox" checked={done.has(key)} onChange={() => onToggle(key)} />
        <span>{label && <strong className="cook-mode-step">{label}</strong>}{text}</span>
      </label>
    </li>
  );

  const list = (items, kind) => groupBySections(items).map((group, i) => (
    <div key={i}>
      {group.section && <h4>{group.section}</h4>}
      <ul>
        {group.items.map((item, n) => row(`${kind}-${item.id}`, item.text, kind === 'step' ? `Step ${n + 1}` : null))}
      </ul>
    </div>
  ));

  return (
    <dialog
      ref={dialogRef}
      className="cook-mode"
      aria-labelledby="cook-mode-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="cook-mode-bar">
        <h2 id="cook-mode-title">{recipe.title}</h2>
        <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
      </div>
      <p className="cook-mode-status" role="status">
        {awake ? 'Your screen will stay on.' : "Your screen may turn off: this browser isn't keeping it on."}
      </p>
      <div className="cook-mode-columns">
        <section>
          <h3>Ingredients</h3>
          {recipe.servings && <p className="cook-mode-yield">Yield: {recipe.servings}</p>}
          {list(recipe.ingredients, 'ingredient')}
        </section>
        <section>
          <h3>Steps</h3>
          {list(recipe.instructions, 'step')}
          {recipe.tips && <><h3>Tips</h3><p className="cook-mode-tips">{recipe.tips}</p></>}
        </section>
      </div>
    </dialog>
  );
}

export default CookMode;
