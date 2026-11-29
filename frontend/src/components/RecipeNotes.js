import React, { useState } from 'react';
import { describeError } from '../utils/errors';

// Notes for a recipe, editable in place (no need to enter the full edit form).
// onSave(text) should reject on failure; the reason is shown here and the
// typed text is kept so nothing is lost.
function RecipeNotes({ notes, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    setDraft(notes || '');
    setError(null);
    setEditing(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setEditing(false);
    } catch (err) {
      setError(describeError(err, "Couldn't save note"));
    } finally {
      setSaving(false);
    }
  };

  // Read-only callers (no onSave) just see existing notes, as before.
  if (!onSave) {
    return notes ? (
      <div className="recipe-display-extra">
        <h2 className="recipe-display-section-header">Notes</h2>
        <p className="recipe-display-description recipe-notes-text">{notes}</p>
      </div>
    ) : null;
  }

  return (
    <div className="recipe-display-extra recipe-notes">
      <h2 className="recipe-display-section-header">
        Notes
        {!editing && (
          <button type="button" className="recipe-notes-edit" onClick={startEditing}>
            {notes ? 'Edit' : '+ Add note'}
          </button>
        )}
      </h2>
      {editing ? (
        <form onSubmit={handleSave}>
          <textarea
            className="recipe-notes-input"
            aria-label="Notes"
            rows={4}
            maxLength={10000}
            autoFocus
            placeholder="Tips, variations, or notes"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {error && <div className="error-message" role="alert">{error}</div>}
          <div className="recipe-notes-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save note'}</button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
          </div>
        </form>
      ) : (
        notes && <p className="recipe-display-description recipe-notes-text">{notes}</p>
      )}
    </div>
  );
}

export default RecipeNotes;
