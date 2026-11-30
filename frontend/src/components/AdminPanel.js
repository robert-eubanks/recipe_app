import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';

// SQLite timestamps are UTC "YYYY-MM-DD HH:MM:SS"
const formatDate = (value) => (value ? new Date(`${value.replace(' ', 'T')}Z`).toLocaleDateString() : 'Never');

const STATUS_LABEL = { active: 'Active', invited: 'Invited', disabled: 'Disabled' };

// For admins: invite people, change who is an admin, disable accounts, and
// send password-reset links.
function AdminPanel({ currentUserId, onDone }) {
  const [users, setUsers] = useState(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('user');
  const [inviting, setInviting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null); // { text, link? }

  const load = useCallback(async () => {
    try {
      const res = await axios.get('/api/admin/users');
      setUsers(res.data);
    } catch (err) {
      setError(describeError(err, "Couldn't load people"));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const replaceUser = (updated) => setUsers((list) => list.map((u) => (u.id === updated.id ? updated : u)));
  const name = (u) => u.username || u.email;

  // Shows "emailed" when a real mail server took it, otherwise hands the admin
  // the link so they can send it themselves.
  const reportDelivery = (data, what, to) => {
    setNotice(data.emailSent
      ? { text: `${what} emailed to ${to}.` }
      : { text: `Email isn't set up on this server, so ${what.toLowerCase()} for ${to} was not sent. Copy this link and send it to them yourself:`, link: data.link });
  };

  const run = async (user, action, fallback) => {
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setError(describeError(err, fallback));
    } finally {
      setBusyId(null);
    }
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    if (!email.trim() || inviting) return;
    setInviting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await axios.post('/api/admin/users', { email: email.trim(), role });
      setUsers((list) => [res.data.user, ...(list || [])]);
      reportDelivery(res.data, 'Invitation', res.data.user.email);
      setEmail('');
      setRole('user');
    } catch (err) {
      setError(describeError(err, "Couldn't send invitation"));
    } finally {
      setInviting(false);
    }
  };

  const resend = (u) => run(u, async () => {
    const res = await axios.post(`/api/admin/users/${u.id}/resend-invite`);
    reportDelivery(res.data, 'Invitation', u.email);
  }, "Couldn't resend invitation");

  const sendReset = (u) => run(u, async () => {
    const res = await axios.post(`/api/admin/users/${u.id}/reset-link`);
    reportDelivery(res.data, 'Password reset link', u.email);
  }, "Couldn't create a reset link");

  const patch = (u, changes, fallback) => run(u, async () => {
    const res = await axios.patch(`/api/admin/users/${u.id}`, changes);
    replaceUser(res.data.user);
  }, fallback);

  const toggleRole = (u) => {
    const toAdmin = u.role !== 'admin';
    const ok = window.confirm(toAdmin
      ? `Make ${name(u)} an administrator? They will be able to edit or delete anyone's recipes and manage people.`
      : `Make ${name(u)} a regular user? They will only be able to change their own recipes.`);
    if (ok) patch(u, { role: toAdmin ? 'admin' : 'user' }, "Couldn't change role");
  };

  const disable = (u) => {
    if (window.confirm(`Disable ${name(u)}? They will be signed out right away and won't be able to sign in. Their recipes and comments stay.`)) {
      patch(u, { status: 'disabled' }, "Couldn't disable account");
    }
  };

  const removeInvite = (u) => {
    if (!window.confirm(`Remove the pending invitation for ${u.email}?`)) return;
    run(u, async () => {
      await axios.delete(`/api/admin/users/${u.id}`);
      setUsers((list) => list.filter((x) => x.id !== u.id));
    }, "Couldn't remove invitation");
  };

  const copyLink = async (link) => {
    try {
      await navigator.clipboard.writeText(link);
      setNotice((n) => ({ ...n, copied: true }));
    } catch {
      // The link is already selectable in the box; copying by hand still works.
    }
  };

  return (
    <div className="recipe-detail admin-panel">
      <div className="admin-header">
        <h2>People</h2>
        <button type="button" className="btn btn-secondary" onClick={onDone}>Back to recipes</button>
      </div>

      <form className="admin-invite" onSubmit={handleInvite}>
        <h3>Invite someone</h3>
        <p className="auth-hint">They'll get an email with a link to choose their own username and password.</p>
        <div className="admin-invite-row">
          <input
            type="email"
            aria-label="Email address to invite"
            placeholder="name@example.com"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <select aria-label="Account type" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="user">Regular user</option>
            <option value="admin">Administrator</option>
          </select>
          <button type="submit" className="btn btn-primary" disabled={inviting || !email.trim()}>
            {inviting ? 'Sending…' : 'Send invitation'}
          </button>
        </div>
      </form>

      {error && <div className="error-message" role="alert">{error}</div>}
      {notice && (
        <div className="auth-notice admin-notice" role="status">
          <p>{notice.text}</p>
          {notice.link && (
            <div className="admin-link-row">
              <input type="text" readOnly aria-label="Link to send" value={notice.link} onFocus={(e) => e.target.select()} />
              <button type="button" className="btn btn-secondary" onClick={() => copyLink(notice.link)}>{notice.copied ? 'Copied' : 'Copy'}</button>
            </div>
          )}
        </div>
      )}

      {!users ? (
        !error && <p>Loading…</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th><th>Email</th><th>Type</th><th>Status</th><th>Recipes</th><th>Last sign-in</th><th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const busy = busyId === u.id;
                return (
                  <tr key={u.id}>
                    <td data-label="Name"><strong>{u.username || '—'}</strong>{isSelf && <span className="admin-you"> (you)</span>}</td>
                    <td data-label="Email">{u.email}</td>
                    <td data-label="Type"><span className={`badge badge-${u.role}`}>{u.role === 'admin' ? 'Admin' : 'User'}</span></td>
                    <td data-label="Status"><span className={`badge badge-${u.status}`}>{STATUS_LABEL[u.status]}</span></td>
                    <td data-label="Recipes">{u.recipe_count}</td>
                    <td data-label="Last sign-in">{u.status === 'invited' ? '—' : formatDate(u.last_login_at)}</td>
                    <td className="admin-actions">
                      {isSelf ? null : (
                        <>
                          {u.status === 'invited' && (
                            <>
                              <button type="button" disabled={busy} onClick={() => resend(u)}>Resend invite</button>
                              <button type="button" disabled={busy} onClick={() => removeInvite(u)}>Remove</button>
                            </>
                          )}
                          {u.status === 'active' && (
                            <>
                              <button type="button" disabled={busy} onClick={() => toggleRole(u)}>{u.role === 'admin' ? 'Make regular user' : 'Make admin'}</button>
                              <button type="button" disabled={busy} onClick={() => sendReset(u)}>Send reset link</button>
                              <button type="button" disabled={busy} onClick={() => disable(u)}>Disable</button>
                            </>
                          )}
                          {u.status === 'disabled' && (
                            <button type="button" disabled={busy} onClick={() => patch(u, { status: 'active' }, "Couldn't enable account")}>Enable</button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default AdminPanel;
