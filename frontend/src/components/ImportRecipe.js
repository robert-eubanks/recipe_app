import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';
import RecipeFormFields from './RecipeFormFields';
import { useRecipeFormState, buildRecipeFormData } from '../hooks/useRecipeFormState';
import { useLeaveGuard } from '../utils/router';
import { buildBookmarklet, readBrowserImport, clearBrowserImport } from '../utils/bookmarklet';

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

  // Opened by the bookmarklet: the recipe from the page the person was on is in
  // the address. Read it once, take it out of the address, and import it.
  const browserImportRead = useRef(false);
  useEffect(() => {
    if (browserImportRead.current) return;
    browserImportRead.current = true;
    const sent = readBrowserImport();
    if (!sent) return;
    clearBrowserImport();
    if (sent.error) {
      setLoadError("Couldn't read the recipe the bookmark sent. Try clicking it again on the recipe page.");
      return;
    }
    setMode('loading');
    axios.post('/api/import/browser', { url: sent.url, recipe: sent.recipe })
      .then((res) => handleImportResponse(res.data))
      .catch((err) => { setLoadError(describeError(err, 'Import failed')); setMode('choose'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

      <BookmarkletHelp />
    </div>
  );
}

// For sites that block importing by URL (NYT Cooking): a bookmark that sends
// the recipe on the page you're looking at. React won't render a javascript:
// link, so its address is set directly; clicking it here does nothing.
function BookmarkletHelp() {
  const link = useRef(null);
  useEffect(() => {
    link.current?.setAttribute('href', buildBookmarklet(window.location.origin));
  }, []);
  return (
    <section className="bookmarklet-help" aria-labelledby="bookmarklet-heading">
      <h3 id="bookmarklet-heading">From a site that blocks importing</h3>
      <p>
        Some sites, like NYT Cooking, turn away imports by URL. For those, use this bookmark: open the
        recipe in your browser, signed in as usual, and click it. It sends the recipe on your screen here to review.
      </p>
      <p>
        <a ref={link} className="bookmarklet-link" onClick={(e) => e.preventDefault()} title="Drag me to your bookmarks bar">
          Save to Second Helpings
        </a>
        <span className="bookmarklet-hint">← drag this to your bookmarks bar</span>
      </p>
      <details>
        <summary>On an iPhone or iPad</summary>
        <p>
          Bookmark any page in Safari, then edit that bookmark: name it “Save to Second Helpings” and
          replace its address with the text below. To use it, open a recipe and pick the bookmark from your bookmarks.
        </p>
        <BookmarkletCode />
      </details>
    </section>
  );
}

function BookmarkletCode() {
  const [copied, setCopied] = useState(false);
  const code = buildBookmarklet(window.location.origin);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <div className="bookmarklet-code">
      <textarea readOnly rows={3} value={code} onFocus={(e) => e.target.select()} aria-label="Bookmark address" />
      <button type="button" className="btn btn-secondary btn-small" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

export default ImportRecipe;
