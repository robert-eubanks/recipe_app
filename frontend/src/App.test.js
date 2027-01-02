import React, { act } from 'react';
import axios from 'axios';
import App from './App';
import { AuthContext } from './components/AuthGate';
import { mount, click, type, submit, flush, byText } from './testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const daysAgo = (n) => {
  const d = new Date(Date.now() - n * 86400000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

const categories = [{ id: 1, name: 'Soup' }, { id: 2, name: 'Dessert' }];

// 12 recipes, id 1 oldest. Ids 11/12 are the newest.
const recipes = Array.from({ length: 12 }, (_, i) => {
  const id = i + 1;
  return {
    id,
    title: `Recipe ${id}`,
    category_id: id % 2 ? 1 : 2,
    category_name: id % 2 ? 'Soup' : 'Dessert',
    image_path: null,
    created_at: daysAgo(100 - id),
    cook_count: 0,
    ingredients: [],
    instructions: [],
    tags: [],
  };
});
// Old (outside 2 months) and already-cooked recipes for the "new & not cooked" link
recipes.push({ ...recipes[0], id: 20, title: 'Ancient', created_at: daysAgo(200) });
recipes.push({ ...recipes[0], id: 21, title: 'Fresh but cooked', created_at: daysAgo(3), cook_count: 2 });
recipes.push({ ...recipes[0], id: 22, title: 'Fresh and new', created_at: daysAgo(2), cook_count: 0 });

let view;

async function renderApp() {
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: recipes });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  view = mount(<App />);
  await flush();
}

const cardTitles = () =>
  [...view.container.querySelectorAll('.recipe-card-title')].map((el) => el.textContent);

// Most tests here are about navigation, not the cooked filter, and most fixture
// recipes were never cooked, so they start with the filter on "All". The filter
// tests at the end clear this to get the real default.
beforeEach(() => {
  localStorage.setItem('recipe-cooked-filter', 'all');
});

afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
  localStorage.clear(); // the remembered sort order
  sessionStorage.clear(); // the list Previous / Next steps through
});

test('header shows the new title and no subtitle', async () => {
  await renderApp();
  const header = view.container.querySelector('.app-header');
  expect(header.textContent).toContain('Second Helpings');
  expect(header.textContent).not.toContain('Manage your recipe collection');
  expect(header.querySelector('input[type="text"]')).not.toBeNull();
});

test('default view is the 10 most recently added recipes, newest first', async () => {
  await renderApp();
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Recently added');
  const titles = cardTitles();
  expect(titles).toHaveLength(10);
  expect(titles[0]).toBe('Fresh and new');
  expect(titles[1]).toBe('Fresh but cooked');
  expect(titles).not.toContain('Ancient');
});

test('sidebar lists categories and filters the grid by category', async () => {
  await renderApp();
  const sidebar = view.container.querySelector('.sidebar');
  expect(byText(sidebar, 'button', 'Soup')).toBeDefined();
  click(byText(sidebar, 'button', 'Dessert'));
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Dessert');
  const titles = cardTitles();
  expect(titles.length).toBeGreaterThan(0);
  expect(titles).toEqual(expect.arrayContaining(['Recipe 2']));
  expect(titles).not.toContain('Recipe 1');
});

test('"New & not cooked" shows only recent, never-cooked recipes', async () => {
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'New & not cooked'));
  const titles = cardTitles();
  expect(titles).toContain('Fresh and new');
  expect(titles).not.toContain('Fresh but cooked');
  expect(titles).not.toContain('Ancient');
});

test('Add recipe and Import are visible buttons in the header', async () => {
  await renderApp();
  const header = view.container.querySelector('.app-header');
  expect(byText(header, 'button', 'Import')).toBeDefined();
  click(byText(header, 'button', '+ Add recipe'));
  expect(window.location.pathname).toBe('/add');
  expect(view.container.querySelector('.browse-heading')).toBeNull();
  expect(view.container.querySelector('.main-content form')).not.toBeNull();
});

test('All recipes lists everything, sorted by name by default, and the sort can change', async () => {
  window.history.replaceState(null, '', '/');
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'All recipes'));
  expect(view.container.querySelector('.browse-heading').textContent).toBe(`All recipes (${recipes.length})`);
  expect(cardTitles()).toHaveLength(recipes.length);
  expect(cardTitles()[0]).toBe('Ancient');

  const select = view.container.querySelector('.sort-control select');
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  act(() => {
    setter.call(select, 'newest');
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(cardTitles()[0]).toBe('Fresh and new');
});

test('home links on to every recipe when there are more than it shows', async () => {
  window.history.replaceState(null, '', '/');
  await renderApp();
  click(byText(view.container, 'button', 'Browse all recipes'));
  expect(window.location.pathname).toBe('/all');
});

