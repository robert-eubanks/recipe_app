import React from 'react';
import { COOKED_FILTERS } from '../utils/cookedFilter';

// Cooked | Not cooked yet | All, shown above every recipe list.
function CookedFilter({ value, onChange }) {
  return (
    <div className="cooked-filter" role="group" aria-label="Show recipes">
      {Object.entries(COOKED_FILTERS).map(([key, { label }]) => (
        <button
          key={key}
          type="button"
          className={`cooked-filter-option ${value === key ? 'active' : ''}`}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default CookedFilter;
