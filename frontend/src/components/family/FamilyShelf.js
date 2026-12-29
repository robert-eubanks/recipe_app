import React, { useMemo, useState } from 'react';
import closedBox from './images/closed-box.webp';

const MAX_RESULTS = 50;

// Finds family cards in anyone's box by title, author, description or ingredient.
export function searchFamilyCards(recipes, boxes, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const boxById = new Map(boxes.map((b) => [b.id, b]));
  const has = (text) => typeof text === 'string' && text.toLowerCase().includes(q);
  return recipes
    .filter((r) => r.is_family && boxById.has(r.owner_id))
    .filter((r) => has(r.title) || has(r.author) || has(r.description) || (r.ingredients || []).some((i) => has(i.text)))
    .sort((a, b) => (has(b.title) - has(a.title)) || a.title.localeCompare(b.title))
    .map((r) => ({ recipe: r, box: boxById.get(r.owner_id) }));
}

// Everyone's recipe box, closed, with their name on the label. Yours is first.
// Above them, a search across every family card.
function FamilyShelf({ boxes, recipes = [], onOpen, onOpenRecipe }) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchFamilyCards(recipes, boxes, query), [recipes, boxes, query]);
  return (
    <section className="family-shelf" aria-labelledby="family-shelf-heading">
      <h2 id="family-shelf-heading" className="family-heading">Family recipe boxes</h2>
      <div className="family-search" role="search">
        <label htmlFor="family-search-input" className="visually-hidden">Search the family recipe cards</label>
        <input
          id="family-search-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search everyone's cards: a title, an ingredient, a name…"
          autoComplete="off"
        />
        {query.trim() && (results.length === 0 ? (
          <p className="family-search-none" role="status">No family cards match "{query.trim()}".</p>
        ) : (
          <ul className="family-search-results" aria-label="Matching cards">
            {results.slice(0, MAX_RESULTS).map(({ recipe, box }) => (
              <li key={recipe.id}>
                <button type="button" onClick={() => onOpenRecipe(box, recipe)}>
                  <span className="family-search-title">{recipe.title}</span>
                  <span className="family-search-where">
                    {box.is_me ? 'Your box' : `${box.name}'s box`}{recipe.category_name ? ` · ${recipe.category_name}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
      </div>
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
