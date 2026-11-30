import React, { useState } from 'react';
import axios from 'axios';
import AuthCard from './AuthCard';
import { serverMessage } from '../../utils/errors';

function ForgotPassword({ onBack }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await axios.post('/api/auth/forgot', { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(serverMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (sent) {
    return (
      <AuthCard title="Check your email">
        <p role="status">If that address belongs to an account, a link to reset your password is on its way. It works once and expires in an hour.</p>
        <p className="auth-hint">Nothing arrived? Check your spam folder, or ask the administrator to send you a link.</p>
        <button type="button" className="auth-link" onClick={onBack}>Back to sign in</button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password">
      <form onSubmit={handleSubmit} className="auth-form">
        <p className="auth-hint">Enter the email address on your account and we'll send you a link to choose a new password.</p>
        <div className="auth-field">
          <label htmlFor="forgot-email">Email</label>
          <input id="forgot-email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting || !email.trim()}>{submitting ? 'Sending…' : 'Send reset link'}</button>
        <button type="button" className="auth-link" onClick={onBack}>Back to sign in</button>
      </form>
    </AuthCard>
  );
}

export default ForgotPassword;
