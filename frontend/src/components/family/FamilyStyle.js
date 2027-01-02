import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import FamilyShelf from './FamilyShelf';
import OpenBox from './OpenBox';
import DividerCard from './DividerCard';
import RecipeCard from './RecipeCard';
import { buildBox, buildDeck, locate, sectionOfRecipe } from './familyDeck';
import { navigate, paths } from '../../utils/router';
import { describeError } from '../../utils/errors';
import './IndexCard.css';
import './family.css';

// Earlier versions remembered the easy-to-read view in this key; every card
// now opens as a card, so the old setting is cleared.
export const MODERN_KEY = 'family-card-modern';
try { localStorage.removeItem(MODERN_KEY); } catch { /* storage unavailable */ }

const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

// The Family Style view. Every level has its own address:
//   /family                    the shelf of closed boxes
//   /family/:user              one box, open
//   /family/:user/c/:category  a divider pulled out, listing its cards
//   /family/:user/r/:recipe    one card
// Opening something goes one level down. Escape, the Back button on screen and
// the browser's Back button all go one level up. Previous / Next thumb through
// the box (dividers included) and replace the address, so Back still goes up.
function FamilyStyle({ route, recipes, categories, onRecipePatched, onAddRecipe }) {
  const [boxes, setBoxes] = useState(null);
  const [error, setError] = useState(null);
  // The card shown in the easy-to-read view, if any. It applies to that card
  // only: every card opens as a card.
  const [modernFor, setModernFor] = useState(null);

  useEffect(() => {
    let cancelled = false;
    axios.get('/api/family/boxes')
      .then((res) => { if (!cancelled) setBoxes(res.data); })
      .catch((err) => { if (!cancelled) setError(describeError(err, "Couldn't load the recipe boxes")); });
    return () => { cancelled = true; };
  }, []);

  const box = useMemo(() => {
    if (!boxes || !route.username) return null;
    const wanted = route.username.toLowerCase();
    return boxes.find((b) => b.username.toLowerCase() === wanted) || null;
  }, [boxes, route.username]);

  const sections = useMemo(() => (box ? buildBox(recipes, categories, box.id) : []), [box, recipes, categories]);
  const deck = useMemo(() => buildDeck(sections), [sections]);
  // The shelf's counts follow changes made since it loaded (such as moving recipes into Family).
  const shelf = useMemo(() => boxes && boxes.map((b) => ({
    ...b,
    recipe_count: recipes.filter((r) => r.is_family && r.owner_id === b.id).length,
  })), [boxes, recipes]);

  // Where we are in the box, for Previous / Next and for going up a level.
  let here = null;
  let section = null;
  let recipe = null;
  if (route.name === 'family-category') {
    section = sections.find((s) => s.id === route.categoryId) || null;
    here = locate(deck, { kind: 'divider', categoryId: route.categoryId });
  } else if (route.name === 'family-card') {
    section = sectionOfRecipe(sections, route.recipeId);
    recipe = section?.recipes.find((r) => r.id === route.recipeId) || null;
    here = locate(deck, { kind: 'card', recipeId: route.recipeId });
  }

  const pathOf = (entry) => (entry.kind === 'divider'
    ? paths.familyCategory(box.username, entry.categoryId)
    : paths.familyCard(box.username, entry.recipeId));
  const upPath = () => {
    if (route.name === 'family-card' && box) return section ? paths.familyCategory(box.username, section.id) : paths.familyBox(box.username);
    if (route.name === 'family-category' && box) return paths.familyBox(box.username);
    if (route.name === 'family-box') return paths.familyShelf();
    return null;
  };
  const goUp = () => { const p = upPath(); if (p) navigate(p); };
  const goPrev = () => { if (here?.prev) navigate(pathOf(here.prev), { replace: true }); };
  const goNext = () => { if (here?.next) navigate(pathOf(here.next), { replace: true }); };

  // Keys: Escape goes up a level; the arrow keys thumb through the box.
  const keys = useRef({});
  keys.current = { goUp, goPrev, goNext };
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      if (e.key === 'Escape') keys.current.goUp();
      else if (e.key === 'ArrowLeft') keys.current.goPrev();
      else if (e.key === 'ArrowRight') keys.current.goNext();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A sideways swipe on a touch screen thumbs to the next or previous card.
  const swipeStart = useRef(null);
  const swipeHandlers = {
    onPointerDown: (e) => { if (e.pointerType === 'touch') swipeStart.current = { x: e.clientX, y: e.clientY }; },
    onPointerUp: (e) => {
      const start = swipeStart.current;
      swipeStart.current = null;
      if (!start) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(e.clientY - start.y)) (dx < 0 ? goNext : goPrev)();
    },
  };

  // Prints just this card (see .card-print), as 6 x 4 inch pages.
  const printCard = () => {
    document.body.classList.add('print-family-card');
    const done = () => {
      document.body.classList.remove('print-family-card');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  };

  const modern = route.name === 'family-card' && modernFor === route.recipeId;
  const toggleModern = () => setModernFor(modern ? null : route.recipeId);

  if (error) return <div className="error-message" role="alert">{error}</div>;
  if (!boxes) return <div className="loading">Loading…</div>;

  if (route.name === 'family-shelf') {
    return (
      <FamilyShelf
        boxes={shelf}
        recipes={recipes}
        onOpen={(b) => navigate(paths.familyBox(b.username))}
        onOpenRecipe={(b, r) => navigate(paths.familyCard(b.username, r.id))}
      />
    );
  }

  if (!box) {
    return (
      <div className="family-missing">
        <p>There's no recipe box for "{route.username}".</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate(paths.familyShelf())}>See all recipe boxes</button>
      </div>
    );
  }

  const owner = box.is_me ? 'Your' : `${box.name}'s`;
  const openBox = (
    <OpenBox
      box={box}
      sections={sections}
      dimmed={route.name !== 'family-box'}
      onOpenCategory={(s) => navigate(paths.familyCategory(box.username, s.id))}
      canAdd={box.is_me}
      onAdd={onAddRecipe}
    />
  );
  const nav = here && (
    <div className="family-nav">
      <button type="button" className="btn btn-secondary" onClick={goPrev} disabled={!here.prev}>‹ Previous</button>
      <button type="button" className="btn btn-secondary family-up" onClick={goUp}>
        ↑ Back to {route.name === 'family-card' && section ? section.name : 'the box'}
      </button>
      <button type="button" className="btn btn-secondary" onClick={goNext} disabled={!here.next}>Next ›</button>
    </div>
  );

  return (
    <section className="family-stage" aria-label={`${owner} recipe box`}>
      <div className="family-stage-header">
        <button type="button" className="back-link" onClick={() => navigate(paths.familyShelf())}>← All recipe boxes</button>
        <h2 className="family-heading">{owner} recipe box</h2>
      </div>
      <div className="family-stage-body">
        {openBox}
        {route.name === 'family-category' && (
          <div className="family-pulled" {...swipeHandlers}>
            {section ? (
              <DividerCard
                section={section}
                colorIndex={sections.indexOf(section)}
                onOpenRecipe={(r) => navigate(paths.familyCard(box.username, r.id))}
              />
            ) : (
              <p className="family-missing">That divider isn't in this box.</p>
            )}
            {nav}
          </div>
        )}
        {route.name === 'family-card' && (
          <div className="family-pulled" {...swipeHandlers}>
            {recipe ? (
              <>
                <div className="family-card-tools">
                  <button type="button" className="btn btn-secondary btn-small" aria-pressed={modern} onClick={toggleModern}>
                    {modern ? 'Show as a card' : 'Easy-to-read view'}
                  </button>
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => navigate(paths.recipe(recipe.id))}>
                    Open full recipe
                  </button>
                  <button type="button" className="btn btn-secondary btn-small" onClick={printCard}>
                    Print card
                  </button>
                </div>
                <RecipeCard
                  key={`${recipe.id}-${modern}`}
                  recipe={recipe}
                  ownerName={box.name}
                  canEdit={Boolean(recipe.can_edit)}
                  modern={modern}
                  onRecipePatched={onRecipePatched}
                />
              </>
            ) : (
              <p className="family-missing">That card isn't in this box.</p>
            )}
            {nav}
          </div>
        )}
      </div>
    </section>
  );
}

export default FamilyStyle;
