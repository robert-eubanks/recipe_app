import React from 'react';
import closedBox from './images/closed-box.webp';

// Everyone's recipe box, closed, with their name on the label. Yours is first.
function FamilyShelf({ boxes, onOpen }) {
  return (
    <section className="family-shelf" aria-labelledby="family-shelf-heading">
      <h2 id="family-shelf-heading" className="family-heading">Family recipe boxes</h2>
      <ul className="family-shelf-list">
        {boxes.map((box) => (
          <li key={box.id}>
            <button type="button" className="closed-box" onClick={() => onOpen(box)} aria-label={`Open ${box.is_me ? 'your' : `${box.name}'s`} recipe box, ${countLabel(box.recipe_count)}`}>
              <img src={closedBox} alt="" className="closed-box-image" draggable="false" />
              <span className="closed-box-label" aria-hidden="true">{box.name}</span>
            </button>
            <p className="closed-box-caption">
              {box.is_me ? 'Your box' : box.name} · {countLabel(box.recipe_count)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const countLabel = (n) => (n === 0 ? 'empty' : n === 1 ? '1 card' : `${n} cards`);

export default FamilyShelf;
