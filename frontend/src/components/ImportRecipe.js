import React, { useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';
import RecipeFormFields from './RecipeFormFields';
import { useRecipeFormState, buildRecipeFormData } from '../hooks/useRecipeFormState';
import { useLeaveGuard } from '../utils/router';

function hasUsableContent(recipe) {
  return !!(recipe && (recipe.title || (recipe.ingredients && recipe.ingredients.length) || (recipe.instructions && recipe.instructions.length)));
}

function ImportRecipe({ categories, onSubmit, onCancel, onStartManualEntry }) {
  const [mode, setMode] = useState('choose'); // 'choose' | 'loading' | 'review' | 'failed'
  const [urlInput, setUrlInput] = useState('');
  const [fileInput, setFileInput] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const form = useRecipeFormState();
  const { formData, setFormData, cleanFormData } = form;

  const handleImportResponse = (result) => {
    setImportResult(result);
    if (hasUsableContent(result.recipe)) {
      setFormData(buildRecipeFormData(result.recipe));
      setMode('review');
    } else {
      setMode('failed');
    }
  };

  const handleUrlSubmit = async (e) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setMode('loading');
    setLoadError(null);
    try {
      const res = await axios.post('/api/import/url', { url: urlInput.trim() });
      handleImportResponse(res.data);
    } catch (err) {
      setLoadError(describeError(err, 'Import failed'));
      setMode('choose');
    }
  };

  const handleFileSubmit = async (e) => {
    e.preventDefault();
    if (!fileInput) return;
    setMode('loading');
    setLoadError(null);
    try {
      const fd = new FormData();
      fd.append('file', fileInput);
      const res = await axios.post('/api/import/file', fd);
      handleImportResponse(res.data);
    } catch (err) {
      setLoadError(describeError(err, 'Import failed'));
      setMode('choose');
    }
  };

  // An imported draft being reviewed is unsaved work, even before any edits.
  useLeaveGuard(mode === 'review');

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSubmit(cleanFormData(), photoFile, importResult.image);
    } finally {
      setSaving(false);
    }
  };

  const renderFeedback = () => (
    <>
      {importResult.errors.length > 0 && (
        <div className="error-message">
          <strong>Couldn't fully import this recipe:</strong>
          <ul>{importResult.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </div>
      )}
      {importResult.warnings.length > 0 && (
        <div className="import-warnings">
          <strong>Please review:</strong>
          <ul>{importResult.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
    </>
  );

  if (mode === 'review') {
    return (
      <form onSubmit={handleSave} className="recipe-detail">
        <h2>Review Imported Recipe</h2>
        {renderFeedback()}
        <RecipeFormFields
          form={form}
          categories={categories}
          onPhotoFileChange={setPhotoFile}
          isNewRecipe
          existingPhoto={importResult.image ? { path: importResult.image.url, title: formData.title } : null}
        />

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save Recipe'}</button>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        </div>
      </form>
    );
  }

  if (mode === 'failed') {
    return (
      <div className="recipe-detail">
        <h2>Import Recipe</h2>
        {renderFeedback()}
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={() => { setMode('choose'); setImportResult(null); }}>
            Try Again
          </button>
          <button type="button" className="btn btn-secondary" onClick={onStartManualEntry}>
            Start Manual Entry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="recipe-detail">
      <h2>Import Recipe</h2>

      {loadError && <div className="error-message">{loadError}</div>}
      {mode === 'loading' && <div className="loading">Importing...</div>}

      <form onSubmit={handleUrlSubmit}>
        <div className="form-group">
          <label>From a website URL</label>
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com/recipe"
            disabled={mode === 'loading'}
          />
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={mode === 'loading' || !urlInput.trim()}>
            Import from URL
          </button>
        </div>
      </form>

      <form onSubmit={handleFileSubmit}>
        <div className="form-group">
          <label>From a file (.pdf or .webloc)</label>
          <input
            type="file"
            accept=".pdf,.webloc"
            onChange={(e) => setFileInput(e.target.files[0] || null)}
            disabled={mode === 'loading'}
          />
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={mode === 'loading' || !fileInput}>
            Import File
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

export default ImportRecipe;
