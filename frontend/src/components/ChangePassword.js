import React, { useState } from 'react';
import axios from 'axios';
import PasswordField from './auth/PasswordField';
import { PASSWORD_HINT } from './auth/AcceptInvite';
import { serverMessage } from '../utils/errors';

// `embedded` shows it as a section of the Profile page instead of a page of its own.
function ChangePassword({ onDone, embedded = false }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (next !== confirm) {
      setError("The two new passwords don't match");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await axios.post('/api/auth/change-password', { currentPassword: current, newPassword: next });
      setSaved(true);
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (err) {
      setError(serverMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const Wrapper = embedded ? 'section' : 'div';
  const Heading = embedded ? 'h3' : 'h2';
  return (
    <Wrapper className={embedded ? 'profile-section' : 'recipe-detail account-panel'} aria-labelledby="change-password-heading">
      <Heading id="change-password-heading">Change password</Heading>
      {saved ? (
        <>
          <p className="auth-notice" role="status">Your password was updated. Other devices have been signed out.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={embedded ? () => setSaved(false) : onDone}>Done</button>
          </div>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="auth-form">
          <PasswordField id="current-password" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
          <PasswordField id="new-password" label="New password" value={next} onChange={setNext} autoComplete="new-password" hint={PASSWORD_HINT} />
          <PasswordField id="confirm-password" label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {error && <div className="error-message" role="alert">{error}</div>}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving || !current || !next || !confirm}>
              {saving ? 'Saving…' : 'Change password'}
            </button>
            {!embedded && <button type="button" className="btn btn-secondary" onClick={onDone}>Cancel</button>}
          </div>
        </form>
      )}
    </Wrapper>
  );
}

export default ChangePassword;
