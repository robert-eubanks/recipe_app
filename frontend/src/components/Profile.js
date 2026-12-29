import React, { useContext, useState } from 'react';
import axios from 'axios';
import { AuthContext } from './AuthGate';
import ChangePassword from './ChangePassword';
import { serverMessage } from '../utils/errors';
import { useLeaveGuard } from '../utils/router';

// Your account: the name people see, your username for signing in, and your password.
function Profile({ onDone }) {
  const { user, updateUser } = useContext(AuthContext);
  const [username, setUsername] = useState(user?.username || '');
  const [displayName, setDisplayName] = useState(user?.display_name || '');
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const changed = username.trim() !== (user?.username || '') || displayName.trim() !== (user?.display_name || '');
  useLeaveGuard(changed && !saving);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || !changed) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await axios.patch('/api/auth/profile', { username: username.trim(), display_name: displayName.trim() });
      const fresh = res.data.user;
      updateUser?.(fresh);
      setUsername(fresh.username);
      setDisplayName(fresh.display_name || '');
      setSaved(true);
    } catch (err) {
      setError(serverMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="recipe-detail account-panel">
      <h2>Profile</h2>
      <section className="profile-section" aria-labelledby="profile-names-heading">
        <h3 id="profile-names-heading">Your names</h3>
        <form onSubmit={handleSubmit} className="auth-form">
          <div className="auth-field">
            <label htmlFor="profile-display-name">Display name</label>
            <input
              id="profile-display-name"
              type="text"
              autoComplete="name"
              maxLength={40}
              value={displayName}
              placeholder={username.trim() || 'Your name'}
              onChange={(e) => { setDisplayName(e.target.value); setSaved(false); }}
            />
            <p className="auth-hint">What the family sees, such as on your recipe box. Leave it blank to show your username.</p>
          </div>
          <div className="auth-field">
            <label htmlFor="profile-username">Username</label>
            <input
              id="profile-username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              maxLength={30}
              value={username}
              onChange={(e) => { setUsername(e.target.value); setSaved(false); }}
            />
            <p className="auth-hint">You sign in with this or your email. Letters, numbers, dots, dashes and underscores.</p>
          </div>
          {error && <div className="error-message" role="alert">{error}</div>}
          {saved && <p className="auth-notice" role="status">Saved.</p>}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving || !changed || !username.trim()}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onDone}>Done</button>
          </div>
        </form>
      </section>
      <ChangePassword embedded />
    </div>
  );
}

export default Profile;