test('recipes without a category get their own sidebar link', async () => {
  const withLoose = [...recipes, { ...recipes[0], id: 30, title: 'Loose', category_id: null, category_name: null }];
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: withLoose });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    return Promise.resolve({ data: [] });
  });
  window.history.replaceState(null, '', '/');
  view = mount(<App />);
  await flush();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Uncategorized'));
  expect(cardTitles()).toEqual(['Loose']);
});

test('on small screens the browse list opens and closes, and closes after choosing', async () => {
  await renderApp();
  const sidebar = view.container.querySelector('.sidebar');
  const toggle = view.container.querySelector('.sidebar-toggle');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  click(toggle);
  expect(sidebar.classList.contains('sidebar-open')).toBe(true);
  click(byText(sidebar, 'button', 'Soup'));
  expect(sidebar.classList.contains('sidebar-open')).toBe(false);
});

test('header search calls the API and shows results in the grid', async () => {
  await renderApp();
  axios.get.mockImplementation((url) =>
    url === '/api/search' ? Promise.resolve({ data: [recipes[4]] }) : Promise.resolve({ data: [] })
  );
  type(view.container.querySelector('.app-header input[type="text"]'), 'five');
  submit(view.container.querySelector('.app-header form'));
  await flush();
  expect(axios.get).toHaveBeenCalledWith('/api/search', { params: { q: 'five' } });
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Search results (1)');
  expect(cardTitles()).toEqual(['Recipe 5']);
});

test('opening a card shows the recipe with a back link to the grid', async () => {
  await renderApp();
  click(view.container.querySelectorAll('.recipe-card')[0]);
  expect(view.container.querySelector('.browse-heading')).toBeNull();
  click(byText(view.container, 'button', '← Back to list'));
  expect(view.container.querySelector('.browse-heading')).not.toBeNull();
});

// ---- addresses ----

const goTo = async (path) => {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await flush();
};

test('opening a recipe puts it in the address bar, and Back returns to the list you came from', async () => {
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Dessert'));
  expect(window.location.pathname).toBe('/category/2');
  click(view.container.querySelectorAll('.recipe-card')[0]);
  expect(window.location.pathname).toMatch(/^\/recipe\/\d+$/);
  click(byText(view.container, 'button', '← Back to list'));
  expect(window.location.pathname).toBe('/category/2');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Dessert');
});

test('a link straight to a recipe opens it', async () => {
  window.history.replaceState(null, '', '/recipe/5');
  await renderApp();
  expect(view.container.querySelector('.recipe-detail-wrapper')).not.toBeNull();
  expect(view.container.textContent).toContain('Recipe 5');
});

test('a link to a recipe that does not exist says so', async () => {
  window.history.replaceState(null, '', '/recipe/9999');
  await renderApp();
  expect(view.container.textContent).toMatch(/could not be found/);
});

test('the browser Back button moves between screens', async () => {
  await renderApp();
  await goTo('/category/1');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Soup');
  await goTo('/new-uncooked');
  expect(view.container.querySelector('.browse-heading').textContent).toMatch(/not yet cooked/);
  await goTo('/category/1');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Soup');
});

test('a search lives in the address, fills the search box, and Clear goes back to the list before it', async () => {
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Soup'));
  axios.get.mockImplementation((url) => (url === '/api/search' ? Promise.resolve({ data: [recipes[4]] }) : Promise.resolve({ data: [] })));
  type(view.container.querySelector('.app-header input[type="text"]'), 'five');
  submit(view.container.querySelector('.app-header form'));
  await flush();
  expect(window.location.pathname + window.location.search).toBe('/search?q=five');
  expect(view.container.querySelector('.app-header input[type="text"]').value).toBe('five');

  click(byText(view.container.querySelector('.app-header'), 'button', 'Clear'));
  expect(window.location.pathname).toBe('/category/1');
  expect(view.container.querySelector('.app-header input[type="text"]').value).toBe('');
});

test('the people page is only for administrators', async () => {
  window.history.replaceState(null, '', '/people');
  await renderApp();
  expect(view.container.querySelector('.browse-heading')).not.toBeNull();
});

test('the Index link in the left nav shows every recipe by name and by category', async () => {
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Index'));
  expect(window.location.pathname).toBe('/index');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Index');
  expect(view.container.querySelector('.recipe-index')).not.toBeNull();
  expect(view.container.querySelectorAll('.index-section-heading')).toHaveLength(2);
  click(view.container.querySelector('.index-entry'));
  expect(window.location.pathname).toMatch(/^\/recipe\/\d+$/);
  click(byText(view.container, 'button', '← Back to list'));
  expect(window.location.pathname).toBe('/index');
});

// ---- unsaved changes ----

const goHome = () => click(view.container.querySelector('.app-title'));

