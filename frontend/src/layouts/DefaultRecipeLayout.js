import React from 'react';
import StarRating from '../components/StarRating';
import { formatTimestampDay } from '../utils/dates';
import './DefaultRecipeLayout.css';

// Groups a flat [{id, text, section}] array into consecutive runs sharing
// the same section label, mirroring how the editor groups the same data.
export function groupBySections(items) {
  const groups = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.section === item.section) {
      last.items.push(item);
    } else {
      groups.push({ section: item.section, items: [item] });
    }
  }
  return groups;
}

const NUTRITION_FIELDS = [
  { key: 'nutrition_calories', label: 'Calories' },
  { key: 'nutrition_protein', label: 'Protein' },
  { key: 'nutrition_fat', label: 'Fat' },
  { key: 'nutrition_carbs', label: 'Carbohydrates' },
  { key: 'nutrition_fiber', label: 'Fiber' },
  { key: 'nutrition_sugar', label: 'Sugar' },
  { key: 'nutrition_sodium', label: 'Sodium' },
  { key: 'nutrition_cholesterol', label: 'Cholesterol' },
];

function DefaultRecipeLayout({ recipe, onRatingChange }) {
  const hasNutrition = NUTRITION_FIELDS.some(({ key }) => recipe[key]);

  return (
    <div className="recipe-display">
      <div className="recipe-display-header">
        <div className="recipe-display-header-text">
          <h1 className="recipe-display-title">{recipe.title}</h1>
          {recipe.subtitle && <p className="recipe-display-subtitle">{recipe.subtitle}</p>}
          {recipe.author && <p className="recipe-display-byline">By {recipe.author}</p>}
          {recipe.owner_username && <p className="recipe-display-byline recipe-display-added-by">Added by {recipe.owner_name || recipe.owner_username}</p>}
          {recipe.updated_at && (
            <p className="recipe-display-updated">
              Updated {formatTimestampDay(recipe.updated_at)}
            </p>
          )}
        </div>
        {recipe.image_path && (
          <figure className="recipe-display-photo">
            <img src={recipe.image_path} alt={recipe.title} />
            {recipe.image_credit && <figcaption>{recipe.image_credit}</figcaption>}
          </figure>
        )}
      </div>

      <div className="recipe-display-divider" />

      <div className="recipe-display-meta">
        {recipe.total_time && (
          <div className="recipe-display-meta-row">
            <span className="recipe-display-meta-label">Ready In</span>
            <span className="recipe-display-meta-value">{recipe.total_time}</span>
          </div>
        )}
        {recipe.prep_time && (
          <div className="recipe-display-meta-row">
            <span className="recipe-display-meta-label">Prep Time</span>
            <span className="recipe-display-meta-value">{recipe.prep_time}</span>
          </div>
        )}
        {recipe.cook_time && (
          <div className="recipe-display-meta-row">
            <span className="recipe-display-meta-label">Cook Time</span>
            <span className="recipe-display-meta-value">{recipe.cook_time}</span>
          </div>
        )}
        <div className="recipe-display-meta-row">
          <span className="recipe-display-meta-label">Rating</span>
          <span className="rating-summary">
            <StarRating rating={Math.round(recipe.rating_avg || 0)} readOnly />
            <span className="rating-number">
              {recipe.rating_count > 0
                ? `${Number(recipe.rating_avg).toFixed(1)} (${recipe.rating_count} ${recipe.rating_count === 1 ? 'rating' : 'ratings'})`
                : 'No ratings yet'}
            </span>
          </span>
        </div>
        {onRatingChange && (
          <div className="recipe-display-meta-row recipe-display-my-rating">
            <span className="recipe-display-meta-label">Your Rating</span>
            <span className="rating-summary">
              <StarRating rating={recipe.my_rating || 0} onChange={onRatingChange} />
              <span className="rating-number rating-hint">
                {recipe.my_rating ? 'Click your rating again to remove it' : 'Click a star to rate'}
              </span>
            </span>
          </div>
        )}
      </div>

      {recipe.tags && recipe.tags.length > 0 && (
        <div className="recipe-tags">
          {recipe.tags.map((tag) => <span key={tag} className="recipe-tag">{tag}</span>)}
        </div>
      )}

      {recipe.description && <p className="recipe-display-description">{recipe.description}</p>}

      <div className="recipe-display-rule recipe-display-rule-thick" />

      <div className="recipe-display-columns">
        <div className="recipe-display-column">
          <h2 className="recipe-display-section-header">Ingredients</h2>
          {recipe.servings && <p className="recipe-display-yield">Yield: {recipe.servings}</p>}
          {groupBySections(recipe.ingredients).map((group, groupIndex) => (
            <div key={groupIndex}>
              {group.section && <h3 className="recipe-display-subsection-header">{group.section}</h3>}
              <ul className="recipe-display-ingredients">
                {group.items.map((ingredient) => (
                  <li key={ingredient.id}>{ingredient.text}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="recipe-display-column">
          <h2 className="recipe-display-section-header">Preparation</h2>
          {groupBySections(recipe.instructions).map((group, groupIndex) => (
            <div key={groupIndex}>
              {group.section && <h3 className="recipe-display-subsection-header">{group.section}</h3>}
              {group.items.map((instruction, index) => (
                <div key={instruction.id} className="recipe-display-step">
                  <p className="recipe-display-step-label">Step {index + 1}</p>
                  <p className="recipe-display-step-text">{instruction.text}</p>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {recipe.tips && (
        <section className="recipe-display-tips">
          <h2 className="recipe-display-section-header">Tips</h2>
          {recipe.tips.split('\n').map((line) => line.trim()).filter(Boolean).map((line, i) => (
            <p key={i} className="recipe-display-tips-text">{line}</p>
          ))}
        </section>
      )}

      {hasNutrition && (
        <section className="recipe-display-nutrition">
          <h2 className="recipe-display-section-header">Nutrition</h2>
          <div className="recipe-display-nutrition-grid">
            {NUTRITION_FIELDS.map(({ key, label }) => (
              recipe[key] && (
                <div key={key} className="recipe-display-nutrition-item">
                  <span className="recipe-display-meta-label">{label}</span>
                  <span className="recipe-display-meta-value">{recipe[key]}</span>
                </div>
              )
            ))}
          </div>
        </section>
      )}


      {recipe.url && (
        <div className="recipe-display-extra">
          <h2 className="recipe-display-section-header">Source</h2>
          {/^https?:\/\//i.test(recipe.url) ? (
            <a href={recipe.url} target="_blank" rel="noopener noreferrer" className="recipe-display-link">
              {recipe.url}
            </a>
          ) : (
            <span className="recipe-display-link">{recipe.url}</span>
          )}
        </div>
      )}

      <div className="recipe-display-rule recipe-display-rule-thick" />
    </div>
  );
}

export default DefaultRecipeLayout;
