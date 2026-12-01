import React from 'react';
import axios from 'axios';
import App from './App';
import { mount, click, type, submit, flush, byText } from './testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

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

afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

test('header shows the new title and no subtitle', async () => {
  await renderApp();
  const header = view.container.querySelector('.app-header');
  expect(header.textContent).toContain('Eat Me');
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

test('add and import live behind the gear menu, not the sidebar', async () => {
  await renderApp();
  expect(byText(view.container.querySelector('.sidebar'), 'button', '+ Add Recipe')).toBeUndefined();
  expect(view.container.querySelector('.header-menu-popup')).toBeNull();

  click(view.container.querySelector('.gear-button'));
  const popup = view.container.querySelector('.header-menu-popup');
  expect(byText(popup, 'button', '+ Add Recipe')).toBeDefined();
  expect(byText(popup, 'button', '⬇ Import Recipe')).toBeDefined();

  click(byText(popup, 'button', '+ Add Recipe'));
  expect(view.container.querySelector('.header-menu-popup')).toBeNull();
  expect(view.container.querySelector('.browse-heading')).toBeNull();
  expect(view.container.querySelector('.main-content form')).not.toBeNull();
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