test('leaving a half-written new recipe asks first; saying no stays on the form', async () => {
  window.history.replaceState(null, '', '/add');
  await renderApp();
  type(view.container.querySelector('input[name="title"]'), 'Half a recipe');
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  goHome();
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe('/add');
  expect(view.container.querySelector('input[name="title"]').value).toBe('Half a recipe');

  window.confirm.mockReturnValue(true);
  goHome();
  expect(window.location.pathname).toBe('/');
});

test('the back button asks too, and saying no puts the address back', async () => {
  window.history.replaceState(null, '', '/');
  await renderApp();
  click(byText(view.container, 'button', '+ Add recipe'));
  type(view.container.querySelector('input[name="title"]'), 'Unsaved');
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  window.history.replaceState(null, '', '/'); // what pressing Back does to the address
  window.dispatchEvent(new PopStateEvent('popstate'));
  await flush();
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe('/add');
  expect(view.container.querySelector('input[name="title"]').value).toBe('Unsaved');
});

test('an untouched form leaves without asking', async () => {
  window.history.replaceState(null, '', '/add');
  await renderApp();
  vi.spyOn(window, 'confirm');
  goHome();
  expect(window.confirm).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe('/');
});

test('after a successful add, moving on does not ask', async () => {
  window.history.replaceState(null, '', '/add');
  await renderApp();
  axios.post.mockResolvedValue({ data: { id: 99 } });
  vi.spyOn(window, 'confirm');
  type(view.container.querySelector('input[name="title"]'), 'New dish');
  submit(view.container.querySelector('form.recipe-detail'));
  await flush();
  expect(window.confirm).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe('/recipe/99');
});

// Serves `recipes` until `saved` is set, then whatever that returns.
async function renderWithSave(path, saved) {
  let list = [...recipes];
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return list instanceof Error ? Promise.reject(list) : Promise.resolve({ data: list });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  const save = () => { list = saved; return Promise.resolve({ data: { id: 99 } }); };
  axios.post.mockImplementation(save);
  axios.put.mockImplementation(save);
  window.history.replaceState(null, '', path);
  view = mount(<App />);
  await flush();
}
const savedNotice = () => view.container.querySelector('.saved-notice');

test('a new recipe opens after saving and says so, even though the lists hide uncooked recipes', async () => {
  localStorage.clear(); // the default "Cooked" filter
  await renderWithSave('/add', [...recipes, { ...recipes[0], id: 99, title: 'New dish' }]);
  type(view.container.querySelector('input[name="title"]'), 'New dish');
  submit(view.container.querySelector('form.recipe-detail'));
  await flush();
  expect(window.location.pathname).toBe('/recipe/99');
  expect(view.container.querySelector('.recipe-detail-wrapper').textContent).toContain('New dish');
  expect(savedNotice().textContent).toContain('Recipe added');
  click(byText(view.container, 'button', '← Back to list'));
  expect(savedNotice()).toBeNull();
});

test('if the recipes cannot be reloaded after adding, it shows that error, not "could not be found"', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await renderWithSave('/add', new Error('offline'));
  type(view.container.querySelector('input[name="title"]'), 'New dish');
  submit(view.container.querySelector('form.recipe-detail'));
  await flush();
  expect(window.location.pathname).toBe('/');
  expect(view.container.querySelector('.error-message')).not.toBeNull();
  expect(savedNotice()).toBeNull();
});

test('saving an edit stays on the recipe and says so', async () => {
  const editable = { ...recipes[0], id: 98, title: 'Before', can_edit: true, rating_count: 0 };
  recipes.push(editable);
  try {
    await renderWithSave('/recipe/98', [{ ...editable, title: 'After' }]);
  } finally {
    recipes.pop();
  }
  click(byText(view.container, 'button', 'Edit'));
  type(view.container.querySelector('input[name="title"]'), 'After');
  submit(view.container.querySelector('form.recipe-detail'));
  await flush();
  expect(view.container.querySelector('form.recipe-detail')).toBeNull();
  expect(view.container.querySelector('.recipe-detail-wrapper').textContent).toContain('After');
  expect(savedNotice().textContent).toContain('Changes saved');
});

test('a failed edit stays open and shows the error', async () => {
  const editable = { ...recipes[0], can_edit: true, rating_count: 0, title: 'Recipe 1' };
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: [editable, ...recipes.slice(1)] });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  window.history.replaceState(null, '', '/recipe/1');
  view = mount(<App />);
  await flush();
  click(byText(view.container, 'button', 'Edit'));
  type(view.container.querySelector('input[name="title"]'), 'Recipe 1, improved');
  axios.put.mockRejectedValue({ response: { status: 400, data: { error: 'The source link must start with http:// or https://' } } });
  submit(view.container.querySelector('form.recipe-detail'));
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toMatch(/source link/);
  expect(view.container.querySelector('input[name="title"]').value).toBe('Recipe 1, improved');
});

// ---- the Cooked / Not cooked yet / All filter ----

const filterButton = (label) => byText(view.container.querySelector('.cooked-filter'), 'button', label);
const pressed = () => view.container.querySelector('.cooked-filter [aria-pressed="true"]').textContent;

