import React, { useState } from 'react';
import RecipeFormFields from './RecipeFormFields';
import { useRecipeFormState } from '../hooks/useRecipeFormState';
import { useLeaveGuard } from '../utils/router';

function RecipeForm({ categories, onSubmit, onCancel }) {
  const [photoFile, setPhotoFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const form = useRecipeFormState();
  const { isDirty, cleanFormData } = form;

  useLeaveGuard(isDirty || photoFile !== null);

  // Disabled while saving, so a double-click can't add the recipe twice.
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSubmit(cleanFormData(), photoFile);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="recipe-detail">
      <h2>Add New Recipe</h2>
      <RecipeFormFields form={form} categories={categories} onPhotoFileChange={setPhotoFile} isNewRecipe />

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Add Recipe'}</button>
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

export default RecipeForm;
