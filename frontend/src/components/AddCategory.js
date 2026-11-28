import React, { useState } from 'react';
import { describeError } from '../utils/errors';

// "+ Add category" control for the sidebar. onAdd(name) should reject on
// failure; the reason is shown here, next to the input.
function AddCategory({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setOpen(false);
    setName('');
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAdd(name.trim());
      close();
    } catch (err) {
      setError(describeError(err, "Couldn't add category"));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="sidebar-link add-category-link" onClick={() => setOpen(true)}>
        + Add category
      </button>
    );
  }

  return (
    <form className="add-category-form" onSubmit={handleSubmit}>
      <input
        type="text"
        aria-label="New category name"
        placeholder="Category name"
        maxLength={50}
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      />
      {error && <div className="error-message" role="alert">{error}</div>}
      <div className="add-category-actions">
        <button type="submit" disabled={saving || !name.trim()}>{saving ? 'Adding…' : 'Add'}</button>
        <button type="button" onClick={close}>Cancel</button>
      </div>
    </form>
  );
}

export default AddCategory;