test('lists show only cooked recipes by default', async () => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'All recipes'));
  expect(pressed()).toBe('Cooked');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('All recipes (1)');
  expect(cardTitles()).toEqual(['Fresh but cooked']);
});

test('the filter switches to not-cooked or everything, and is remembered', async () => {
  localStorage.clear();
  window.history.replaceState(null, '', '/all');
  await renderApp();
  click(filterButton('Not cooked yet'));
  expect(cardTitles()).toHaveLength(recipes.length - 1);
  expect(cardTitles()).not.toContain('Fresh but cooked');
  click(filterButton('All'));
  expect(cardTitles()).toHaveLength(recipes.length);
  expect(localStorage.getItem('recipe-cooked-filter')).toBe('all');

  view.unmount();
  await renderApp();
  expect(pressed()).toBe('All');
});

test('the same filter applies to a category, the recipe box and the index, but search shows every match', async () => {
  localStorage.clear();
  const boxed = recipes.map((r) => ({ ...r, in_my_box: r.id === 21 || r.id === 22 }));
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: boxed });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url === '/api/search') return Promise.resolve({ data: boxed.filter((r) => r.id >= 21) });
    return Promise.resolve({ data: [] });
  });
  window.history.replaceState(null, '', '/box');
  view = mount(<App />);
  await flush();
  expect(cardTitles()).toEqual(['Fresh but cooked']);
  click(filterButton('Not cooked yet'));
  expect(cardTitles()).toEqual(['Fresh and new']);
  expect(view.container.querySelector('.browse-heading').textContent).toBe('My recipe box (1)');

  click(byText(view.container.querySelector('.sidebar'), 'button', 'Index'));
  expect(view.container.querySelector('.recipe-index').textContent).not.toContain('Fresh but cooked');

  click(filterButton('Cooked'));
  type(view.container.querySelector('.app-header input[type="text"]'), 'fresh');
  submit(view.container.querySelector('.app-header form'));
  await flush();
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Search results (2)');
  expect(cardTitles()).toEqual(['Fresh but cooked', 'Fresh and new']);
  expect(view.container.querySelector('.cooked-filter')).toBeNull();
});

test('home shows what was just added, cooked or not', async () => {
  localStorage.clear(); // the default "Cooked" filter
  await renderApp();
  expect(cardTitles()).toHaveLength(10);
  expect(cardTitles()[0]).toBe('Fresh and new');
  expect(view.container.querySelector('.cooked-filter')).toBeNull();
});

test('a recipe opens at the top, and Back returns to the same place in the list', async () => {
  window.history.replaceState(null, '', '/all');
  await renderApp();
  const main = view.container.querySelector('.main-content');
  main.scrollTop = 640;
  main.dispatchEvent(new Event('scroll'));
  click(view.container.querySelectorAll('.recipe-card')[8]);
  expect(main.scrollTop).toBe(0);
  main.scrollTop = 300;
  main.dispatchEvent(new Event('scroll'));
  click(view.container.querySelector('.recipe-nav-next'));
  expect(main.scrollTop).toBe(0);
  click(byText(view.container, 'button', '← Back to list'));
  expect(main.scrollTop).toBe(640);
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Soup')); // a different list
  expect(main.scrollTop).toBe(0);
});

test('on small screens the search box opens from its button, and stays open for a search', async () => {
  await renderApp();
  const box = () => view.container.querySelector('.search-container').classList.contains('search-open');
  expect(box()).toBe(false);
  click(view.container.querySelector('.search-toggle'));
  expect(box()).toBe(true);
  expect(document.activeElement).toBe(view.container.querySelector('.search-input'));
  axios.get.mockResolvedValue({ data: [] });
  await goTo('/search?q=soup');
  expect(box()).toBe(true);
  await goTo('/all');
  expect(box()).toBe(false);
});

test('deleting names the recipe it is about to delete', async () => {
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: [{ ...recipes[0], can_edit: true }] });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  window.history.replaceState(null, '', '/recipe/1');
  view = mount(<App />);
  await flush();
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  click(byText(view.container, 'button', 'Delete'));
  expect(window.confirm.mock.calls[0][0]).toContain('"Recipe 1"');
  expect(axios.delete).not.toHaveBeenCalled();
});

test('when the filter hides everything in a list, it says how to see them', async () => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Dessert')); // nothing cooked
  expect(cardTitles()).toEqual([]);
  expect(view.container.querySelector('.recipe-grid-empty').textContent).toContain('Choose "All" or "Not cooked yet"');
  expect(view.container.querySelector('.cooked-filter')).not.toBeNull(); // still there to switch back
});

test('"New & not cooked" has no cooked filter', async () => {
  localStorage.clear();
  await renderApp();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'New & not cooked'));
  expect(cardTitles()).toContain('Fresh and new');
  expect(view.container.querySelector('.cooked-filter')).toBeNull();
});

