import React, { act } from 'react';
import axios from 'axios';
import ShoppingList from './ShoppingList';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

let view;
afterEach(() => { view?.unmount(); vi.resetAllMocks(); localStorage.clear(); });
const byRecipe = () => localStorage.setItem('shopping-list-view', 'recipe');

const item = (id, text, extra = {}) => ({ id, text, checked: false, recipe_id: null, recipe_title: null, ...extra });
const items = [
  item(1, 'paper towels'),
  item(2, '4 cups flour', { recipe_id: 9, recipe_title: 'Bread' }),
  item(3, '1 tsp salt', { recipe_id: 9, recipe_title: 'Bread', checked: true }),
];

async function render(list = items) {
  axios.get.mockResolvedValue({ data: { items: list } });
  const onSelectRecipe = vi.fn();
  view = mount(<ShoppingList onSelectRecipe={onSelectRecipe} />);
  await flush();
  return onSelectRecipe;
}
const texts = () => [...view.container.querySelectorAll('.shopping-item-text')].map((b) => b.textContent);

test('groups items by recipe, your own items last, and counts what is left to get', async () => {
  byRecipe();
  const onSelectRecipe = await render();
  expect([...view.container.querySelectorAll('.shopping-group h3')].map((h) => h.textContent)).toEqual(['Bread', 'Other items']);
  expect(texts()).toEqual(['4 cups flour', '1 tsp salt', 'paper towels']);
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Shopping list (2 to get)');
  expect(view.container.querySelector('.shopping-item.checked').textContent).toContain('1 tsp salt');
  click(byText(view.container, 'button', 'Bread'));
  expect(onSelectRecipe).toHaveBeenCalledWith({ id: 9 });
});

test('an empty list says how to fill it', async () => {
  await render([]);
  expect(view.container.textContent).toContain('Your shopping list is empty');
  expect(byText(view.container, 'button', 'Clear all')).toBeUndefined();
});

