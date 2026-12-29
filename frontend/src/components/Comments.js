import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';

const MAX_LENGTH = 5000;

// SQLite timestamps are UTC "YYYY-MM-DD HH:MM:SS[.fff]"
const when = (value) => {
  const d = new Date(`${value.replace(' ', 'T')}Z`);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

function Comment({ comment, onChanged, onDeleted }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const startEdit = () => {
    setDraft(comment.body);
    setError(null);
    setEditing(true);
  };

  const save = async (e) => {
    e.preventDefault();
    if (busy || !draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await axios.put(`/api/comments/${comment.id}`, { body: draft });
      onChanged(res.data);
      setEditing(false);
    } catch (err) {
      setError(describeError(err, "Couldn't save your changes"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this comment?')) return;
    setBusy(true);
    setError(null);
    try {
      await axios.delete(`/api/comments/${comment.id}`);
      onDeleted(comment.id);
    } catch (err) {
      setError(describeError(err, "Couldn't delete comment"));
      setBusy(false);
    }
  };

  return (
    <li className="comment">
      <div className="comment-head">
        <strong className="comment-author">{comment.name || comment.username}</strong>
        <span className="comment-date">
          {when(comment.created_at)}{comment.edited ? ' (edited)' : ''}
        </span>
        {!editing && (comment.can_edit || comment.can_delete) && (
          <span className="comment-actions">
            {comment.can_edit && <button type="button" onClick={startEdit} disabled={busy}>Edit</button>}
            {comment.can_delete && <button type="button" onClick={remove} disabled={busy}>Delete</button>}
          </span>
        )}
      </div>
      {editing ? (
        <form onSubmit={save}>
          <textarea
            aria-label="Edit comment"
            className="comment-input"
            rows={3}
            maxLength={MAX_LENGTH}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="comment-form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !draft.trim()}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <p className="comment-body">{comment.body}</p>
      )}
      {error && <div className="error-message" role="alert">{error}</div>}
    </li>
  );
}

// Notes and comments on a recipe. Everyone adds to the same thread; you can
// edit or delete your own, and admins can delete any.
function Comments({ recipeId }) {
  const [comments, setComments] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`/api/recipes/${recipeId}/comments`);
      setComments(res.data);
      setLoadError(null);
    } catch (err) {
      setLoadError(describeError(err, "Couldn't load comments"));
    }
  }, [recipeId]);

  useEffect(() => {
    setComments(null);
    load();
  }, [load]);

  const post = async (e) => {
    e.preventDefault();
    if (posting || !draft.trim()) return;
    setPosting(true);
    setPostError(null);
    try {
      const res = await axios.post(`/api/recipes/${recipeId}/comments`, { body: draft });
      setComments((list) => [...(list || []), res.data]);
      setDraft('');
    } catch (err) {
      setPostError(describeError(err, "Couldn't add comment"));
    } finally {
      setPosting(false);
    }
  };

  return (
    <section className="comments">
      <h2 className="recipe-display-section-header">
        Notes &amp; Comments{comments && comments.length > 0 ? ` (${comments.length})` : ''}
      </h2>

      {loadError && <div className="error-message" role="alert">{loadError}</div>}
      {comments && comments.length === 0 && <p className="comments-empty">No notes yet. Share a tip or how it turned out.</p>}
      {comments && comments.length > 0 && (
        <ul className="comment-list">
          {comments.map((c) => (
            <Comment
              key={c.id}
              comment={c}
              onChanged={(updated) => setComments((list) => list.map((x) => (x.id === updated.id ? updated : x)))}
              onDeleted={(id) => setComments((list) => list.filter((x) => x.id !== id))}
            />
          ))}
        </ul>
      )}

      <form className="comment-new" onSubmit={post}>
        <textarea
          aria-label="Add a note or comment"
          className="comment-input"
          rows={3}
          maxLength={MAX_LENGTH}
          placeholder="Add a note or comment"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        {postError && <div className="error-message" role="alert">{postError}</div>}
        <div className="comment-form-actions">
          <button type="submit" className="btn btn-primary" disabled={posting || !draft.trim()}>
            {posting ? 'Posting…' : 'Add comment'}
          </button>
        </div>
      </form>
    </section>
  );
}

export default Comments;
