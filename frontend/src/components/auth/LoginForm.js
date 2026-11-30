import React, { useState } from 'react';
import axios from 'axios';
import AuthCard from './AuthCard';
import PasswordField from './PasswordField';
import { serverMessage } from '../../utils/errors';

function LoginForm({ onSignedIn, onForgot, notice }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!identifier.trim() || !password || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await axios.post('/api/auth/login', { identifier: identifier.trim(), password });
      onSignedIn(res.data.user);
    } catch (err) {
      setError(serverMessage(err));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Sign in">
      <form onSubmit={handleSubmit} className="auth-form">
        {notice && <p className="auth-notice" role="status">{notice}</p>}
        <div className="auth-field">
          <label htmlFor="login-identifier">Email or username</label>
          <input
            id="login-identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </div>
        <PasswordField id="login-password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting || !identifier.trim() || !password}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" className="auth-link" onClick={onForgot}>Forgot your password?</button>
      </form>
    </AuthCard>
  );
}

export default LoginForm;