test('a recipe marked "We\'ve made this" counts as cooked in the lists', async () => {
  localStorage.clear();
  const marked = recipes.map((r) => (r.id === 22 ? { ...r, made_before_count: 1 } : r));
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: marked });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    return Promise.resolve({ data: [] });
  });
  window.history.replaceState(null, '', '/all');
  view = mount(<App />);
  await flush();
  expect(cardTitles()).toEqual(['Fresh and new', 'Fresh but cooked']);
  click(byText(view.container.querySelector('.sidebar'), 'button', 'New & not cooked'));
  expect(cardTitles()).not.toContain('Fresh and new');
});

test('This week and Shopping list are in the sidebar; the menu shows your recipes and its count', async () => {
  const planned = recipes.map((r) => (r.id === 3 || r.id === 5 ? { ...r, on_my_menu: 1 } : r));
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: planned });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url === '/api/shopping') return Promise.resolve({ data: { items: [] } });
    return Promise.resolve({ data: [] });
  });
  window.history.replaceState(null, '', '/');
  view = mount(<App />);
  await flush();
  const sidebar = view.container.querySelector('.sidebar');
  click(byText(sidebar, 'button', 'This week (2)'));
  expect(window.location.pathname).toBe('/menu');
  expect([...view.container.querySelectorAll('.my-menu-title')].map((t) => t.textContent)).toEqual(['Recipe 3', 'Recipe 5']);

  axios.put.mockResolvedValue({ data: { on_my_menu: false } });
  click(view.container.querySelector('button[aria-label="Take Recipe 3 off this week"]'));
  await flush();
  expect(axios.put).toHaveBeenCalledWith('/api/recipes/3/menu', { on_menu: false });
  expect(byText(sidebar, 'button', 'This week (1)')).toBeDefined();

  click(byText(sidebar, 'button', 'Shopping list'));
  await flush();
  expect(window.location.pathname).toBe('/shopping');
  expect(view.container.textContent).toContain('Your shopping list is empty');
});

test('My favorites lists the recipes you favorited, with the cooked filter', async () => {
  const faved = recipes.map((r) => (r.id === 4 || r.id === 21 ? { ...r, i_favorited: 1 } : r));
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: faved });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    return Promise.resolve({ data: [] });
  });
  window.history.replaceState(null, '', '/');
  view = mount(<App />);
  await flush();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'My favorites (2)'));
  expect(window.location.pathname).toBe('/favorites');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('My favorites (2)');
  expect(cardTitles()).toEqual(['Fresh but cooked', 'Recipe 4']);
  click(byText(view.container.querySelector('.cooked-filter'), 'button', 'Cooked'));
  expect(cardTitles()).toEqual(['Fresh but cooked']);
});

test('several recipes can be marked "We\'ve made this" at once', async () => {
  localStorage.setItem('recipe-cooked-filter', 'uncooked');
  window.history.replaceState(null, '', '/category/2');
  await renderApp();
  expect(cardTitles()).toEqual(['Recipe 10', 'Recipe 12', 'Recipe 2', 'Recipe 4', 'Recipe 6', 'Recipe 8']);

  click(byText(view.container, 'button', 'Mark several as made…'));
  const boxes = () => [...view.container.querySelectorAll('.recipe-card-check')];
  expect(boxes()).toHaveLength(6);
  click(boxes()[0]);
  click(boxes()[2]);
  expect(view.container.querySelector('.bulk-made-count').textContent).toBe('2 selected');
  expect(window.location.pathname).toBe('/category/2'); // ticking doesn't open the recipe

  axios.put.mockResolvedValue({ data: { recipes: [10, 2].map((id) => ({ id, made_before_count: 1, i_made_before: true })) } });
  click(byText(view.container, 'button', 'Mark 2 recipes "We\'ve made this"'));
  await flush();
  expect(axios.put).toHaveBeenCalledWith('/api/made-before', { recipe_ids: [10, 2], made: true });
  expect(cardTitles()).toEqual(['Recipe 12', 'Recipe 4', 'Recipe 6', 'Recipe 8']); // now cooked, so filtered out
  expect(boxes()).toHaveLength(0);
  expect(view.container.querySelector('.bulk-made-notice').textContent).toBe('Marked 2 recipes "We\'ve made this".');
});

test('marking several is not offered when everything shown is already cooked, and Cancel leaves selecting', async () => {
  localStorage.clear(); // default: Cooked
  window.history.replaceState(null, '', '/all');
  await renderApp();
  expect(view.container.querySelector('.bulk-made-start')).toBeNull();

  click(byText(view.container.querySelector('.cooked-filter'), 'button', 'All'));
  click(byText(view.container, 'button', 'Mark several as made…'));
  click(byText(view.container, 'button', `Select all ${cardTitles().length}`));
  expect(view.container.querySelectorAll('.recipe-card-check:checked')).toHaveLength(cardTitles().length);
  click(byText(view.container, 'button', 'Cancel'));
  expect(view.container.querySelectorAll('.recipe-card-check')).toHaveLength(0);
  expect(view.container.querySelector('.bulk-made-start')).not.toBeNull();
});

