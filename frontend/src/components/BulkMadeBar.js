import React, { useState } from 'react';

// Marks several recipes "We've made this" at once. "Select…" turns the cards
// in the list into checkboxes; the bar then counts the picks and saves them.
// `selected` is a Set of recipe ids, or null when not selecting.
function BulkMadeBar({ shown, selected, onStart, onChange, onCancel, onMark, notice }) {
  const [saving, setSaving] = useState(false);

  if (!selected) {
    return (
      <div className="bulk-made-bar">
        <button type="button" className="btn btn-secondary bulk-made-start" onClick={onStart} disabled={shown.length === 0}>
          Mark several as made…
        </button>
        {notice && <span className="bulk-made-notice" role="status">{notice}</span>}
      </div>
    );
  }

  const count = selected.size;
  const allPicked = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const mark = async () => {
    setSaving(true);
    try {
      await onMark([...selected]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bulk-made-bar bulk-made-bar-active" role="region" aria-label="Mark several as made">
      <span className="bulk-made-count" aria-live="polite">
        {count === 0 ? 'Tick the recipes you have made' : `${count} selected`}
      </span>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => onChange(allPicked ? new Set() : new Set(shown.map((r) => r.id)))}
      >
        {allPicked ? 'Select none' : `Select all ${shown.length}`}
      </button>
      <button type="button" className="btn btn-primary" onClick={mark} disabled={count === 0 || saving}>
        {saving ? 'Saving…' : `Mark ${count === 1 ? '1 recipe' : `${count} recipes`} "We've made this"`}
      </button>
      <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
        Cancel
      </button>
    </div>
  );
}

export default BulkMadeBar;
