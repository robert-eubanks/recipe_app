import React, { useEffect, useState } from 'react';
import axios from 'axios';
import AuthCard from './AuthCard';
import PasswordField from './PasswordField';
import { serverMessage } from '../../utils/errors';

export const PASSWORD_HINT = 'At least 10 characters. A few unrelated words make a strong, easy-to-remember password.';

// Where an emailed invitation link lands: choose a username and password.
function AcceptInvite({ token, onAccepted, onCancel }) {
  const [state, setState] = useState({ status: 'checking' }); // checking | ready | invalid
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    axios
      .get('/api/auth/invite', { params: { token } })
      .then((res) => !cancelled && setState({ status: 'ready', email: res.data.email }))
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
      const res = await axios.post('/api/auth/accept-invite', { token, username: username.trim(), password });
      onAccepted(res.data.user);
    } catch (err) {
      setError(serverMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (state.status === 'checking') return null;

  if (state.status === 'invalid') {
    return (
      <AuthCard title="Invitation problem">
        <p role="alert">{state.message}</p>
        <button type="button" className="auth-link" onClick={onCancel}>Go to sign in</button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Welcome! Set up your account">
      <form onSubmit={handleSubmit} className="auth-form">
        <div className="auth-field">
          <label htmlFor="invite-email">Email</label>
          <input id="invite-email" type="email" value={state.email} readOnly autoComplete="email" />
        </div>
        <div className="auth-field">
          <label htmlFor="invite-username">Username</label>
          <input
            id="invite-username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            maxLength={30}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <p className="auth-hint">This is the name shown next to your recipes, ratings and comments. Letters, numbers, dots, dashes and underscores.</p>
        </div>
        <PasswordField id="invite-password" label="Password" value={password} onChange={setPassword} autoComplete="new-password" hint={PASSWORD_HINT} />
        <PasswordField id="invite-confirm" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting || !username.trim() || !password || !confirm}>
          {submitting ? 'Creating account…' : 'Create my account'}
        </button>
      </form>
    </AuthCard>
  );
}

export default AcceptInvite;
