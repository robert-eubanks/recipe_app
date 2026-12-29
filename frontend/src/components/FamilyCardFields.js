import React, { useId } from 'react';
import ListFieldEditor from './ListFieldEditor';
import CardStylePicker from './family/CardStylePicker';
import { parseIngredients, parseInstructions } from '../utils/parseList';

const SCAN_TYPES = 'image/jpeg,image/png,image/webp,image/gif,image/tiff,image/avif,.heic,.heif,.jxl,.tif,.tiff';

// The fields of a family index card, in the order the card is written: the
// title and category, what it is, what goes in it, how to make it, any notes,
// and who it came from. Uses the same form state as the full recipe form, so
// switching between the two never loses what was typed.
function FamilyCardFields({ form, categories, onScanFileChange, onUseFullForm }) {
  const { formData, hasSections, handleInputChange: onFieldChange } = form;
  const uid = useId();
  const id = (name) => `${uid}-${name}`;

  const shared = {
    hasSections: false,
    section: null,
    onArrayChange: form.handleArrayChange,
    onAddArrayItem: form.handleAddArrayItem,
    onRemoveArrayItem: form.handleRemoveArrayItem,
    onInsertArrayItem: form.handleInsertArrayItem,
    onMoveArrayItem: form.handleMoveArrayItem,
    onSetArray: form.handleSetArray,
  };

  return (
    <>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor={id('title')}>Title *</label>
          <input id={id('title')} type="text" name="title" value={formData.title} onChange={onFieldChange} placeholder="Recipe name" required />
        </div>
        <div className="form-group">
          <label htmlFor={id('category_id')}>Category *</label>
          <select id={id('category_id')} name="category_id" value={formData.category_id || ''} onChange={onFieldChange} required>
            <option value="">-- Select Category --</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </select>
          <p className="auth-hint">The divider it's filed behind in your recipe box.</p>
        </div>
      </div>

      <div className="form-group">
        <label htmlFor={id('description')}>Description</label>
        <textarea id={id('description')} name="description" value={formData.description} onChange={onFieldChange} placeholder="A line or two about it, such as who always brought it" />
      </div>

      {hasSections ? (
        <div className="form-group family-sections-note">
          <p>This recipe has sub-recipes (such as a cake and its icing), which an index card doesn't show.</p>
          <button type="button" className="btn btn-secondary" onClick={onUseFullForm}>Edit them on the full form</button>
        </div>
      ) : (
        <>
          <ListFieldEditor
            {...shared}
            label="Ingredients *"
            name="ingredients"
            itemNoun="ingredient"
            items={formData.ingredients}
            parse={parseIngredients}
            placeholder="e.g., 2 cups flour"
            pastePlaceholder={'2 cups all-purpose flour\n1 tsp salt\n3 tablespoons butter, melted'}
            pasteHint="One ingredient per line."
            addLabel="+ Add Ingredient"
          />
          <ListFieldEditor
            {...shared}
            label="Directions"
            name="instructions"
            itemNoun="step"
            items={formData.instructions}
            parse={parseInstructions}
            placeholder="What to do next"
            pastePlaceholder={'Cream the butter and sugar.\nAdd the eggs one at a time.\nBake at 350 for 40 minutes.'}
            pasteHint="One step per line."
            addLabel="+ Add Step"
            multiline
          />
        </>
      )}

      <div className="form-group">
        <label htmlFor={id('tips')}>Notes</label>
        <textarea id={id('tips')} name="tips" value={formData.tips} onChange={onFieldChange} placeholder="Things to remember, such as &quot;cool only five minutes&quot;" />
      </div>

      <div className="form-group">
        <label htmlFor={id('author')}>Author</label>
        <input id={id('author')} type="text" name="author" value={formData.author} onChange={onFieldChange} placeholder="Whose recipe it is" />
        <p className="auth-hint">Whose recipe it is, such as Grandma Ruth. It goes in your box either way.</p>
      </div>

      <CardStylePicker
        value={formData.card_style}
        onChange={(value) => onFieldChange({ target: { name: 'card_style', value } })}
        title={formData.title}
        ingredients={formData.ingredients}
      />

      {onScanFileChange && (
        <div className="form-group family-scan">
          <label htmlFor={id('scan')}>Scan or photo of the original card (optional)</label>
          <input id={id('scan')} type="file" accept={SCAN_TYPES} onChange={(e) => onScanFileChange(e.target.files[0] || null)} />
          <p className="auth-hint">Shown on the back of the card, so the original handwriting is kept.</p>
        </div>
      )}
    </>
  );
}

export default FamilyCardFields;
