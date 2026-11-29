import React, { useState } from 'react';
import RecipeFormFields from './RecipeFormFields';
import { getLayoutComponent } from '../layouts';
import CookLogForm from './CookLogForm';
import CookHistory from './CookHistory';
import { useRecipeFormState } from '../hooks/useRecipeFormState';

function RecipeDetail({ recipe, categories, onUpdate, onDelete, onRate, onSaveNotes, onCooksChanged }) {
  const [isEditing, setIsEditing] = useState(false);
  const [isLogging, setIsLogging] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [photoFile, setPhotoFile] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const {
    formData,
    hasSections,
    handleInputChange,
    handleArrayChange,
    handleAddArrayItem,
    handleRemoveArrayItem,
    handleSetArray,
    handleAddSection,
    handleRenameSection,
    handleRemoveSection,
    handleToggleSections,
    handleApplyNutrition,
    handleRatingChange,
    cleanFormData,
  } = useRecipeFormState(recipe);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanData = cleanFormData();
    const submitData = removePhoto ? { ...cleanData, remove_photo: true } : cleanData;
    await onUpdate(submitData, photoFile);
    setIsEditing(false);
  };

  // Saved immediately (no edit mode needed). Clicking the current rating clears it.
  // The edit form's copy is kept in sync so a later Save doesn't revert it.
  const handleRate = (n) => {
    const next = n === recipe.rating ? 0 : n;
    handleRatingChange(next);
    onRate(recipe.id, next);
  };

  // Saved immediately too. Rejects on failure so the editor can show why. The
  // edit form's copy is synced so a later Save doesn't revert the new note.
  const handleSaveNotes = async (text) => {
    const saved = await onSaveNotes(recipe.id, text);
    handleInputChange({ target: { name: 'notes', value: saved ?? '' } });
  };

  if (isLogging) {
    return (
      <CookLogForm
        recipe={recipe}
        onSaved={() => { setIsLogging(false); setHistoryRefresh((k) => k + 1); if (onCooksChanged) onCooksChanged(); }}
        onCancel={() => setIsLogging(false)}
      />
    );
  }

  if (isEditing) {
    return (
      <form onSubmit={handleSubmit} className="recipe-detail">
        <h2>Edit Recipe</h2>

        <div className="form-group">
          <label>Title *</label>
          <input
            type="text"
            name="title"
            value={formData.title}
            onChange={handleInputChange}
            required
          />
        </div>

        <RecipeFormFields
          formData={formData}
          categories={categories}
          onFieldChange={handleInputChange}
          onArrayChange={handleArrayChange}
          onAddArrayItem={handleAddArrayItem}
          onRemoveArrayItem={handleRemoveArrayItem}
          onSetArray={handleSetArray}
          hasSections={hasSections}
          onToggleSections={handleToggleSections}
          onAddSection={handleAddSection}
          onRenameSection={handleRenameSection}
          onRemoveSection={handleRemoveSection}
          onApplyNutrition={handleApplyNutrition}
          onRatingChange={handleRatingChange}
          onPhotoFileChange={setPhotoFile}
          existingPhoto={recipe.image_path ? { path: recipe.image_path, title: recipe.title } : null}
          removePhoto={removePhoto}
          onRemovePhotoChange={setRemovePhoto}
        />

        <div className="form-actions">
          <button type="submit" className="btn btn-primary">Save Changes</button>
          <button type="button" className="btn btn-secondary" onClick={() => setIsEditing(false)}>Cancel</button>
        </div>
      </form>
    );
  }

  const Layout = getLayoutComponent(recipe);

  return (
    <div className="recipe-detail-wrapper">
      <Layout recipe={recipe} onRatingChange={handleRate} onNotesChange={onSaveNotes && handleSaveNotes} />
      <CookHistory recipeId={recipe.id} refreshKey={historyRefresh} onChange={onCooksChanged} />
      <div className="recipe-actions">
        <button className="btn btn-primary" onClick={() => setIsLogging(true)}>Cooked Today</button>
        <button className="btn btn-primary" onClick={() => setIsEditing(true)}>Edit</button>
        <button className="btn btn-danger" onClick={() => onDelete(recipe.id)}>Delete</button>
      </div>
    </div>
  );
}

export default RecipeDetail;
