import React from 'react';
import RecipeNav, { neighbors } from './RecipeNav';
import { mount, click, byText } from '../testUtils';

let view;
afterEach(() => view && view.unmount());

const r = (id, title, category_id, category_name) => ({ id, title, category_id, category_name });
const recipes = [
  r(1, 'Pho', 1, 'Soups'),
  r(2, 'avgolemono', 1, 'Soups'), // lower case still sorts as "A"
  r(3, 'Minestrone', 1, 'Soups'),
  r(4, 'Brownies', 2, 'Desserts'),
  r(5, 'Toast', null, null),
  r(6, 'Jam', null, null),
];

test('steps alphabetically within the recipe’s own category, ignoring case', () => {
  const { prev, next, position, total } = neighbors(recipes, recipes[2]); // Minestrone
  expect([prev.title, next.title, position, total]).toEqual(['avgolemono', 'Pho', 2, 3]);
});

test('no previous at the start, no next at the end', () => {
  expect(neighbors(recipes, recipes[1]).prev).toBeNull(); // avgolemono is first
  expect(neighbors(recipes, recipes[0]).next).toBeNull(); // Pho is last
});

test('recipes without a category step through each other', () => {
  const { prev, next, total } = neighbors(recipes, recipes[4]); // Toast
  expect([prev.title, next, total]).toEqual(['Jam', null, 2]);
});

test('shows the position and moves to the neighbor', () => {
  const onSelectRecipe = vi.fn();
  view = mount(<RecipeNav recipes={recipes} recipe={recipes[2]} onSelectRecipe={onSelectRecipe} />);
  expect(view.container.textContent).toContain('2 of 3 in Soups');
  click(byText(view.container, 'button', 'Next ›'));
  expect(onSelectRecipe).toHaveBeenCalledWith(recipes[0]);
  click(byText(view.container, 'button', '‹ Previous'));
  expect(onSelectRecipe).toHaveBeenLastCalledWith(recipes[1]);
});

test('the end buttons are disabled, and a category of one shows nothing', () => {
  view = mount(<RecipeNav recipes={recipes} recipe={recipes[1]} onSelectRecipe={() => {}} />);
  expect(byText(view.container, 'button', '‹ Previous').disabled).toBe(true);
  view.unmount();
  view = mount(<RecipeNav recipes={recipes} recipe={recipes[3]} onSelectRecipe={() => {}} />); // the only dessert
  expect(view.container.innerHTML).toBe('');
});

test('steps through the list the recipe was opened from, in its order', () => {
  const list = { label: 'My favorites', ids: [4, 2, 6, 99] }; // 99 has since been deleted
  const at = neighbors(recipes, recipes[1], list); // avgolemono
  expect([at.prev.title, at.next.title, at.position, at.total, at.label]).toEqual(['Brownies', 'Jam', 2, 3, 'My favorites']);
  expect(neighbors(recipes, recipes[5], list).next).toBeNull(); // Jam is last; the deleted one is skipped
});

test('a recipe that is not in the list falls back to its category', () => {
  const at = neighbors(recipes, recipes[0], { label: 'My favorites', ids: [4, 2] }); // Pho
  expect([at.prev.title, at.total, at.label]).toEqual(['Minestrone', 3, 'Soups']);
});

test('shows the list name', () => {
  view = mount(<RecipeNav recipes={recipes} recipe={recipes[3]} list={{ label: 'Search results', ids: [4, 5] }} onSelectRecipe={() => {}} />);
  expect(view.container.textContent).toContain('1 of 2 in Search results');
  expect(view.container.querySelector('nav').getAttribute('aria-label')).toBe('Recipes in Search results');
});
