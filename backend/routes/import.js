const express = require('express');
const path = require('path');
const multer = require('multer');
const { fetchAndParseRecipeUrl, parseBrowserRecipe, extractUrlFromWebloc, parsePdfText } = require('../import-helpers');

const MAX_IMPORT_FILE_MB = 15;

// Import routes answer with a "draft" ({ ok, recipe, image, warnings, errors })
// that the form lets the person review before it is saved the normal way.
function createImportRouter({ db }) {
  const router = express.Router();
  // Import files (.pdf/.webloc) stay in memory and are never written to disk.
  const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMPORT_FILE_MB * 1024 * 1024 } });

  const failed = (...errors) => ({ ok: false, recipe: {}, image: null, warnings: [], errors });
  const unexpected = (res, err) => {
    console.error('Import failed', err);
    res.status(500).json(failed('Something went wrong while importing. Please try again.'));
  };

  // If the draft's recipe has a source URL that's already in the DB, flag it
  // as a warning rather than blocking — the user decides whether to proceed.
  async function flagDuplicateUrl(result) {
    const url = result?.recipe?.url;
    if (!url) return result;
    const existing = await db.get('SELECT id, title FROM recipes WHERE url = ?', [url]);
    if (existing) result.warnings.push(`A recipe with this URL already exists: "${existing.title}" (id ${existing.id})`);
    return result;
  }

  // Parse a recipe from a URL (schema.org/Recipe JSON-LD). Does not write to the DB.
  router.post('/import/url', async (req, res) => {
    try {
      const categories = await db.all('SELECT * FROM categories');
      const result = await fetchAndParseRecipeUrl(typeof req.body?.url === 'string' ? req.body.url.trim() : '', categories);
      res.json(await flagDuplicateUrl(result));
    } catch (err) {
      unexpected(res, err);
    }
  });

  // A recipe the person's browser read from a page they have open (the
  // bookmarklet): { url, recipe } where recipe is that page's JSON-LD. Used for
  // sites that refuse server requests. Fetches nothing; does not write to the DB.
  router.post('/import/browser', async (req, res) => {
    try {
      const categories = await db.all('SELECT * FROM categories');
      res.json(await flagDuplicateUrl(parseBrowserRecipe(req.body?.recipe, req.body?.url, categories)));
    } catch (err) {
      unexpected(res, err);
    }
  });

  router.post('/import/file', importUpload.single('file'), async (req, res) => {
    try {
      if (!req.file) return res.json(failed('No file provided'));
      const ext = path.extname(req.file.originalname).toLowerCase();
      const categories = await db.all('SELECT * FROM categories');

      if (ext === '.webloc') {
        const url = extractUrlFromWebloc(req.file.buffer.toString('utf8'));
        if (!url) return res.json(failed("Couldn't find a URL inside this .webloc file"));
        return res.json(await flagDuplicateUrl(await fetchAndParseRecipeUrl(url, categories)));
      }

      if (ext === '.pdf') {
        const { PDFParse } = require('pdf-parse');
        const parser = new PDFParse({ data: req.file.buffer });
        let text;
        try {
          text = (await parser.getText()).text;
        } finally {
          await parser.destroy().catch(() => {});
        }
        const { recipe, warnings, errors } = parsePdfText(text, req.file.originalname, categories);
        const hasUsableData = (recipe.ingredients && recipe.ingredients.length) || (recipe.instructions && recipe.instructions.length);
        return res.json(await flagDuplicateUrl({ ok: !!hasUsableData && errors.length === 0, recipe, image: null, warnings, errors }));
      }

      return res.json(failed('Unsupported file type — please upload a .pdf or .webloc file'));
    } catch (err) {
      unexpected(res, err);
    }
  });

  return router;
}

module.exports = { createImportRouter, MAX_IMPORT_FILE_MB };
