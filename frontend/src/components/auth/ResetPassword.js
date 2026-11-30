import React, { useEffect, useState } from 'react';
import axios from 'axios';
import AuthCard from './AuthCard';
import PasswordField from './PasswordField';
import { PASSWORD_HINT } from './AcceptInvite';
import { serverMessage } from '../../utils/errors';

// Where an emailed password-reset link lands.
function ResetPassword({ token, onDone }) {
  const [state, setState] = useState({ status: 'checking' }); // checking | ready | invalid
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    axios
      .get('/api/auth/reset', { params: { token } })
      .then((res) => !cancelled && setState({ status: 'ready', username: res.data.username }))
      .catch((err) => !cancelled && setState({ status: 'invalid', message: serverMessage(err) }));
    return () => { cancelled = true; };
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (password !== confirm) {
      setError("The two passwords don't match");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await axios.post('/api/auth/reset', { token, password });
      onDone('Your password was updated. Sign in with your new password.');
    } catch (err) {
      setError(serverMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (state.status === 'checking') return null;

  if (state.status === 'invalid') {
    return (
      <AuthCard title="Reset link problem">
        <p role="alert">{state.message}</p>
        <button type="button" className="auth-link" onClick={() => onDone(null, true)}>Request a new link</button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={handleSubmit} className="auth-form">
        {/* Lets password managers attach the new password to the right account. */}
        <input type="text" value={state.username} readOnly autoComplete="username" hidden />
        <p className="auth-hint">Resetting the password for <strong>{state.username}</strong>. This signs you out everywhere else.</p>
        <PasswordField id="reset-password" label="New password" value={password} onChange={setPassword} autoComplete="new-password" autoFocus hint={PASSWORD_HINT} />
        <PasswordField id="reset-confirm" label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting || !password || !confirm}>{submitting ? 'Saving…' : 'Set new password'}</button>
      </form>
    </AuthCard>
  );
}

export default ResetPassword;
