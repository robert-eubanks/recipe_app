import React from 'react';
import axios from 'axios';
import MenuPicker from './MenuPicker';
import { mount, click, type, submit, flush } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));

let view;
afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const recipe = { id: 3, title: 'Gravy' };
const menu = (id, name, has, extra = {}) => ({ id, name, has_recipe: has, shared: false, is_mine: true, recipe_count: has ? 1 : 0, ...extra });
const ticks = () => [...view.container.querySelectorAll('.menu-picker-list input')].map((i) => i.checked);

test('ticks the menus a recipe is on and toggles them', async () => {
  axios.get.mockResolvedValue({ data: { mine: [menu(1, 'Party', false), menu(2, 'Thanksgiving', true, { shared: true })], shared: [] } });
  view = mount(<MenuPicker recipe={recipe} onClose={() => {}} />);
  await flush();
  expect(axios.get).toHaveBeenCalledWith('/api/menus?recipe_id=3');
  expect(ticks()).toEqual([false, true]);
  expect(view.container.querySelector('.menu-picker-list').textContent).toContain('Thanksgiving (1, shared)');

  axios.put.mockResolvedValue({ data: { menu: menu(1, 'Party', true, { recipe_count: 1 }), on_menu: true } });
  click(view.container.querySelectorAll('.menu-picker-list input')[0]);
  await flush();
  expect(axios.put).toHaveBeenCalledWith('/api/menus/1/recipes/3', { on_menu: true });
  expect(ticks()).toEqual([true, true]);
});

test('starts a new menu with the recipe on it', async () => {
  axios.get.mockResolvedValue({ data: { mine: [], shared: [] } });
  axios.post.mockResolvedValue({ data: { menu: menu(8, 'Brunch', false) } });
  axios.put.mockResolvedValue({ data: { menu: menu(8, 'Brunch', true, { recipe_count: 1 }), on_menu: true } });
  view = mount(<MenuPicker recipe={recipe} onClose={() => {}} />);
  await flush();
  expect(view.container.textContent).toContain('You have no saved menus yet');
  type(view.container.querySelector('input[aria-label="New menu name"]'), 'Brunch');
  submit(view.container.querySelector('.menu-picker-new'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/menus', { name: 'Brunch' });
  expect(axios.put).toHaveBeenCalledWith('/api/menus/8/recipes/3', { on_menu: true });
  expect(ticks()).toEqual([true]);
  expect(view.container.querySelector('input[aria-label="New menu name"]').value).toBe('');
});
