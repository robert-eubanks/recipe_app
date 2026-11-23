import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

// Exposes logout to the rest of the app; null when the server has no password set.
export const AuthContext = React.createContext({ logout: null });

// Wraps the app. If the server requires a password, shows a login screen until
// the visitor signs in; if not (e.g. local dev), renders the app straight away.
function AuthGate({ children }) {
  const [phase, setPhase] = useState('checking'); // checking | login | open
  const [authRequired, setAuthRequired] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    axios
      .get('/api/session')
      .then(({ data }) => {
        if (cancelled) return;
        setAuthRequired(Boolean(data.authRequired));
        setPhase(data.authRequired && !data.authenticated ? 'login' : 'open');
      })
      // If the check itself fails, let the app load and report its own errors.
      .catch(() => !cancelled && setPhase('open'));
    return () => {
      cancelled = true;
    };
  }, []);

  // A 401 from anywhere (e.g. an expired session) sends the visitor back to login.
  useEffect(() => {
    if (!axios.interceptors) return undefined;
    const id = axios.interceptors.response.use(
      (response) => response,
      (err) => {
        if (err.response?.status === 401 && err.config?.url !== '/api/login') {
          setAuthRequired(true);
          setPhase('login');
        }
        return Promise.reject(err);
      }
    );
    return () => axios.interceptors.response.eject(id);
  }, []);

  const logout = useCallback(async () => {
    try {
      await axios.post('/api/logout');
    } finally {
      setPassword('');
      setPhase('login');
    }
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!password || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await axios.post('/api/login', { password });
      setPassword('');
      setPhase('open');
    } catch (err) {
      setError(err.response?.data?.error || "Couldn't reach the server. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (phase === 'checking') return null;

  if (phase === 'login') {
    return (
      <div className="login-screen">
        <form className="login-card" onSubmit={handleLogin}>
          <h1>Eat Me</h1>
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" disabled={submitting || !password}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ logout: authRequired ? logout : null }}>
      {children}
    </AuthContext.Provider>
  );
}

export default AuthGate;
