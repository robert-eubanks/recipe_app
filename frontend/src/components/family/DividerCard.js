import React from 'react';

// A category divider pulled out of the box: its tab, and the cards filed behind it.
function DividerCard({ section, colorIndex, onOpenRecipe }) {
  return (
    <div className={`divider-card box-divider-${colorIndex % 4}`}>
      <h3 className="divider-card-tab">{section.name}</h3>
      {section.recipes.length === 0 ? (
        <p className="divider-card-empty">No cards behind this divider.</p>
      ) : (
        <ol className="divider-card-list">
          {section.recipes.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpenRecipe(r)}>{r.title}</button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default DividerCard;
