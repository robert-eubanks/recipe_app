import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import LoginForm from './auth/LoginForm';
import ForgotPassword from './auth/ForgotPassword';
import AcceptInvite from './auth/AcceptInvite';
import ResetPassword from './auth/ResetPassword';

// What the rest of the app can read: who is signed in, how to sign out, and how
// to replace the signed-in user after they change their profile.
export const AuthContext = React.createContext({ user: null, logout: null, updateUser: null });

// Pages reached from emailed links are plain URLs handled here (no router library).
function readSpecialPage() {
  const { pathname, search } = window.location;
  const token = new URLSearchParams(search).get('token') || '';
  if (pathname === '/accept-invite') return { kind: 'invite', token };
  if (pathname === '/reset-password') return { kind: 'reset', token };
  return null;
}

// Wraps the app. Nothing inside renders until someone is signed in.
function AuthGate({ children }) {
  const [phase, setPhase] = useState('checking'); // checking | ready | unreachable
  const [user, setUser] = useState(null);
  const [special, setSpecial] = useState(readSpecialPage);
  const [screen, setScreen] = useState('login'); // login | forgot
  const [notice, setNotice] = useState(null);

  const check = useCallback(() => {
    setPhase('checking');
    axios
      .get('/api/auth/me')
      .then(({ data }) => {
        setUser(data.user);
        setPhase('ready');
      })
      .catch(() => setPhase('unreachable'));
  }, []);

  useEffect(() => { check(); }, [check]);

  // A 401 from anywhere else (an expired or revoked session) returns to sign-in.
  useEffect(() => {
    if (!axios.interceptors) return undefined;
    const id = axios.interceptors.response.use(
      (response) => response,
      (err) => {
        const url = err.config?.url || '';
        if (err.response?.status === 401 && !url.startsWith('/api/auth/')) {
          setUser(null);
          setScreen('login');
        }
        return Promise.reject(err);
      }
    );
    return () => axios.interceptors.response.eject(id);
  }, []);

  const leaveSpecialPage = () => {
    window.history.replaceState(null, '', '/');
    setSpecial(null);
  };

  const logout = useCallback(async () => {
    try {
      await axios.post('/api/auth/logout');
    } finally {
      setUser(null);
      setScreen('login');
      setNotice(null);
    }
  }, []);

  if (phase === 'checking') return null;

  if (phase === 'unreachable') {
    return (
      <div className="login-screen">
        <div className="login-card">
          <h1>Second Helpings</h1>
          <p role="alert">Couldn't reach the server. Check your connection and try again.</p>
          <button type="button" onClick={check}>Try again</button>
        </div>
      </div>
    );
  }

  if (special?.kind === 'invite') {
    return (
      <AcceptInvite
        token={special.token}
        onAccepted={(newUser) => { setUser(newUser); leaveSpecialPage(); }}
        onCancel={leaveSpecialPage}
      />
    );
  }

  if (special?.kind === 'reset') {
    return (
      <ResetPassword
        token={special.token}
        onDone={(message, requestNew) => {
          setUser(null);
          setNotice(message || null);
          setScreen(requestNew ? 'forgot' : 'login');
          leaveSpecialPage();
        }}
      />
    );
  }

  if (!user) {
    if (screen === 'forgot') return <ForgotPassword onBack={() => setScreen('login')} />;
    return <LoginForm notice={notice} onSignedIn={(u) => { setNotice(null); setUser(u); }} onForgot={() => setScreen('forgot')} />;
  }

  return <AuthContext.Provider value={{ user, logout, updateUser: setUser }}>{children}</AuthContext.Provider>;
}

export default AuthGate;