test('Previous / Next step through the list the recipe was opened from', async () => {
  const faved = recipes.map((r) => ([3, 8, 12].includes(r.id) ? { ...r, i_favorited: 1 } : r));
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: faved });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  window.history.replaceState(null, '', '/favorites');
  view = mount(<App />);
  await flush();
  expect(cardTitles()).toEqual(['Recipe 12', 'Recipe 3', 'Recipe 8']); // A-Z: "12" sorts before "3"

  click([...view.container.querySelectorAll('.recipe-card')].find((c) => c.querySelector('.recipe-card-title').textContent === 'Recipe 3'));
  await flush();
  const nav = () => view.container.querySelector('.recipe-nav');
  expect(nav().querySelector('.recipe-nav-position').textContent).toBe('2 of 3 in My favorites');
  click(byText(nav(), 'button', 'Next ›'));
  await flush();
  expect(window.location.pathname).toBe('/recipe/8');
  expect(nav().querySelector('.recipe-nav-position').textContent).toBe('3 of 3 in My favorites'); // still the same list
});

test('a recipe opened from outside a list steps through its category', async () => {
  window.history.replaceState(null, '', '/recipe/3');
  await renderApp();
  expect(view.container.querySelector('.recipe-nav-position').textContent).toMatch(/ in Soup$/);
});

test('Menus in the sidebar lists named menus, and a menu opens at its own address', async () => {
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: recipes });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url === '/api/menus') return Promise.resolve({ data: { mine: [{ id: 4, name: 'Party', shared: false, is_mine: true, owner: 'me', recipe_count: 1 }], shared: [] } });
    if (url === '/api/menus/4') return Promise.resolve({ data: { menu: { id: 4, name: 'Party', shared: false, is_mine: true, owner: 'me', recipe_count: 1 }, recipes: [{ id: 5, title: 'Recipe 5' }] } });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  window.history.replaceState(null, '', '/');
  view = mount(<App />);
  await flush();
  click(byText(view.container.querySelector('.sidebar'), 'button', 'Saved menus'));
  await flush();
  expect(window.location.pathname).toBe('/menus');
  click([...view.container.querySelectorAll('.menus-entry')].find((e) => e.textContent.startsWith('Party')));
  await flush();
  expect(window.location.pathname).toBe('/menus/4');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Party (1)');

  click(view.container.querySelector('.my-menu-recipe'));
  await flush();
  expect(window.location.pathname).toBe('/recipe/5');
  expect(view.container.querySelector('.recipe-nav')).toBeNull(); // a one-recipe list has no Previous / Next
  click(byText(view.container, 'button', '← Back to list'));
  expect(window.location.pathname).toBe('/menus/4');
});

test('the sidebar can be hidden and shown again, and remembers which', async () => {
  window.history.replaceState(null, '', '/');
  await renderApp();
  const sidebar = () => view.container.querySelector('.sidebar');
  const button = () => view.container.querySelector('.sidebar-collapse');
  expect(sidebar().classList.contains('sidebar-collapsed')).toBe(false);
  expect(button().getAttribute('aria-label')).toBe('Hide the sidebar');
  expect(button().getAttribute('aria-expanded')).toBe('true');

  click(button());
  expect(sidebar().classList.contains('sidebar-collapsed')).toBe(true);
  expect(button().getAttribute('aria-label')).toBe('Show the sidebar');
  expect(button().getAttribute('aria-expanded')).toBe('false');
  expect(localStorage.getItem('sidebar-collapsed')).toBe('1');

  view.unmount();
  await renderApp(); // a later visit starts hidden
  expect(sidebar().classList.contains('sidebar-collapsed')).toBe(true);
  click(button());
  expect(sidebar().classList.contains('sidebar-collapsed')).toBe(false);
  expect(localStorage.getItem('sidebar-collapsed')).toBe('0');
});

// ---- tab titles and the keyboard ----

test('the browser tab is named after the screen', async () => {
  await renderApp();
  expect(document.title).toBe('Second Helpings');
  await goTo('/recipe/1');
  expect(document.title).toBe('Recipe 1 – Second Helpings');
  await goTo('/category/2');
  expect(document.title).toBe('Dessert – Second Helpings');
  const get = axios.get.getMockImplementation();
  axios.get.mockImplementation((url) => (url === '/api/search' ? Promise.resolve({ data: [] }) : get(url)));
  await goTo('/search?q=soup');
  expect(document.title).toBe('Search: soup – Second Helpings');
  await goTo('/');
  expect(document.title).toBe('Second Helpings');
});

