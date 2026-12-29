import React, { useId } from 'react';
import { CARD_STYLES, DEFAULT_CARD_STYLE } from './cardStyles';
import './IndexCard.css';

// Radio buttons, each showing a small sample card in that style, written with
// the recipe's own title and first ingredients so the writer sees their card.
function CardStylePicker({ value, onChange, title, ingredients = [] }) {
  const name = useId();
  const current = value || DEFAULT_CARD_STYLE;
  const sampleTitle = title?.trim() || "Grandma's Apple Cake";
  const sampleLines = ingredients.map((i) => i.text.trim()).filter(Boolean).slice(0, 3);
  const lines = sampleLines.length ? sampleLines : ['2 cups flour', '1 cup sugar', '3 apples, sliced'];

  return (
    <fieldset className="card-style-picker">
      <legend>Card style</legend>
      <div className="card-style-options">
        {CARD_STYLES.map((style) => (
          <label key={style.key} className="card-style-option">
            <span className="card-style-option-label">
              <input
                type="radio"
                name={name}
                value={style.key}
                checked={current === style.key}
                onChange={() => onChange(style.key)}
              />
              <span><strong>{style.label}</strong> · {style.description}</span>
            </span>
            <div className={`index-card card-style-${style.key}`} aria-hidden="true">
              <p className="index-card-title">{sampleTitle}</p>
              {lines.map((line, i) => <p key={i}>{line}</p>)}
            </div>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default CardStylePicker;