test('you can add your own item', async () => {
  await render([]);
  axios.post.mockResolvedValue({ data: { items: [item(5, 'milk')] } });
  type(view.container.querySelector('.shopping-add input'), ' milk ');
  submit(view.container.querySelector('.shopping-add'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/shopping/items', { items: [{ text: 'milk' }] });
  expect(texts()).toEqual(['milk']);
  expect(view.container.querySelector('.shopping-add input').value).toBe('');
});

test('ticking an item off saves it', async () => {
  await render();
  axios.patch.mockResolvedValue({ data: { ...items[1], checked: true } });
  act(() => { view.container.querySelector('input[aria-label="Got 4 cups flour"]').click(); });
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/shopping/items/2', { checked: true });
  expect(view.container.querySelectorAll('.shopping-item.checked')).toHaveLength(2);
});

test('the pencil lets you change an item, like the quantity', async () => {
  await render();
  axios.patch.mockResolvedValue({ data: { ...items[1], text: '6 cups flour' } });
  click(view.container.querySelector('button[aria-label="Edit 4 cups flour"]'));
  const input = view.container.querySelector('.shopping-item-edit');
  type(input, '6 cups flour');
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  act(() => { input.blur(); });
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/shopping/items/2', { text: '6 cups flour' });
  expect(texts()).toContain('6 cups flour');
});

test('Escape, or an unchanged or empty line, saves nothing', async () => {
  await render();
  click(view.container.querySelector('button[aria-label="Edit 4 cups flour"]'));
  let input = view.container.querySelector('.shopping-item-edit');
  type(input, 'something else');
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(texts()).toContain('4 cups flour');

  click(view.container.querySelector('button[aria-label="Edit 4 cups flour"]'));
  input = view.container.querySelector('.shopping-item-edit');
  type(input, '   ');
  act(() => { input.blur(); });
  await flush();
  expect(axios.patch).not.toHaveBeenCalled();
  expect(texts()).toContain('4 cups flour');
});

test('removing an item, and clearing checked or everything', async () => {
  byRecipe();
  await render();
  axios.delete.mockResolvedValueOnce({ data: { message: 'ok' } });
  click(view.container.querySelector('button[aria-label="Remove paper towels"]'));
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/shopping/items/1');
  expect(texts()).toEqual(['4 cups flour', '1 tsp salt']);

  axios.delete.mockResolvedValueOnce({ data: { items: [items[1]] } });
  click(byText(view.container, 'button', 'Clear checked (1)'));
  await flush();
  expect(axios.delete).toHaveBeenLastCalledWith('/api/shopping/items', { params: {} });
  expect(texts()).toEqual(['4 cups flour']);

  vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
  click(byText(view.container, 'button', 'Clear all'));
  expect(axios.delete).toHaveBeenCalledTimes(2); // said no

  window.confirm.mockReturnValueOnce(true);
  axios.delete.mockResolvedValueOnce({ data: { items: [] } });
  click(byText(view.container, 'button', 'Clear all'));
  await flush();
  expect(axios.delete).toHaveBeenLastCalledWith('/api/shopping/items', { params: { all: 1 } });
  expect(view.container.textContent).toContain('Your shopping list is empty');
  window.confirm.mockRestore();
});

test('a failed change says why and keeps the old text', async () => {
  await render();
  axios.patch.mockRejectedValue(new Error('offline'));
  click(view.container.querySelector('button[aria-label="Edit 4 cups flour"]'));
  const input = view.container.querySelector('.shopping-item-edit');
  type(input, '6 cups flour');
  act(() => { input.blur(); });
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toContain("Couldn't save that change");
  expect(texts()).toContain('4 cups flour');
});

const two = [
  item(1, '2 cups flour', { recipe_id: 9, recipe_title: 'Bread' }),
  item(2, 'paper towels'),
  item(3, '1 cup flour', { recipe_id: 8, recipe_title: 'Cake' }),
];

test('by item, the same thing from two recipes is one line; by recipe shows each, and is remembered', async () => {
  await render(two);
  expect(texts()).toEqual(['3 cups flour', 'paper towels']);
  expect(view.container.querySelector('.shopping-item-recipes').textContent).toBe('Bread, Cake');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Shopping list (2 to get)');
  expect(view.container.querySelector('button[aria-label="Edit 3 cups flour"]')).toBeNull(); // edit its lines by recipe
  click(byText(view.container, 'button', 'By recipe'));
  expect(texts()).toEqual(['2 cups flour', '1 cup flour', 'paper towels']);
  view.unmount();
  await render(two);
  expect(texts()).toHaveLength(3);
});

test('ticking a combined line ticks every line in it', async () => {
  await render(two);
  axios.patch.mockImplementation((url, body) => Promise.resolve({ data: { ...two.find((i) => url.endsWith(`/${i.id}`)), ...body } }));
  act(() => { view.container.querySelector('input[aria-label="Got 3 cups flour"]').click(); });
  await flush();
  expect(axios.patch.mock.calls.map(([url]) => url)).toEqual(['/api/shopping/items/1', '/api/shopping/items/3']);
  expect(view.container.querySelector('.shopping-item.checked').textContent).toContain('3 cups flour');
});

test('if only part of a combined line could be saved, the list shows what really was', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await render(two);
  axios.patch.mockResolvedValueOnce({ data: { ...two[0], checked: true } }).mockRejectedValueOnce(new Error('offline'));
  act(() => { view.container.querySelector('input[aria-label="Got 3 cups flour"]').click(); });
  await flush();
  expect(view.container.querySelector('.error-message')).not.toBeNull();
  expect(texts()).toEqual(['2 cups flour', 'paper towels', '1 cup flour']);
  console.error.mockRestore();
});

test('Undo puts removed lines back with their recipe and tick', async () => {
  await render(two);
  axios.delete.mockResolvedValue({ data: { message: 'ok' } });
  click(view.container.querySelector('button[aria-label="Remove 3 cups flour"]'));
  await flush();
  expect(texts()).toEqual(['paper towels']);
  expect(view.container.querySelector('.undo-notice').textContent).toContain('Removed 3 cups flour');
  axios.post.mockResolvedValue({ data: { items: two } });
  click(byText(view.container, 'button', 'Undo'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/shopping/items', { items: [
    { text: '2 cups flour', checked: false, recipe_id: 9 },
    { text: '1 cup flour', checked: false, recipe_id: 8 },
  ] });
  expect(texts()).toEqual(['3 cups flour', 'paper towels']);
  expect(view.container.querySelector('.undo-notice')).toBeNull();
});

test('Clear checked can be undone too', async () => {
  await render();
  axios.delete.mockResolvedValue({ data: { items: items.slice(0, 2) } });
  click(byText(view.container, 'button', 'Clear checked (1)'));
  await flush();
  axios.post.mockResolvedValue({ data: { items } });
  click(byText(view.container, 'button', 'Undo'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/shopping/items', { items: [{ text: '1 tsp salt', checked: true, recipe_id: 9 }] });
});
