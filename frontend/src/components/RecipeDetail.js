import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import RecipeFormFields from './RecipeFormFields';
import { getLayoutComponent } from '../layouts';
import CookedToday from './CookedToday';
import CookHistory from './CookHistory';
import Comments from './Comments';
import { useRecipeFormState } from '../hooks/useRecipeFormState';
import { useLeaveGuard, LEAVE_MESSAGE } from '../utils/router';

function RecipeDetail({ recipe, categories, onUpdate, onDelete, onRate, onToggleBox, onToggleFavorite, onCookCountChange }) {
  const [isEditing, setIsEditing] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [cookSummary, setCookSummary] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [saving, setSaving] = useState(false);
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
  const loadCookSummary = useCallback(async () => {
    try {
      const res = await axios.get(`/api/recipes/${recipe.id}/cooks/summary`);
      setCookSummary(res.data);
      if (onCookCountChange) onCookCountChange(recipe.id, res.data.total);
    } catch (err) {
      console.error('Failed to load cook summary', err);
    }
    // onCookCountChange is left out on purpose: a new function each render must not refetch.
  }, [recipe.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadCookSummary(); }, [loadCookSummary, historyRefresh]);

  const handleCooksChanged = () => setHistoryRefresh((k) => k + 1);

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
      <div className="recipe-actions">
        <CookedToday recipeId={recipe.id} summary={cookSummary} onChanged={handleCooksChanged} />
        {onToggleBox && (
          recipe.in_my_box ? (
            <button type="button" className="btn btn-secondary" onClick={() => onToggleBox(recipe.id, false)}>Remove from my recipe box</button>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={() => onToggleBox(recipe.id, true)}>Add to my recipe box</button>
          )
        )}
        {onToggleFavorite && (
          <button type="button" className={`btn ${recipe.i_favorited ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={!!recipe.i_favorited} onClick={() => onToggleFavorite(recipe.id, !recipe.i_favorited)}>
            {recipe.i_favorited ? '♥ Favorited' : '♡ Favorite'}
          </button>
        )}
        {/* Only the person who added a recipe (or an admin) can change or delete it. */}
        {recipe.can_edit && <button type="button" className="btn btn-secondary" onClick={startEditing}>Edit</button>}
        {recipe.can_edit && <button type="button" className="btn btn-danger recipe-actions-delete" onClick={() => onDelete(recipe.id)}>Delete</button>}
      </div>
      {recipe.fav_count > 0 && (
        <p className="recipe-favorites">
          ♥ {recipe.fav_count} {recipe.fav_count === 1 ? 'favorite' : 'favorites'}
          {recipe.favorited_by?.length > 0 && <> · Favorited by {recipe.favorited_by.join(', ')}</>}
        </p>
      )}
      <Layout recipe={recipe} onRatingChange={handleRate} />
      <Comments recipeId={recipe.id} />
      <CookHistory recipeId={recipe.id} refreshKey={historyRefresh} onChange={handleCooksChanged} summary={cookSummary} />
    </div>
  );
}

export default RecipeDetail;
