import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';

const PAGE_SIZE = 5;

// "2026-10-27" -> local-date label; parsed by parts to avoid UTC shifting.
function formatCookedOn(value) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

// `refreshKey` changes when a new entry is logged, reloading from page 1.
function CookHistory({ recipeId, refreshKey, onChange }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async (p) => {
    try {
      const res = await axios.get(`/api/recipes/${recipeId}/cooks`, { params: { page: p, limit: PAGE_SIZE } });
      setData(res.data);
    } catch (err) {
      console.error('Failed to load cook history', err);
      setError(describeError(err, "Couldn't load cooking history"));
    }
  }, [recipeId]);

  useEffect(() => { setPage(1); }, [refreshKey]);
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

  if (!data || data.total === 0) return error ? <div className="error-message">{error}</div> : null;

  return (
    <section className="cook-history">
      <h2 className="recipe-display-section-header">Cooking History</h2>
      {error && <div className="error-message">{error}</div>}
      <ul className="cook-history-list">
        {data.entries.map((entry) => (
          <li key={entry.id} className="cook-history-item">
            <div className="cook-history-head">
              <strong>{formatCookedOn(entry.cooked_on)}</strong>
              {entry.cooked_by && <span className="cook-history-by"> — {entry.cooked_by}</span>}
              {entry.can_delete && (
                <button className="cook-history-delete" onClick={() => handleDelete(entry.id)} title="Delete entry">✕</button>
              )}
            </div>
            {entry.review && <p className="cook-history-review">{entry.review}</p>}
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
