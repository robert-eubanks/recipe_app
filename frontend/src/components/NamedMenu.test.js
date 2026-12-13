import React from 'react';
import axios from 'axios';
import NamedMenu from './NamedMenu';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn(), post: vi.fn() } }));

let view;
afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const all = [
  { id: 1, title: 'Turkey', category_name: 'Mains', ingredients: [{ text: '1 turkey' }] },
  { id: 2, title: 'Pie', category_name: 'Dessert', ingredients: [{ text: '1 cup pumpkin' }] },
];
const menu = (extra = {}) => ({ id: 7, name: 'Thanksgiving', shared: false, is_mine: true, owner: 'me', recipe_count: 2, ...extra });

function show(menuData, props = {}) {
  axios.get.mockResolvedValue({ data: { menu: menuData, recipes: [{ id: 2, title: 'Pie' }, { id: 1, title: 'Turkey' }] } });
  view = mount(<NamedMenu menuId={7} allRecipes={all} onSelectRecipe={() => {}} onOpenShoppingList={() => {}} onDeleted={() => {}} {...props} />);
}

test('the owner sees the recipes and can share, rename and remove', async () => {
  const onSelectRecipe = vi.fn();
  show(menu(), { onSelectRecipe });
  await flush();
  expect(axios.get).toHaveBeenCalledWith('/api/menus/7');
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Thanksgiving (2)');
  expect(view.container.querySelector('.named-menu-about').textContent).toContain('Private: only you can see it.');

  click(view.container.querySelector('.my-menu-recipe'));
  expect(onSelectRecipe).toHaveBeenCalledWith(all[1], { label: 'Thanksgiving', ids: [2, 1] });

  axios.patch.mockResolvedValueOnce({ data: { menu: menu({ shared: true }) } });
  click(byText(view.container, 'button', 'Share with family'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/menus/7', { shared: true });
  expect(view.container.querySelector('.named-menu-about').textContent).toContain('Shared with family');

  click(byText(view.container, 'button', 'Rename'));
  type(view.container.querySelector('input[aria-label="Menu name"]'), 'Friendsgiving');
  axios.patch.mockResolvedValueOnce({ data: { menu: menu({ name: 'Friendsgiving', shared: true }) } });
  submit(view.container.querySelector('.named-menu-rename'));
  await flush();
  expect(axios.patch).toHaveBeenLastCalledWith('/api/menus/7', { name: 'Friendsgiving' });
  expect(view.container.querySelector('.browse-heading').textContent).toBe('Friendsgiving (2)');

  axios.put.mockResolvedValue({ data: { menu: menu({ name: 'Friendsgiving', recipe_count: 1 }), on_menu: false } });
  click(view.container.querySelector('button[aria-label="Take Pie off Friendsgiving"]'));
  await flush();
  expect(axios.put).toHaveBeenCalledWith('/api/menus/7/recipes/2', { on_menu: false });
  expect([...view.container.querySelectorAll('.my-menu-title')].map((t) => t.textContent)).toEqual(['Turkey']);
});

test('the owner can delete it after confirming', async () => {
  const onDeleted = vi.fn();
  show(menu(), { onDeleted });
  await flush();
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
  click(byText(view.container, 'button', 'Delete menu'));
  expect(axios.delete).not.toHaveBeenCalled();
  vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
  axios.delete.mockResolvedValue({ data: { deleted: true } });
  click(byText(view.container, 'button', 'Delete menu'));
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/menus/7');
  expect(onDeleted).toHaveBeenCalled();
});

test('someone it is shared with can look and shop, but not change it', async () => {
  show(menu({ is_mine: false, owner: 'alice', shared: true }));
  await flush();
  expect(view.container.querySelector('.named-menu-about').textContent).toBe('Shared by alice. Only they can change it.');
  expect(view.container.querySelector('.my-menu-remove')).toBeNull();
  expect(byText(view.container, 'button', 'Rename')).toBeUndefined();
  click(byText(view.container, 'button', 'Add all to shopping list'));
  expect(view.container.textContent).toContain('1 cup pumpkin'); // ingredients come from the full recipes
});

test('a menu that is gone or private says so', async () => {
  axios.get.mockRejectedValue({ response: { status: 404, data: { error: 'Menu not found' } } });
  view = mount(<NamedMenu menuId={7} allRecipes={all} onSelectRecipe={() => {}} onOpenShoppingList={() => {}} onDeleted={() => {}} />);
  await flush();
  expect(view.container.textContent).toContain("could not be found");
});
