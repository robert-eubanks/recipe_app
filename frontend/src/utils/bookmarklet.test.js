import { buildBookmarklet, readBrowserImport, BROWSER_IMPORT_KEY } from './bookmarklet';

const RECIPE = { '@type': 'Recipe', name: 'Short Ribs', recipeIngredient: ['ribs'], review: [{ text: 'great' }] };

// Runs the bookmarklet on a fake page and returns the address it opened.
function runOn(html, canonical) {
  document.head.innerHTML = canonical ? `<link rel="canonical" href="${canonical}">` : '';
  document.body.innerHTML = html;
  const opened = [];
  const alerts = [];
  const open = vi.spyOn(window, 'open').mockImplementation((url) => { opened.push(url); return null; });
  const alert = vi.spyOn(window, 'alert').mockImplementation((msg) => { alerts.push(msg); });
  const source = decodeURIComponent(buildBookmarklet('https://box.example').slice('javascript:'.length));
  // eslint-disable-next-line no-new-func
  new Function(source)();
  open.mockRestore(); alert.mockRestore();
  return { opened, alerts };
}
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

test('the bookmarklet opens Import with the page recipe in the address fragment', () => {
  const { opened } = runOn(ld({ '@graph': [{ '@type': 'WebPage' }, RECIPE] }), 'https://cooking.example.com/recipes/1-ribs');
  expect(opened).toHaveLength(1);
  const [base, fragment] = opened[0].split('#');
  expect(base).toBe('https://box.example/import');
  const sent = readBrowserImport(`#${fragment}`);
  expect(sent.url).toBe('https://cooking.example.com/recipes/1-ribs');
  expect(sent.recipe.name).toBe('Short Ribs');
  expect(sent.recipe.review).toBeUndefined(); // reader reviews are left behind
});

test('it skips broken JSON-LD blocks and says so when a page has no recipe', () => {
  expect(runOn('<script type="application/ld+json">{not json</script>' + ld([RECIPE])).opened).toHaveLength(1);
  const none = runOn(ld({ '@type': 'Article' }));
  expect(none.opened).toHaveLength(0);
  expect(none.alerts[0]).toMatch(/no recipe found/);
});

test('reading the fragment: nothing there, unreadable, or good', () => {
  expect(readBrowserImport('')).toBeNull();
  expect(readBrowserImport('#other=1')).toBeNull();
  expect(readBrowserImport(`#${BROWSER_IMPORT_KEY}=%7Bbad`)).toEqual({ error: true });
  expect(readBrowserImport(`#${BROWSER_IMPORT_KEY}=${encodeURIComponent(JSON.stringify({ url: 'u', recipe: RECIPE }))}`).recipe.name).toBe('Short Ribs');
});
