import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';
import { formatDay } from '../utils/dates';

const PAGE_SIZE = 5;

const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// "You've cooked this 4 times · last on October 12, 2026" and who else has.
function CookSummary({ summary }) {
  if (!summary) return null;
  const madeBefore = summary.made_before || [];
  if (summary.total === 0 && madeBefore.length === 0) return null;
  return (
    <div className="cook-history-summary">
      {summary.my_count > 0 && summary.my_last_cooked_on && (
        <p>You've cooked this {times(summary.my_count)} · last on {formatDay(summary.my_last_cooked_on)}</p>
      )}
      {summary.total > 0 && (
        <p>
          Cooked by:{' '}
          {summary.cooked_by.map((p) => `${p.is_me ? 'you' : p.name} (${p.count})`).join(', ')}
        </p>
      )}
      {madeBefore.length > 0 && (
        <p className="cook-history-made-before">
          Made before (no date): {madeBefore.map((p) => (p.is_me ? 'you' : p.name)).join(', ')}
        </p>
      )}
    </div>
  );
}

// `refreshKey` changes when a cook is logged or changed elsewhere, reloading from page 1.
function CookHistory({ recipeId, refreshKey, onChange, summary }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (p) => {
    try {
      const res = await axios.get(`/api/recipes/${recipeId}/cooks`, { params: { page: p, limit: PAGE_SIZE } });
      setData(res.data);
    } catch (err) {
      console.error('Failed to load cook history', err);
      setError(describeError(err, "Couldn't load cooking history"));
    }
  }, [recipeId]);

  // A cook logged elsewhere: back to the newest entries, and drop any half-written note.
  useEffect(() => {
    setPage(1);
    setEditingId(null);
  }, [refreshKey]);
  useEffect(() => { load(page); }, [load, page, refreshKey]);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this entry?')) return;
    try {
      await axios.delete(`/api/cooks/${id}`);
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't delete entry"));
      return;
    }
    if (onChange) onChange();
    // Step back a page if that was the last entry on this one
    if (data.entries.length === 1 && page > 1) setPage(page - 1);
    else load(page);
  };

  const startNote = (entry) => {
    setEditingId(entry.id);
    setNoteDraft(entry.review || '');
  };

  const saveNote = async () => {
    setSaving(true);
    try {
      await axios.patch(`/api/cooks/${editingId}`, { review: noteDraft });
      setError(null);
      setEditingId(null);
      await load(page);
      if (onChange) onChange();
    } catch (err) {
      setError(describeError(err, "Couldn't save the note"));
    } finally {
      setSaving(false);
    }
  };

  // Never cooked with a date: only a "Made before" line, if anyone has marked it.
  if (!data || data.total === 0) {
    if (summary?.made_before?.length > 0) {
      return (
        <section className="cook-history">
          <h2 className="recipe-display-section-header">Cooking History</h2>
          <CookSummary summary={summary} />
        </section>
      );
    }
    return error ? <div className="error-message">{error}</div> : null;
  }

  return (
    <section className="cook-history">
      <h2 className="recipe-display-section-header">Cooking History</h2>
      <CookSummary summary={summary} />
      {error && <div className="error-message">{error}</div>}
      <ul className="cook-history-list">
        {data.entries.map((entry) => (
          <li key={entry.id} className="cook-history-item">
            <div className="cook-history-head">
              <strong>{formatDay(entry.cooked_on)}</strong>
              {entry.cooked_by && <span className="cook-history-by"> — {entry.cooked_by}</span>}
              {entry.can_delete && editingId !== entry.id && (
                <button type="button" className="cook-history-note-link" onClick={() => startNote(entry)}>
                  {entry.review ? 'Edit note' : 'Add a note'}
                </button>
              )}
              {entry.can_delete && (
                <button type="button" className="cook-history-delete" onClick={() => handleDelete(entry.id)} title="Delete entry">✕</button>
              )}
            </div>
            {editingId === entry.id ? (
              <div className="cook-history-note-form">
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="How did it turn out? Any changes you made?"
                  rows={3}
                  autoFocus
                />
                <button type="button" className="btn btn-primary" onClick={saveNote} disabled={saving}>Save note</button>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingId(null)} disabled={saving}>Cancel</button>
              </div>
            ) : (
              entry.review && <p className="cook-history-review">{entry.review}</p>
            )}
          </li>
        ))}
      </ul>
      {data.pages > 1 && (
        <div className="cook-history-pager">
          <button className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Newer</button>
          <span>Page {page} of {data.pages}</span>
          <button className="btn btn-secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Older ›</button>
        </div>
      )}
    </section>
  );
}

export default CookHistory;
