import React, { useContext, useState } from 'react';
import axios from 'axios';
import { AuthContext } from './AuthGate';
import { serverMessage } from '../utils/errors';

// Local-timezone YYYY-MM-DD (toISOString would give the UTC date, which can
// be tomorrow/yesterday in the evening).
export function todayLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function CookLogForm({ recipe, onSaved, onCancel }) {
  const [cookedOn, setCookedOn] = useState(todayLocal());
  const { user } = useContext(AuthContext);
  // Blank means "me" (the server fills in the signed-in username). Not remembered
  // between visits, so a shared device never shows the previous person's name.
  const [cookedBy, setCookedBy] = useState('');
  const [review, setReview] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await axios.post(`/api/recipes/${recipe.id}/cooks`, {
        cooked_on: cookedOn,
        review,
        cooked_by: cookedBy,
      });
      onSaved();
    } catch (err) {
      setError(serverMessage(err, 'Failed to save'));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="recipe-detail">
      <h2>Cooked: {recipe.title}</h2>

      {error && <div className="error-message">{error}</div>}

      <div className="form-row">
        <div className="form-group">
          <label>Date Cooked *</label>
          <input
            type="date"
            value={cookedOn}
            max={todayLocal()}
            onChange={(e) => setCookedOn(e.target.value)}
            required
          />
        </div>
        <div className="form-group">
          <label>Cooked By</label>
          <input
            type="text"
            value={cookedBy}
            onChange={(e) => setCookedBy(e.target.value)}
            placeholder={user?.username || 'Your name'}
          />
          <p className="auth-hint">Leave blank to log it as you.</p>
        </div>
      </div>

      <div className="form-group">
        <label>Review (optional)</label>
        <textarea
          value={review}
          onChange={(e) => setReview(e.target.value)}
          placeholder="How did it turn out? Any changes you made?"
          rows={6}
          autoFocus
        />
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>Save</button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default CookLogForm;
