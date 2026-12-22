import React, { useState } from 'react';
import './StarRating.css';

function StarRating({ rating = 0, onChange, readOnly = false }) {
  const [hover, setHover] = useState(null);
  const active = hover ?? rating;

  return (
    <div
      className={`star-rating${readOnly ? '' : ' star-rating-interactive'}`}
      role={readOnly ? 'img' : 'group'}
      aria-label={readOnly ? `${rating} out of 5 stars` : 'Your rating'}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const className = `star ${n <= active ? 'star-filled' : ''}`;
        if (readOnly) return <span key={n} className={className} aria-hidden="true">★</span>;
        return (
          <button
            key={n}
            type="button"
            className={className}
            aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`}
            aria-pressed={n === rating}
            onClick={() => onChange(n)}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(null)}
          >
            ★
          </button>
        );
      })}
    </div>
  );
}

export default StarRating;
