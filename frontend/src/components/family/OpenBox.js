import React from 'react';
import boxBack from './images/open-box-back.webp';
import boxFront from './images/open-box-front.webp';

// Where the dividers stand inside the photo, as a share of its height: the
// backmost tab top, and the top edge of the front panel that hides their feet.
const BACK_TOP = 34;
const FRONT_EDGE = 69.2;
const TAB_POSITIONS = 3; // tabs are staggered left, middle, right, like a real set

// One person's box with the lid open. Each category is a divider with a tab,
// followed by a stack of its cards; the front of the box covers their bottoms.
// `dimmed` keeps the box behind a pulled-out divider or card.
function OpenBox({ box, sections, dimmed = false, onOpenCategory, canAdd, onAdd }) {
  const n = sections.length;
  // Back dividers stand higher; with many, they crowd closer together.
  const step = n > 1 ? Math.min(6, (FRONT_EDGE - 6 - BACK_TOP) / (n - 1)) : 0;
  return (
    <div className={`open-box ${dimmed ? 'open-box-dimmed' : ''}`}>
      <img src={boxBack} alt="" className="open-box-back" draggable="false" />
      <div className="open-box-contents">
        {sections.map((section, i) => {
          const top = BACK_TOP + i * step;
          return (
            <React.Fragment key={section.id}>
              <button
                type="button"
                className={`box-divider box-divider-${i % 4}`}
                style={{ top: `${top}%`, zIndex: i * 2 + 1 }}
                onClick={() => onOpenCategory(section)}
                tabIndex={dimmed ? -1 : 0}
                aria-label={`${section.name}, ${section.recipes.length === 1 ? '1 recipe' : `${section.recipes.length} recipes`}`}
              >
                <span className="box-divider-tab" style={{ left: `${4 + (i % TAB_POSITIONS) * 31}%` }}>{section.name}</span>
              </button>
              <span
                className="box-card-stack"
                style={{ top: `calc(${top}% + 1.6em)`, zIndex: i * 2 + 2, '--cards': Math.min(section.recipes.length, 6) }}
                aria-hidden="true"
              />
            </React.Fragment>
          );
        })}
      </div>
      <img src={boxFront} alt="" className="open-box-front" draggable="false" />
      {n === 0 && (
        <div className="open-box-empty">
          <p>{box.is_me ? 'Your box is empty.' : `${box.name}'s box is empty.`}</p>
          {canAdd && <button type="button" className="btn btn-primary" onClick={onAdd}>Add a family recipe</button>}
        </div>
      )}
    </div>
  );
}

export default OpenBox;
