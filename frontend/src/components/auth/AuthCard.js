import React from 'react';

// The centered card every signed-out screen sits in.
function AuthCard({ title, children }) {
  return (
    <div className="login-screen">
      <div className="login-card">
        <h1>Second Helpings</h1>
        {title && <h2 className="auth-title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export default AuthCard;
