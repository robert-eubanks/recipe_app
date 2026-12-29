import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import RecipeFormFields from './RecipeFormFields';
import { getLayoutComponent } from '../layouts';
import CookedToday from './CookedToday';
import CookHistory from './CookHistory';
import AddToShoppingList from './AddToShoppingList';
import MenuPicker from './MenuPicker';
import Comments from './Comments';
import CookMode from './CookMode';
import { useRecipeFormState } from '../hooks/useRecipeFormState';
import { useLeaveGuard, LEAVE_MESSAGE } from '../utils/router';
import { describeError } from '../utils/errors';

function RecipeDetail({ recipe, categories, onUpdate, onDelete, onRate, onToggleBox, onToggleFavorite, onToggleMenu, onCookCountChange, onMadeBeforeChange, onOpenShoppingList, onOpenMenus }) {
  const [isEditing, setIsEditing] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [cookSummary, setCookSummary] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [shopping, setShopping] = useState(false); // the ingredient picker is open
  const [shoppingAdded, setShoppingAdded] = useState(null);
  const [pickingMenus, setPickingMenus] = useState(false); // the named-menu picker is open
  const [moreOpen, setMoreOpen] = useState(false); // the less used buttons, on small screens
  const [cooking, setCooking] = useState(false); // cook mode is open
  const [cookingDone, setCookingDone] = useState(() => new Set()); // what's ticked off in it
  const form = useRecipeFormState(recipe);
  const { isDirty, reset, cleanFormData } = form;

  const hasChanges = isDirty || photoFile !== null || removePhoto;
  useLeaveGuard(isEditing && hasChanges);

  // Always start editing from the recipe as it is now, never from leftovers of
  // an earlier, cancelled edit.
  const startEditing = () => {
    reset(recipe);
    setPhotoFile(null);
    setRemovePhoto(false);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    if (hasChanges && !window.confirm(LEAVE_MESSAGE)) return;
    setIsEditing(false);
  };

  // The form stays open (with everything typed) unless the save worked.
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanData = cleanFormData();
    const submitData = removePhoto ? { ...cleanData, remove_photo: true } : cleanData;
    setSaving(true);
    try {
      if (await onUpdate(submitData, photoFile)) setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  // Your own rating, saved immediately (no edit mode). Clicking your current
  // rating again clears it. Everyone else's ratings are untouched.
  const handleRate = (n) => onRate(recipe.id, n === recipe.my_rating ? 0 : n);

  // Who has cooked this and your latest cook, shared by the Cooked today button
  // and the history section. Reloaded whenever a cook is logged or changed, and
  // the new total is handed up so list views stay right without reloading them.
  // Only the newest request's answer is used, so a slow earlier response can't
  // overwrite a newer one (for example after Cooked today and then Undo).
  const summaryRequest = useRef(0);
  const loadCookSummary = useCallback(async () => {
    const requestId = ++summaryRequest.current;
    try {
      const res = await axios.get(`/api/recipes/${recipe.id}/cooks/summary`);
      if (requestId !== summaryRequest.current) return;
      setCookSummary(res.data);
      if (onCookCountChange) onCookCountChange(recipe.id, res.data.total, res.data.last_cooked_on);
    } catch (err) {
      if (requestId === summaryRequest.current) console.error('Failed to load cook summary', err);
    }
    // onCookCountChange is left out on purpose: a new function each render must not refetch.
  }, [recipe.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadCookSummary(); }, [loadCookSummary, historyRefresh]);

  // Cook mode adds a step to the browser's history, so a phone's Back button
  // closes it instead of leaving the recipe. Its own Done button goes back too.
  const startCooking = () => {
    window.history.pushState(null, '');
    setCooking(true);
  };
  const closing = useRef(false);
  const stopCooking = () => {
    if (closing.current) return; // a double tap must not go back twice
    closing.current = true;
    window.history.back();
  };
  useEffect(() => {
    if (!cooking) return undefined;
    closing.current = false;
    const close = () => setCooking(false);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [cooking]);
  const toggleCookingDone = (key) => setCookingDone((prev) => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  // Prints just the recipe (see the print styles in App.css). The page title is
  // what browsers suggest as the file name for "Save as PDF".
  const handlePrint = () => {
    const previousTitle = document.title;
    document.title = recipe.title;
    window.print();
    document.title = previousTitle;
  };

  // "We've made this": marks the recipe as cooked by you at some point, with no
  // date, so it counts as cooked without a made-up date in your journal. Only
  // offered while nobody has logged a dated cook, or to undo your own mark.
  const [markingMade, setMarkingMade] = useState(false);
  const [madeError, setMadeError] = useState(null);
  const showMadeBefore = cookSummary && (cookSummary.total === 0 || cookSummary.i_made_before);
  const toggleMadeBefore = async () => {
    if (markingMade) return;
    setMarkingMade(true);
    setMadeError(null);
    try {
      const res = await axios.put(`/api/recipes/${recipe.id}/made-before`, { made: !cookSummary.i_made_before });
      const { made_before_count, i_made_before, made_before } = res.data;
      setCookSummary((s) => (s ? { ...s, i_made_before, made_before } : s));
      if (onMadeBeforeChange) onMadeBeforeChange(recipe.id, made_before_count, i_made_before);
    } catch (err) {
      setMadeError(describeError(err, "Couldn't save that"));
    } finally {
      setMarkingMade(false);
    }
  };

  // A cook logged or changed with the Cooked today button: the history reloads
  // from its first page (the summary follows from historyRefresh).
  const handleCookLogged = () => setHistoryRefresh((k) => k + 1);

  // A cook changed in the history list: the list keeps its page, the summary is
  // refreshed, and the Cooked today bar closes so it can't act on stale data.
  const [barResetKey, setBarResetKey] = useState(0);
  const handleHistoryChanged = () => {
    loadCookSummary();
    setBarResetKey((k) => k + 1);
  };

  if (isEditing) {
    return (
      <form onSubmit={handleSubmit} className="recipe-detail">
        <h2>Edit Recipe</h2>
        <RecipeFormFields
          form={form}
          categories={categories}
          onPhotoFileChange={setPhotoFile}
          existingPhoto={recipe.image_path ? { path: recipe.image_path, title: recipe.title } : null}
          removePhoto={removePhoto}
          onRemovePhotoChange={setRemovePhoto}
          showFamilyOptions
        />

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save Changes'}</button>
          <button type="button" className="btn btn-secondary" onClick={cancelEditing} disabled={saving}>Cancel</button>
        </div>
      </form>
    );
  }

  const Layout = getLayoutComponent(recipe);

  return (
    <div className="recipe-detail-wrapper">
      {/* At the top, where they're found without scrolling past comments and history. */}
      {/* On small screens, those marked recipe-action-more wait behind the More button. */}
      <div className={`recipe-actions ${moreOpen ? 'more-open' : ''}`}>
        <button type="button" className="btn btn-secondary" onClick={startCooking}>Start cooking</button>
        <CookedToday recipeId={recipe.id} summary={cookSummary} onChanged={handleCookLogged} resetKey={barResetKey} />
        {showMadeBefore && (
          <button
            type="button"
            className={`recipe-action-more btn ${cookSummary.i_made_before ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={!!cookSummary.i_made_before}
            title="You've cooked this before, but not on a date you want to log"
            onClick={toggleMadeBefore}
            disabled={markingMade}
          >
            {cookSummary.i_made_before ? "✓ We've made this" : "We've made this"}
          </button>
        )}
        {onToggleBox && (
          recipe.in_my_box ? (
            <button type="button" className="btn btn-secondary recipe-action-more" onClick={() => onToggleBox(recipe.id, false)}>Remove from my recipe box</button>
          ) : (
            <button type="button" className="btn btn-secondary recipe-action-more" onClick={() => onToggleBox(recipe.id, true)}>Add to my recipe box</button>
          )
        )}
        {onToggleFavorite && (
          <button type="button" className={`recipe-action-main btn ${recipe.i_favorited ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={!!recipe.i_favorited} onClick={() => onToggleFavorite(recipe.id, !recipe.i_favorited)}>
            {recipe.i_favorited ? '♥ Favorited' : '♡ Favorite'}
          </button>
        )}
        {onToggleMenu && (
          <button type="button" className={`recipe-action-more btn ${recipe.on_my_menu ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={!!recipe.on_my_menu} onClick={() => onToggleMenu(recipe.id, !recipe.on_my_menu)}>
            {recipe.on_my_menu ? '✓ This week' : 'Add to this week'}
          </button>
        )}
        <button type="button" className="btn btn-secondary recipe-action-more" aria-expanded={pickingMenus} onClick={() => setPickingMenus((open) => !open)}>
          Add to saved menu…
        </button>
        <button type="button" className="btn btn-secondary recipe-action-main" onClick={() => { setShoppingAdded(null); setShopping(true); }} disabled={shopping}>
          Add to shopping list
        </button>
        <button type="button" className="btn btn-secondary recipe-more-toggle" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
          {moreOpen ? 'Less' : 'More'}
        </button>
        <button type="button" className="btn btn-secondary recipe-action-more" onClick={handlePrint}>Print</button>
        {/* Only the person who added a recipe (or an admin) can change or delete it. */}
        {recipe.can_edit && <button type="button" className="btn btn-secondary recipe-action-more" onClick={startEditing}>Edit</button>}
        {recipe.can_edit && <button type="button" className="btn btn-danger recipe-actions-delete recipe-action-more" onClick={() => onDelete(recipe.id)}>Delete</button>}
      </div>
      {madeError && <div className="error-message" role="alert">{madeError}</div>}
      {shoppingAdded !== null && (
        <p className="shopping-added" role="status">
          Added {shoppingAdded} {shoppingAdded === 1 ? 'item' : 'items'} to your shopping list.
          {onOpenShoppingList && <>{' '}<button type="button" className="link-button" onClick={onOpenShoppingList}>View list</button></>}
        </p>
      )}
      {cooking && <CookMode recipe={recipe} done={cookingDone} onToggle={toggleCookingDone} onClose={stopCooking} />}
      {pickingMenus && (
        <MenuPicker recipe={recipe} onClose={() => setPickingMenus(false)} onOpenMenus={onOpenMenus} />
      )}
      {shopping && (
        <AddToShoppingList
          recipes={[recipe]}
          onAdded={(n) => { setShopping(false); setShoppingAdded(n); }}
          onCancel={() => setShopping(false)}
        />
      )}
      {recipe.fav_count > 0 && (
        <p className="recipe-favorites">
          ♥ {recipe.fav_count} {recipe.fav_count === 1 ? 'favorite' : 'favorites'}
          {recipe.favorited_by?.length > 0 && <> · Favorited by {recipe.favorited_by.join(', ')}</>}
        </p>
      )}
      <Layout recipe={recipe} onRatingChange={handleRate} />
      <Comments recipeId={recipe.id} />
      <CookHistory recipeId={recipe.id} refreshKey={historyRefresh} onChange={handleHistoryChanged} summary={cookSummary} />
    </div>
  );
}

export default RecipeDetail;
