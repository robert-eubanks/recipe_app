import React, { act } from 'react';
import axios from 'axios';
import AddToShoppingList from './AddToShoppingList';
import { mount, click, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { post: vi.fn() } }));

let view;
afterEach(() => { view?.unmount(); vi.resetAllMocks(); });

const soup = {
  id: 1,
  title: 'Soup',
  ingredients: [
    { text: '2 cups stock', section: null },
    { text: '1 onion', section: null },
    { text: '½ tsp salt', section: 'To finish' },
    { text: '  ', section: null },
  ],
};
const bread = { id: 2, title: 'Bread', ingredients: [{ text: '3 cups flour', section: null }] };

const lineTexts = () => [...view.container.querySelectorAll('label')].map((l) => l.textContent.trim());
const box = (text) => [...view.container.querySelectorAll('label')].find((l) => l.textContent.trim() === text).querySelector('input');

test('lists every ingredient ticked, with section headings, and skips blank lines', () => {
  view = mount(<AddToShoppingList recipes={[soup]} onAdded={() => {}} onCancel={() => {}} />);
  expect(lineTexts()).toEqual(['2 cups stock', '1 onion', '½ tsp salt']);
  expect(view.container.querySelector('.shopping-picker-section').textContent).toBe('To finish');
  expect([...view.container.querySelectorAll('input[type="checkbox"]')].every((c) => c.checked)).toBe(true);
  expect(byText(view.container, 'button', 'Add 3 items')).toBeDefined();
});

test('scaling shows the new amounts and adds them, leaving out unticked lines', async () => {
  const onAdded = vi.fn();
  axios.post.mockResolvedValue({ data: { items: [] } });
  view = mount(<AddToShoppingList recipes={[soup]} onAdded={onAdded} onCancel={() => {}} />);
  click(byText(view.container, 'button', '2×'));
  expect(lineTexts()).toEqual(['4 cups stock', '2 onion', '1 tsp salt']);
  act(() => { box('2 onion').click(); });
  click(byText(view.container, 'button', 'Add 2 items'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/shopping/items', {
    items: [{ text: '4 cups stock', recipe_id: 1 }, { text: '1 tsp salt', recipe_id: 1 }],
  });
  expect(onAdded).toHaveBeenCalledWith(2);
});

test('None and All, and nothing ticked means nothing to add', () => {
  view = mount(<AddToShoppingList recipes={[soup]} onAdded={() => {}} onCancel={() => {}} />);
  click(byText(view.container, 'button', 'None'));
  expect(byText(view.container, 'button', 'Add 0 items').disabled).toBe(true);
  click(byText(view.container, 'button', 'All'));
  expect(byText(view.container, 'button', 'Add 3 items').disabled).toBe(false);
});

test('several recipes (a menu) are headed by title and all go in one add', async () => {
  axios.post.mockResolvedValue({ data: { items: [] } });
  view = mount(<AddToShoppingList recipes={[soup, bread]} onAdded={() => {}} onCancel={() => {}} />);
  expect([...view.container.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Soup', 'Bread']);
  click(byText(view.container, 'button', 'Add 4 items'));
  await flush();
  expect(axios.post.mock.calls[0][1].items.map((i) => i.recipe_id)).toEqual([1, 1, 1, 2]);
});

test('a failed add says why and keeps the picker open', async () => {
  const onAdded = vi.fn();
  axios.post.mockRejectedValue({ response: { data: { error: 'A shopping list can hold at most 2000 items' } } });
  view = mount(<AddToShoppingList recipes={[bread]} onAdded={onAdded} onCancel={() => {}} />);
  click(byText(view.container, 'button', 'Add 1 item'));
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toContain('2000');
  expect(onAdded).not.toHaveBeenCalled();
  expect(byText(view.container, 'button', 'Add 1 item').disabled).toBe(false);
});

test('a recipe with no ingredients says so', () => {
  const onCancel = vi.fn();
  view = mount(<AddToShoppingList recipes={[{ id: 3, title: 'Empty', ingredients: [] }]} onAdded={() => {}} onCancel={onCancel} />);
  expect(view.container.textContent).toContain('no ingredients');
  click(byText(view.container, 'button', 'Close'));
  expect(onCancel).toHaveBeenCalled();
});