test('opening a recipe moves the focus to it, and going back returns it to that card', async () => {
  window.history.replaceState(null, '', '/all');
  await renderApp();
  const card = view.container.querySelectorAll('.recipe-card')[3];
  const id = card.dataset.recipeId;
  card.focus();
  click(card);
  expect(document.activeElement).toBe(view.container.querySelector('.main-content'));
  const back = byText(view.container, 'button', '← Back to list');
  back.focus();
  click(back);
  expect(document.activeElement.dataset.recipeId).toBe(id);
});

test('Escape closes the account menu and returns to its button', async () => {
  await renderApp();
  const button = view.container.querySelector('.user-button');
  click(button);
  expect(view.container.querySelector('.header-menu-popup')).not.toBeNull();
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(view.container.querySelector('.header-menu-popup')).toBeNull();
  expect(document.activeElement).toBe(button);
});

// ---- Family ----

function renderWith(list) {
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: list });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  view = mount(<App />);
  return flush();
}

test('"Family only" narrows a list to family recipes, is remembered, and says why a list is empty', async () => {
  const list = recipes.map((r) => ({ ...r, is_family: [2, 4].includes(r.id) }));
  window.history.replaceState(null, '', '/category/2');
  await renderWith(list);
  const toggle = () => view.container.querySelector('.family-only-toggle');
  expect(toggle().getAttribute('aria-pressed')).toBe('false');
  expect(cardTitles()).toHaveLength(6);
  expect(view.container.querySelectorAll('.recipe-card-family')).toHaveLength(2);

  click(toggle());
  expect(cardTitles()).toEqual(['Recipe 2', 'Recipe 4']);
  expect(localStorage.getItem('recipe-family-only')).toBe('1');

  window.history.replaceState(null, '', '/category/1');
  view.unmount();
  await renderWith(list);
  expect(toggle().getAttribute('aria-pressed')).toBe('true');
  expect(view.container.querySelector('.recipe-grid-empty').textContent).toMatch(/Turn off "Family only"/);
});

