import React, { act } from 'react';
import RecipeForm, { LAST_FAMILY_CATEGORY_KEY } from './RecipeForm';
import { AuthContext } from './AuthGate';
import { mount, click, type, submit, byText } from '../testUtils';

const USER = { id: 1, username: 'ann', name: 'Aunt Ann' };
const CATEGORIES = [{ id: 1, name: 'Soup' }, { id: 2, name: 'Desserts' }];

let view;
afterEach(() => { if (view) view.unmount(); vi.restoreAllMocks(); localStorage.clear(); });

function render(props = {}) {
  const onSubmit = vi.fn().mockResolvedValue(true);
  view = mount(
    <AuthContext.Provider value={{ user: USER }}>
      <RecipeForm categories={CATEGORIES} onSubmit={onSubmit} onCancel={vi.fn()} {...props} />
    </AuthContext.Provider>
  );
  return onSubmit;
}
const q = (sel) => view.container.querySelector(sel);
const field = (name) => q(`[name="${name}"]`);
const kind = (label) => [...view.container.querySelectorAll('.recipe-kind-option')].find((b) => b.querySelector('strong').textContent === label);
const choose = (select, value) => act(() => {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
});
const firstIngredient = () => q('input[placeholder="e.g., 2 cups flour"]');

test('starts as the full À la carte form', () => {
  render();
  expect(kind('À la carte').getAttribute('aria-checked')).toBe('true');
  expect(q('h2').textContent).toBe('Add New Recipe');
  expect(field('servings')).not.toBeNull();
});

test('a family card asks only for the card fields, with you as author and the last category used', () => {
  localStorage.setItem(LAST_FAMILY_CATEGORY_KEY, '2');
  render();
  click(kind('Family recipe'));
  expect(q('h2').textContent).toBe('Add a family recipe card');
  expect(field('servings')).toBeNull();
  expect(field('author').value).toBe('Aunt Ann');
  expect(field('category_id').value).toBe('2');
  expect(field('category_id').required).toBe(true);
  expect(view.container.querySelectorAll('.card-style-option')).toHaveLength(4);
  expect(byText(view.container, 'button', 'Add to my recipe box')).toBeDefined();
});

test('switching back before typing anything clears the family defaults', () => {
  render();
  click(kind('Family recipe'));
  click(kind('À la carte'));
  expect(field('author').value).toBe('');
});

test('what was typed is kept when switching between the two forms', () => {
  render();
  type(field('title'), 'Pound cake');
  click(kind('Family recipe'));
  expect(field('title').value).toBe('Pound cake');
  click(kind('À la carte'));
  expect(field('title').value).toBe('Pound cake');
});

test('a family card needs an ingredient', () => {
  const onSubmit = render({ defaultFamily: true });
  type(field('title'), 'Pound cake');
  choose(field('category_id'), '2');
  submit(q('form'));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(q('[role="alert"]').textContent).toBe('A family card needs at least one ingredient.');
});

test('saving a family card sends the flag, the style and the scan, and remembers the category', async () => {
  const onSubmit = render({ defaultFamily: true });
  type(field('title'), 'Pound cake');
  choose(field('category_id'), '1');
  type(firstIngredient(), '1 pound butter');
  click([...view.container.querySelectorAll('.card-style-option input')][2]); // Cursive
  const scan = new File(['x'], 'card.jpg', { type: 'image/jpeg' });
  const scanInput = q('.family-scan input[type="file"]');
  act(() => {
    Object.defineProperty(scanInput, 'files', { value: [scan] });
    scanInput.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => submit(q('form')));
  expect(onSubmit).toHaveBeenCalledTimes(1);
  const [data, photo, scanFile] = onSubmit.mock.calls[0];
  expect(data).toMatchObject({ title: 'Pound cake', category_id: '1', is_family: true, card_style: 'script', author: 'Aunt Ann' });
  expect(data.ingredients).toEqual([{ text: '1 pound butter', section: null }]);
  expect(photo).toBeNull();
  expect(scanFile).toBe(scan);
  expect(localStorage.getItem(LAST_FAMILY_CATEGORY_KEY)).toBe('1');
});

test('the style preview uses the recipe\'s own title', () => {
  render({ defaultFamily: true });
  type(field('title'), 'Pound cake');
  const titles = [...view.container.querySelectorAll('.card-style-option .index-card-title')].map((el) => el.textContent);
  expect(titles).toEqual(['Pound cake', 'Pound cake', 'Pound cake', 'Pound cake']);
});
