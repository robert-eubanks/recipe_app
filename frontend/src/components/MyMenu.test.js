import React from 'react';
import axios from 'axios';
import MyMenu from './MyMenu';
import { mount, click, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { post: vi.fn() } }));

let view;
afterEach(() => { view?.unmount(); vi.resetAllMocks(); });

const recipes = [
  { id: 1, title: 'Tacos', on_my_menu: 1, category_name: 'Mains', ingredients: [{ text: '1 lb beef' }] },
  { id: 2, title: 'apple pie', on_my_menu: 1, category_name: null, ingredients: [{ text: '6 apples' }] },
  { id: 3, title: 'Not planned', on_my_menu: 0, ingredients: [] },
];

function render(props = {}) {
  const handlers = { onSelectRecipe: vi.fn(), onRemove: vi.fn(), onClear: vi.fn(), onOpenShoppingList: vi.fn(), ...props };
  view = mount(<MyMenu recipes={recipes} {...handlers} />);
  return handlers;
}

test('lists only the recipes on your menu, by name', () => {
  const { onSelectRecipe } = render();
  expect(view.container.querySelector('.browse-heading').textContent).toBe('This week (2)');
  expect([...view.container.querySelectorAll('.my-menu-title')].map((t) => t.textContent)).toEqual(['apple pie', 'Tacos']);
  click(view.container.querySelector('.my-menu-recipe'));
  expect(onSelectRecipe).toHaveBeenCalledWith(recipes[1]);
});

test('Remove takes one recipe off; Clear this week asks first', () => {
  const { onRemove, onClear } = render();
  click(view.container.querySelector('button[aria-label="Take Tacos off this week"]'));
  expect(onRemove).toHaveBeenCalledWith(1);
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  click(byText(view.container, 'button', 'Clear this week'));
  expect(onClear).not.toHaveBeenCalled();
  click(byText(view.container, 'button', 'Clear this week'));
  expect(onClear).toHaveBeenCalled();
  window.confirm.mockRestore();
});

test('Add all to shopping list picks from every recipe on the menu', async () => {
  const { onOpenShoppingList } = render();
  axios.post.mockResolvedValue({ data: { items: [] } });
  click(byText(view.container, 'button', 'Add all to shopping list'));
  expect([...view.container.querySelectorAll('.shopping-picker h4')].map((h) => h.textContent)).toEqual(['apple pie', 'Tacos']);
  click(byText(view.container, 'button', 'Add 2 items'));
  await flush();
  expect(axios.post.mock.calls[0][1].items).toEqual([{ text: '6 apples', recipe_id: 2 }, { text: '1 lb beef', recipe_id: 1 }]);
  expect(view.container.querySelector('.shopping-added').textContent).toContain('Added 2 items');
  click(byText(view.container, 'button', 'View list'));
  expect(onOpenShoppingList).toHaveBeenCalled();
});

test('an empty menu says how to add to it', () => {
  view = mount(<MyMenu recipes={[recipes[2]]} onSelectRecipe={() => {}} onRemove={() => {}} onClear={() => {}} onOpenShoppingList={() => {}} />);
  expect(view.container.textContent).toContain('Nothing planned yet');
  expect(byText(view.container, 'button', 'Add all to shopping list')).toBeUndefined();
});