test('Move to Family ticks only your own recipes and moves them in one request', async () => {
  const list = recipes.map((r) => ({ ...r, can_edit: r.id !== 4, is_family: false }));
  window.history.replaceState(null, '', '/category/2');
  await renderWith(list);
  click(byText(view.container, 'button', 'Move to Family…'));
  expect(view.container.querySelectorAll('.recipe-card-check')).toHaveLength(5);
  expect(view.container.querySelectorAll('.recipe-card-unselectable')).toHaveLength(1);
  expect(view.container.querySelector('.bulk-made-start')).toBeNull(); // one kind of picking at a time

  click(byText(view.container, 'button', 'Select all 5'));
  axios.post.mockResolvedValue({ data: { updated: 5, is_family: true } });
  click(byText(view.container, 'button', 'Move 5 recipes to Family'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/recipes/bulk-family', { ids: [10, 12, 2, 6, 8], is_family: true });
  expect(view.container.querySelectorAll('.recipe-card-check')).toHaveLength(0);
  expect(view.container.querySelectorAll('.recipe-card-family')).toHaveLength(5);
  expect(view.container.querySelector('.bulk-made-notice').textContent).toBe('Moved 5 recipes to Family.');
});

test('Move to Family is not offered on a list of other people\'s recipes', async () => {
  window.history.replaceState(null, '', '/category/2');
  await renderWith(recipes.map((r) => ({ ...r, can_edit: false })));
  expect(view.container.querySelector('.bulk-family-start')).toBeNull();
});

test('adding a family card uploads the scan of the original once the recipe is saved', async () => {
  window.history.replaceState(null, '', '/add');
  await renderApp();
  axios.post.mockResolvedValue({ data: { id: 99 } });
  const c = view.container;
  click([...c.querySelectorAll('.recipe-kind-option')].find((b) => b.textContent.includes('Family recipe')));
  type(c.querySelector('input[name="title"]'), 'Pound cake');
  act(() => {
    const select = c.querySelector('select[name="category_id"]');
    select.value = '2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  type(c.querySelector('input[placeholder="e.g., 2 cups flour"]'), '1 pound butter');
  const scanInput = c.querySelector('.family-scan input[type="file"]');
  act(() => {
    Object.defineProperty(scanInput, 'files', { value: [new File(['x'], 'card.jpg', { type: 'image/jpeg' })] });
    scanInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
  submit(c.querySelector('form.recipe-detail'));
  await flush();
  expect(axios.post.mock.calls[0][0]).toBe('/api/recipes');
  expect(axios.post.mock.calls[0][1]).toMatchObject({ title: 'Pound cake', is_family: true, category_id: '2' });
  expect(axios.post.mock.calls[1][0]).toBe('/api/recipes/99/card-scan');
  expect(axios.post.mock.calls[1][1].get('scan').name).toBe('card.jpg');
  expect(window.location.pathname).toBe('/recipe/99');
});

// ---- À la carte | Family Style ----

function renderSignedIn(list, user) {
  axios.get.mockImplementation((url) => {
    if (url === '/api/recipes') return Promise.resolve({ data: list });
    if (url === '/api/categories') return Promise.resolve({ data: categories });
    if (url === '/api/family/boxes') return Promise.resolve({ data: [{ id: 1, username: 'me', name: 'me', recipe_count: 0, is_me: true }] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  axios.patch.mockResolvedValue({ data: { prefs: {} } });
  let current = user;
  const updateUser = vi.fn((next) => { current = typeof next === 'function' ? next(current) : next; });
  view = mount(<AuthContext.Provider value={{ user, logout: vi.fn(), updateUser }}><App /></AuthContext.Provider>);
  return { updateUser, latest: () => current };
}
const headerSwitch = () => view.container.querySelector('.view-switch-header');
const switchTo = (label) => click(byText(headerSwitch(), 'button', label));

test('the header switch moves between the two views and saves the choice with your account', async () => {
  window.history.replaceState(null, '', '/all');
  const { updateUser, latest } = renderSignedIn(recipes, { id: 1, username: 'me', name: 'me', prefs: {} });
  await flush();
  expect(byText(headerSwitch(), 'button', 'À la carte').getAttribute('aria-pressed')).toBe('true');

  switchTo('Family Style');
  await flush();
  expect(window.location.pathname).toBe('/family');
  expect(axios.patch).toHaveBeenCalledWith('/api/auth/prefs', { ui: 'family' });
  expect(updateUser).toHaveBeenCalled();
  expect(latest().prefs).toEqual({ ui: 'family' });
  expect(byText(headerSwitch(), 'button', 'Family Style').getAttribute('aria-pressed')).toBe('true');
  expect(view.container.querySelector('.app-container').classList.contains('app-container-family')).toBe(true);

  switchTo('À la carte');
  await flush();
  expect(window.location.pathname).toBe('/');
  expect(axios.patch).toHaveBeenLastCalledWith('/api/auth/prefs', { ui: 'alacarte' });
});

test('the front page opens Family Style for someone who chose it', async () => {
  window.history.replaceState(null, '', '/');
  renderSignedIn(recipes, { id: 1, username: 'me', name: 'me', prefs: { ui: 'family' } });
  await flush();
  expect(window.location.pathname).toBe('/family');
});

test('before anyone chooses, the front page opens Family Style only once there are family recipes', async () => {
  window.history.replaceState(null, '', '/');
  renderSignedIn(recipes, { id: 1, username: 'me', name: 'me', prefs: {} });
  await flush();
  expect(window.location.pathname).toBe('/');
  view.unmount();

  window.history.replaceState(null, '', '/');
  renderSignedIn(recipes.map((r) => (r.id === 3 ? { ...r, is_family: true, owner_id: 1 } : r)), { id: 1, username: 'me', name: 'me', prefs: {} });
  await flush();
  expect(window.location.pathname).toBe('/family');
});

test('someone who chose À la carte stays there, and a deep link is never redirected', async () => {
  const family = recipes.map((r) => ({ ...r, is_family: true, owner_id: 1 }));
  window.history.replaceState(null, '', '/');
  renderSignedIn(family, { id: 1, username: 'me', name: 'me', prefs: { ui: 'alacarte' } });
  await flush();
  expect(window.location.pathname).toBe('/');
  view.unmount();

  window.history.replaceState(null, '', '/category/2');
  renderSignedIn(family, { id: 1, username: 'me', name: 'me', prefs: { ui: 'family' } });
  await flush();
  expect(window.location.pathname).toBe('/category/2');
});

test('in Family Style the title goes to the boxes, and adding a recipe starts on the family card', async () => {
  window.history.replaceState(null, '', '/family');
  renderSignedIn(recipes, { id: 1, username: 'me', name: 'me', prefs: { ui: 'family' } });
  await flush();
  click(view.container.querySelector('.app-title'));
  expect(window.location.pathname).toBe('/family');
  click(byText(view.container, 'button', '+ Add recipe'));
  await flush();
  expect(window.location.pathname).toBe('/add');
  expect(view.container.querySelector('form.recipe-detail h2').textContent).toBe('Add a family recipe card');
});

test('Help is in the account menu and explains the import bookmark', async () => {
  await renderApp();
  const menu = view.container.querySelector('.account-menu');
  click(menu.querySelector('button'));
  click(byText(menu, 'button', 'Help'));
  expect(window.location.pathname).toBe('/help');
  const page = view.container.querySelector('.help-page');
  expect(page.querySelector('h2').textContent).toBe('How Second Helpings Works');
  expect(page.textContent).toContain('Save to Second Helpings');
  click(byText(page, 'button', 'Import'));
  expect(window.location.pathname).toBe('/import');
});
