import React from 'react';

// À la carte | Family Style: the two ways to look at the same recipes.
export const VIEWS = [
  { key: 'alacarte', label: 'À la carte' },
  { key: 'family', label: 'Family Style' },
];

function ViewSwitch({ value, onChange, className = '' }) {
  return (
    <div className={`view-switch ${className}`} role="group" aria-label="View">
      {VIEWS.map((v) => (
        <button
          key={v.key}
          type="button"
          className={`view-switch-option ${value === v.key ? 'active' : ''}`}
          aria-pressed={value === v.key}
          onClick={() => onChange(v.key)}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

export default ViewSwitch;
