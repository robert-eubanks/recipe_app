import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { cardStyleOf } from './cardStyles';
import { describeError } from '../../utils/errors';
import './IndexCard.css';

const SCAN_TYPES = 'image/jpeg,image/png,image/webp,image/gif,image/tiff,image/avif,.heic,.heif,.jxl,.tif,.tiff';

// One family recipe as an index card, written in the style its writer chose.
// The front has the ingredients and, if they fit, the directions; anything
// that doesn't fit goes on the back, with the notes and the scan of the
// original card. `modern` shows it all as plain, easy-to-read text instead.
function RecipeCard({ recipe, ownerName, canEdit, modern, onRecipePatched }) {
  const [flipped, setFlipped] = useState(false);
  const [directionsOnBack, setDirectionsOnBack] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [scanBusy, setScanBusy] = useState(false);
  const frontRef = useRef(null);
  const style = cardStyleOf(recipe);
  const author = recipe.author || ownerName;
  const ingredients = recipe.ingredients || [];
  const directions = recipe.instructions || [];
  const notes = recipe.tips;

  // Once the front is drawn, move the directions to the back if they overflow it.
  useLayoutEffect(() => {
    if (modern || directionsOnBack) return;
    const face = frontRef.current;
    if (face && face.scrollHeight > face.clientHeight + 2) setDirectionsOnBack(true);
  }, [modern, directionsOnBack, recipe]);

  const changeScan = async (file) => {
    setScanBusy(true);
    setScanError(null);
    try {
      if (file) {
        const fd = new FormData();
        fd.append('scan', file);
        const res = await axios.post(`/api/recipes/${recipe.id}/card-scan`, fd);
        onRecipePatched?.(recipe.id, { card_scan_path: res.data.card_scan_path });
      } else {
        await axios.delete(`/api/recipes/${recipe.id}/card-scan`);
        onRecipePatched?.(recipe.id, { card_scan_path: null });
      }
    } catch (err) {
      setScanError(describeError(err, file ? "Couldn't add the scan" : "Couldn't remove the scan"));
    } finally {
      setScanBusy(false);
    }
  };

  const ingredientList = ingredients.length > 0 && (
    <ul className="card-ingredients">
      {ingredients.map((item) => <li key={item.id ?? item.text}>{item.text}</li>)}
    </ul>
  );
  const directionList = directions.length > 0 && (
    <ol className="card-directions">
      {directions.map((item) => <li key={item.id ?? item.text}>{item.text}</li>)}
    </ol>
  );
  const notesBlock = notes && (
    <div className="card-notes">
      <p className="card-label">Notes</p>
      <p>{notes}</p>
    </div>
  );
  const scanBlock = (recipe.card_scan_path || canEdit) && (
    <div className="card-scan">
      {recipe.card_scan_path && <img src={recipe.card_scan_path} alt={`The original card for ${recipe.title}`} className="card-scan-image" />}
      {canEdit && (
        <div className="card-scan-actions">
          <label className={`btn btn-secondary btn-small ${scanBusy ? 'disabled' : ''}`}>
            {recipe.card_scan_path ? 'Replace the scan' : 'Add a scan of the original card'}
            <input type="file" accept={SCAN_TYPES} className="visually-hidden" disabled={scanBusy} onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) changeScan(f); }} />
          </label>
          {recipe.card_scan_path && (
            <button type="button" className="btn btn-secondary btn-small" disabled={scanBusy} onClick={() => changeScan(null)}>Remove the scan</button>
          )}
          {scanBusy && <span role="status">Saving…</span>}
          {scanError && <span className="error-message" role="alert">{scanError}</span>}
        </div>
      )}
    </div>
  );
  const byline = <p className="card-byline">From the kitchen of {author}</p>;
  // The description, then a short rule to set it off from the ingredients.
  const description = recipe.description && (
    <>
      <p className="card-description">{recipe.description}</p>
      <hr className="card-rule" />
    </>
  );

  // Only shown when printing: the front, then the back if it has anything, each
  // on its own 6 x 4 inch page, so it can go back in a real box. It sits
  // directly in <body> because page sizes only apply to the page's main flow.
  const printed = createPortal(
    <div className="card-print" aria-hidden="true">
      <div className={`index-card card-print-page card-style-${style}`}>
        <p className="index-card-title">{recipe.title}</p>
        {description}
        {ingredientList}
        {directionList}
        {!notes && byline}
      </div>
      {notes && (
        <div className={`index-card card-print-page card-style-${style}`}>
          {notesBlock}
          {byline}
        </div>
      )}
    </div>,
    document.body
  );

  if (modern) {
    return (
      <>
      {printed}
      <article className="modern-card" aria-label={recipe.title}>
        <h3>{recipe.title}</h3>
        {recipe.description && <p className="modern-card-description">{recipe.description}</p>}
        <p className="modern-card-byline">From the kitchen of {author}</p>
        {recipe.description && <hr className="card-rule" />}
        {ingredientList && <><h4>Ingredients</h4>{ingredientList}</>}
        {directionList && <><h4>Directions</h4>{directionList}</>}
        {notes && <><h4>Notes</h4><p className="modern-card-notes">{notes}</p></>}
        {scanBlock}
      </article>
      </>
    );
  }

  // Only the side facing up is drawn, so nothing on the other side can be
  // reached with the keyboard; turning it over plays a short flip.
  const backHasContent = (directionsOnBack && directionList) || notes || recipe.card_scan_path || canEdit;
  return (
    <div className="card-flipper">
      {printed}
      {flipped ? (
        <article key="back" className={`index-card recipe-index-card card-style-${style} card-face card-back`} aria-label={`${recipe.title}, back of the card`}>
          {directionsOnBack && directionList}
          {notesBlock}
          {directionsOnBack && byline}
          {scanBlock}
          {!backHasContent && <p className="card-continued">Nothing on the back.</p>}
        </article>
      ) : (
        <article key="front" className={`index-card recipe-index-card card-style-${style} card-face card-front`} aria-label={recipe.title} ref={frontRef}>
          <h3 className="index-card-title">{recipe.title}</h3>
          {description}
          {ingredientList}
          {!directionsOnBack && directionList}
          {directionsOnBack && directionList && (
            <button type="button" className="card-continued" onClick={() => setFlipped(true)}>Directions on the back ↻</button>
          )}
          {!directionsOnBack && byline}
        </article>
      )}
      <button type="button" className="btn btn-secondary card-flip-button" onClick={() => setFlipped((f) => !f)} aria-pressed={flipped}>
        {flipped ? 'Turn to the front ↻' : 'Turn over ↻'}
      </button>
    </div>
  );
}

export default RecipeCard;
