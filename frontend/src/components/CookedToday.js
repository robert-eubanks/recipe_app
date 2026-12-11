import React, { useState } from 'react';
import axios from 'axios';
import { todayLocal, daysAgoLocal, describeDay } from '../utils/dates';
import { describeError } from '../utils/errors';

// One tap logs that you cooked this recipe today. Afterwards a small bar offers
// to undo it, move it to another day, or add a note; none of that is required.
// Tapping again on a day you already logged reopens the bar instead of adding a
// second entry.
function CookedToday({ recipeId, summary, onChanged }) {
  const [entry, setEntry] = useState(null); // the entry the bar is about
  const [panel, setPanel] = useState(null); // null | 'date' | 'note'
  const [pickedDate, setPickedDate] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const today = todayLocal();
  const latest = summary?.my_latest;
  const loggedToday = latest?.cooked_on === today;

  const run = async (action, failMessage) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (onChanged) onChanged();
    } catch (err) {
      setError(describeError(err, failMessage));
    } finally {
      setBusy(false);
    }
  };

  const handleCooked = () => {
    if (loggedToday) {
      setEntry(latest);
      setPanel(null);
      return;
    }
    run(async () => {
      const res = await axios.post(`/api/recipes/${recipeId}/cooks`, { cooked_on: today });
      setEntry(res.data);
      setPanel(null);
    }, "Couldn't log that you cooked this");
  };

  const handleUndo = () => run(async () => {
    await axios.delete(`/api/cooks/${entry.id}`);
    setEntry(null);
    setPanel(null);
  }, "Couldn't undo");

  const moveTo = (day) => run(async () => {
    const res = await axios.patch(`/api/cooks/${entry.id}`, { cooked_on: day });
    setEntry(res.data);
    setPanel(null);
  }, "Couldn't change the date");

  const saveNote = () => run(async () => {
    const res = await axios.patch(`/api/cooks/${entry.id}`, { review: note });
    setEntry(res.data);
    setPanel(null);
  }, "Couldn't save the note");

  const openNote = () => {
    setNote(entry.review || '');
    setPanel('note');
  };

  const openDate = () => {
    setPickedDate(entry.cooked_on);
    setPanel('date');
  };

  return (
    <>
      <button
        type="button"
        className={`btn ${loggedToday ? 'btn-secondary cooked-today-done' : 'btn-primary'}`}
        onClick={handleCooked}
        disabled={busy}
      >
        {loggedToday ? '✓ Cooked today' : 'Cooked today'}
      </button>

      {(entry || error) && (
        <div className="cooked-bar" role="status">
          {error && <div className="error-message">{error}</div>}
          {entry && (
            <>
              <div className="cooked-bar-row">
                <span className="cooked-bar-message">Logged for {describeDay(entry.cooked_on)}</span>
                <button type="button" className="link-button" onClick={handleUndo} disabled={busy}>Undo</button>
                <button type="button" className="link-button" onClick={openDate} disabled={busy}>Change date</button>
                <button type="button" className="link-button" onClick={openNote} disabled={busy}>{entry.review ? 'Edit note' : 'Add a note'}</button>
                <button type="button" className="link-button cooked-bar-close" onClick={() => { setEntry(null); setPanel(null); setError(null); }} aria-label="Close">✕</button>
              </div>
              {entry.review && panel !== 'note' && <p className="cooked-bar-note">{entry.review}</p>}

              {panel === 'date' && (
                <div className="cooked-bar-row">
                  <button type="button" className="btn btn-secondary" onClick={() => moveTo(daysAgoLocal(1))} disabled={busy}>Yesterday</button>
                  <button type="button" className="btn btn-secondary" onClick={() => moveTo(daysAgoLocal(2))} disabled={busy}>2 days ago</button>
                  <label className="cooked-bar-pick">
                    <span>Pick a date</span>
                    <input type="date" value={pickedDate} max={today} onChange={(e) => setPickedDate(e.target.value)} />
                  </label>
                  <button type="button" className="btn btn-primary" onClick={() => moveTo(pickedDate)} disabled={busy || !pickedDate || pickedDate === entry.cooked_on}>Use this date</button>
                </div>
              )}

              {panel === 'note' && (
                <div className="cooked-bar-note-form">
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="How did it turn out? Any changes you made?"
                    rows={3}
                    autoFocus
                  />
                  <div className="cooked-bar-row">
                    <button type="button" className="btn btn-primary" onClick={saveNote} disabled={busy}>Save note</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setPanel(null)} disabled={busy}>Cancel</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

export default CookedToday;
