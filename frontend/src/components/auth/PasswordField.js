import React, { useState } from 'react';

// A password input with a show/hide toggle. Use autoComplete="current-password"
// when signing in and "new-password" when choosing one, so password managers
// offer to fill or save the right thing.
function PasswordField({ id, label, value, onChange, autoComplete, autoFocus, hint }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input-row">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="password-toggle" onClick={() => setShown((v) => !v)} aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <p className="auth-hint">{hint}</p>}
    </div>
  );
}

export default PasswordField;
