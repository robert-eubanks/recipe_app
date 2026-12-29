import React, { useEffect, useId, useMemo, useState } from 'react';
import StarRating from './StarRating';
import ListFieldEditor from './ListFieldEditor';
import NutritionFieldEditor from './NutritionFieldEditor';
import CardStylePicker from './family/CardStylePicker';
import { parseIngredients, parseInstructions } from '../utils/parseList';
import { NUTRITION_FIELDS } from '../utils/parseNutrition';

// A section's name is edited here and only committed on blur or Enter, so a
// half-typed name never merges with another section or empties out.
function SectionNameInput({ id, label, existing, onRename }) {
  const [draft, setDraft] = useState(label);
  useEffect(() => setDraft(label), [label]);
  const commit = () => {
    const name = draft.trim();
    if (!name || name === label) return setDraft(label);
    if (existing.includes(name)) {
      window.alert(`There is already a section called "${name}".`);
      return setDraft(label);
    }
    onRename(label, name);
  };
  return (
    <input
      id={id}
      type="text"
      className="section-name-input"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

// The fields shared by the add, edit and import-review forms, in the order a
// recipe is usually written: what it is, what goes in it and how to make it,
// then the details.
function RecipeFormFields({
  form,
  categories,
  onPhotoFileChange,
  isNewRecipe = false,
  existingPhoto,
  removePhoto,
  onRemovePhotoChange,
  showFamilyOptions = false,
}) {
  const {
    formData,
    hasSections,
    handleInputChange: onFieldChange,
    handleArrayChange,
    handleAddArrayItem,
    handleRemoveArrayItem,
    handleInsertArrayItem,
    handleMoveArrayItem,
    handleSetArray,
    handleAddSection,
    handleRenameSection,
    handleRemoveSection,
    handleToggleSections,
    handleApplyNutrition,
    handleRatingChange,
  } = form;
  const uid = useId();
  const id = (name) => `${uid}-${name}`;
  const [hasNewPhoto, setHasNewPhoto] = useState(false);

  // Section names in the order they first appear (ingredients first, then any
  // section only present in instructions). A section spans both lists.
  const sectionLabels = useMemo(() => {
    const labels = [];
    const seen = new Set();
    for (const item of [...formData.ingredients, ...formData.instructions]) {
      if (item.section && !seen.has(item.section)) {
        seen.add(item.section);
        labels.push(item.section);
      }
    }
    return labels;
  }, [formData.ingredients, formData.instructions]);

  const handleRemoveSectionClick = (label) => {
    if (window.confirm(`Remove the "${label}" section and its ingredients and steps?`)) handleRemoveSection(label);
  };

  const listEditors = (section) => {
    const shared = {
      hasSections,
      section,
      onArrayChange: handleArrayChange,
      onAddArrayItem: handleAddArrayItem,
      onRemoveArrayItem: handleRemoveArrayItem,
      onInsertArrayItem: handleInsertArrayItem,
      onMoveArrayItem: handleMoveArrayItem,
      onSetArray: handleSetArray,
    };
    const splitHint = hasSections ? '' : ' A line like "For the Icing" or "Icing:" starts a new sub-recipe.';
    return (
      <>
        <ListFieldEditor
          {...shared}
          label="Ingredients"
          name="ingredients"
          itemNoun="ingredient"
          items={formData.ingredients}
          parse={parseIngredients}
          placeholder="e.g., 2 cups flour"
          pastePlaceholder={'2 cups all-purpose flour\n1 tsp kosher salt\n3 tablespoons butter, melted'}
          pasteHint={`One ingredient per line. If it all arrives on one line, quantities and measures are used to split it.${splitHint}`}
          addLabel="+ Add Ingredient"
        />
        <ListFieldEditor
          {...shared}
          label="Instructions"
          name="instructions"
          itemNoun="step"
          items={formData.instructions}
          parse={parseInstructions}
          placeholder="Step by step instructions"
          pastePlaceholder={'1. Preheat the oven to 400 degrees.\n2. Mix the dry ingredients.\n3. Bake for 25 minutes.'}
          pasteHint={`One step per line. A single run-together block is split on numbered or bulleted list markers.${splitHint}`}
          addLabel="+ Add Step"
          multiline
        />
      </>
    );
  };

  const textField = (name, label, placeholder, props = {}) => (
    <div className="form-group">
      <label htmlFor={id(name)}>{label}</label>
      <input id={id(name)} type="text" name={name} value={formData[name]} onChange={onFieldChange} placeholder={placeholder} {...props} />
    </div>
  );

  const showingPhoto = (existingPhoto && !removePhoto) || hasNewPhoto;
  const hasNutrition = NUTRITION_FIELDS.some(({ key }) => formData[key]);

  return (
    <>
      <div className="form-row">
        {textField('title', 'Title *', 'Recipe name', { required: true })}
        <div className="form-group">
          <label htmlFor={id('category_id')}>Category</label>
          <select id={id('category_id')} name="category_id" value={formData.category_id || ''} onChange={onFieldChange}>
            <option value="">-- Select Category --</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </select>
        </div>
      </div>

      {showFamilyOptions && (
        <fieldset className="form-section">
          <legend>Family recipe</legend>
          <div className="form-group">
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="is_family"
                checked={Boolean(formData.is_family)}
                onChange={(e) => onFieldChange({ target: { name: 'is_family', value: e.target.checked } })}
              />
              A family recipe: it goes in your recipe box in Family Style
            </label>
          </div>
          {formData.is_family && (
            <CardStylePicker
              value={formData.card_style}
              onChange={(value) => onFieldChange({ target: { name: 'card_style', value } })}
              title={formData.title}
              ingredients={formData.ingredients}
            />
          )}
        </fieldset>
      )}

      <fieldset className="form-section">
        <legend>Ingredients &amp; instructions</legend>
        <div className="form-group">
          <label className="checkbox-label">
            <input type="checkbox" checked={hasSections} onChange={(e) => handleToggleSections(e.target.checked)} />
            This recipe has multiple sub-recipes (e.g. a cake and its icing)
          </label>
        </div>

        {!hasSections && listEditors(null)}

        {hasSections && (
          <>
            {sectionLabels.length === 0 && (
              <p className="section-list-empty">No sections yet. Add one to get started.</p>
            )}
            {/* Keyed by position, so renaming a section doesn't rebuild its block. */}
            {sectionLabels.map((label, i) => (
              <div key={i} className="section-block">
                <div className="section-block-header">
                  <label htmlFor={id(`section-${i}`)} className="visually-hidden">Section name</label>
                  <SectionNameInput id={id(`section-${i}`)} label={label} existing={sectionLabels} onRename={handleRenameSection} />
                  <button type="button" className="btn btn-danger btn-small" onClick={() => handleRemoveSectionClick(label)}>
                    Remove section
                  </button>
                </div>
                {listEditors(label)}
              </div>
            ))}
            <button type="button" className="btn btn-secondary" onClick={handleAddSection}>
              + Add Section
            </button>
          </>
        )}
      </fieldset>

      <fieldset className="form-section">
        <legend>Tips</legend>
        <div className="form-group">
          <label htmlFor={id('tips')}>Tips (optional)</label>
          <textarea id={id('tips')} name="tips" value={formData.tips} onChange={onFieldChange} placeholder="Variations, substitutions, things to watch for" />
          <p className="auth-hint">Shown below the directions. Leave blank to hide this section.</p>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>Time &amp; servings</legend>
        <div className="form-row">
          {textField('servings', 'Servings', '4 servings')}
          {textField('total_time', 'Total Time', '45 min')}
        </div>
        <div className="form-row">
          {textField('prep_time', 'Prep Time', '15 min')}
          {textField('cook_time', 'Cook Time', '30 min')}
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>About this recipe</legend>
        {textField('subtitle', 'Subtitle', 'A short subtitle')}
        {textField('author', 'Author', 'Recipe author')}
        <div className="form-group">
          <label htmlFor={id('description')}>Description</label>
          <textarea id={id('description')} name="description" value={formData.description} onChange={onFieldChange} placeholder="A short description of the recipe" />
        </div>
        {textField('tags', 'Tags', 'Comma-separated, e.g. Italian, dinner, pasta, weeknight')}
      </fieldset>

      <fieldset className="form-section">
        <legend>Photo</legend>
        {existingPhoto && !removePhoto && (
          <img src={existingPhoto.path} alt={existingPhoto.title} className="form-photo-preview" />
        )}
        {existingPhoto && onRemovePhotoChange && (
          <div className="form-group">
            <label className="checkbox-label">
              <input type="checkbox" checked={removePhoto} onChange={(e) => onRemovePhotoChange(e.target.checked)} />
              Remove photo
            </label>
          </div>
        )}
        <div className="form-group">
          <label htmlFor={id('photo')}>{existingPhoto ? 'Replace with a new photo' : 'Add a photo'}</label>
          <input
            id={id('photo')}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/tiff,image/avif,.heic,.heif,.jxl,.tif,.tiff"
            onChange={(e) => {
              const file = e.target.files[0] || null;
              setHasNewPhoto(!!file);
              onPhotoFileChange(file);
            }}
          />
        </div>
        {(showingPhoto || formData.image_credit) && textField('image_credit', 'Photo Credit', 'Who took the photo')}
      </fieldset>

      <fieldset className="form-section">
        <legend>Source</legend>
        {textField('url', 'Web address', 'https://example.com/recipe', { type: 'url' })}
        {textField('source_file', 'Source File', 'e.g., Cookbook.pdf')}
      </fieldset>

      {isNewRecipe && (
        <fieldset className="form-section">
          <legend>Your take</legend>
          <div className="form-group">
            <label>Your Rating</label>
            <StarRating rating={formData.rating} onChange={handleRatingChange} />
          </div>
          <div className="form-group">
            <label htmlFor={id('notes')}>Your Notes</label>
            <textarea id={id('notes')} name="notes" value={formData.notes} onChange={onFieldChange} placeholder="Tips, variations, or notes" />
            <p className="auth-hint">Posted as your first comment. Others can add their own once the recipe is saved.</p>
          </div>
        </fieldset>
      )}

      {/* Rarely needed, so tucked away unless the recipe already has some. */}
      <details className="form-section form-details" open={hasNutrition || undefined}>
        <summary>Nutrition (optional)</summary>
        <NutritionFieldEditor formData={formData} onFieldChange={onFieldChange} onApplyNutrition={handleApplyNutrition} />
      </details>
    </>
  );
}

export default RecipeFormFields;
