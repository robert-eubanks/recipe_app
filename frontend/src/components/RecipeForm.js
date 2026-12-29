import React, { useContext, useState } from 'react';
import RecipeFormFields from './RecipeFormFields';
import FamilyCardFields from './FamilyCardFields';
import { AuthContext } from './AuthGate';
import { useRecipeFormState } from '../hooks/useRecipeFormState';
import { useLeaveGuard } from '../utils/router';

// The category last used for a family card, so a run of cards from one
// section of the box doesn't need it picked every time.
export const LAST_FAMILY_CATEGORY_KEY = 'recipe-family-last-category';
const readLastCategory = () => {
  try { return localStorage.getItem(LAST_FAMILY_CATEGORY_KEY) || ''; } catch { return ''; }
};
const saveLastCategory = (value) => {
  try { localStorage.setItem(LAST_FAMILY_CATEGORY_KEY, String(value)); } catch { /* storage unavailable */ }
};

// Adding a recipe starts with what kind it is. A family recipe is written as an
// index card that goes in your recipe box; any other recipe gets the full form.
// Both kinds share one form state, so switching keeps what was typed.
function RecipeForm({ categories, onSubmit, onCancel, defaultFamily = false }) {
  const { user } = useContext(AuthContext);
  const [photoFile, setPhotoFile] = useState(null);
  const [scanFile, setScanFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const lastCategory = categories.some((c) => String(c.id) === readLastCategory()) ? readLastCategory() : '';
  // A family card starts with you as its author and the last category you used.
  const withKind = (data, family) => ({
    ...data,
    is_family: family,
    ...(family && !data.author && user ? { author: user.name || user.username } : {}),
    ...(family && !data.category_id && lastCategory ? { category_id: lastCategory } : {}),
  });
  const form = useRecipeFormState(defaultFamily ? withKind({}, true) : undefined);
  const { formData, setFormData, isDirty, reset, cleanFormData } = form;
  const isFamily = Boolean(formData.is_family);

  // Switching before anything is typed keeps the form unchanged, so Cancel
  // doesn't ask about unsaved changes that are only the defaults.
  const chooseKind = (family) => {
    setError(null);
    if (!isDirty) reset(family ? withKind({}, true) : undefined);
    else setFormData((prev) => withKind(prev, family));
  };

  useLeaveGuard(isDirty || photoFile !== null || scanFile !== null);

  // Disabled while saving, so a double-click can't add the recipe twice.
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const data = cleanFormData();
    if (isFamily && data.ingredients.length === 0) {
      setError('A family card needs at least one ingredient.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (isFamily && data.category_id) saveLastCategory(data.category_id);
      await onSubmit(data, photoFile, isFamily ? scanFile : null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="recipe-detail">
      <h2>{isFamily ? 'Add a family recipe card' : 'Add New Recipe'}</h2>
      <div className="recipe-kind" role="radiogroup" aria-label="Kind of recipe">
        <button type="button" role="radio" aria-checked={isFamily} className={`recipe-kind-option ${isFamily ? 'active' : ''}`} onClick={() => chooseKind(true)}>
          <strong>Family recipe</strong>
          <span>An index card for your recipe box</span>
        </button>
        <button type="button" role="radio" aria-checked={!isFamily} className={`recipe-kind-option ${!isFamily ? 'active' : ''}`} onClick={() => chooseKind(false)}>
          <strong>À la carte</strong>
          <span>Any other recipe, with every detail</span>
        </button>
      </div>

      {isFamily ? (
        <FamilyCardFields form={form} categories={categories} onScanFileChange={setScanFile} onUseFullForm={() => chooseKind(false)} />
      ) : (
        <RecipeFormFields form={form} categories={categories} onPhotoFileChange={setPhotoFile} isNewRecipe />
      )}

      {error && <div className="error-message" role="alert">{error}</div>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : isFamily ? 'Add to my recipe box' : 'Add Recipe'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

export default RecipeForm;
