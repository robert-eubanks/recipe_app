import React, { useState } from 'react';

// Moves several of your recipes into or out of Family at once. "Move to
// Family…" turns the cards into checkboxes; only recipes you can change can be
// ticked. `selected` is a Set of recipe ids, or null when not selecting.
function FamilyBulkBar({ selectable, selected, onStart, onChange, onCancel, onMove, notice }) {
  const [saving, setSaving] = useState(false);

  if (!selected) {
    return (
      <div className="bulk-made-bar">
        <button type="button" className="btn btn-secondary bulk-family-start" onClick={onStart} disabled={selectable.length === 0}>
          Move to Family…
        </button>
        {notice && <span className="bulk-made-notice" role="status">{notice}</span>}
      </div>
    );
  }

  const count = selected.size;
  const allPicked = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const picked = selectable.filter((r) => selected.has(r.id));
  const move = async (isFamily) => {
    setSaving(true);
    try {
      await onMove([...selected], isFamily);
    } finally {
      setSaving(false);
    }
  };
  const n = count === 1 ? '1 recipe' : `${count} recipes`;

  return (
    <div className="bulk-made-bar bulk-made-bar-active" role="region" aria-label="Move recipes to Family">
      <span className="bulk-made-count" aria-live="polite">
        {count === 0 ? 'Tick your family recipes' : `${count} selected`}
      </span>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => onChange(allPicked ? new Set() : new Set(selectable.map((r) => r.id)))}
      >
        {allPicked ? 'Select none' : `Select all ${selectable.length}`}
      </button>
      <button type="button" className="btn btn-primary" onClick={() => move(true)} disabled={count === 0 || saving || picked.every((r) => r.is_family)}>
        {saving ? 'Saving…' : `Move ${n} to Family`}
      </button>
      <button type="button" className="btn btn-secondary" onClick={() => move(false)} disabled={count === 0 || saving || picked.every((r) => !r.is_family)}>
        Take out of Family
      </button>
      <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
        Cancel
      </button>
    </div>
  );
}

export default FamilyBulkBar;
