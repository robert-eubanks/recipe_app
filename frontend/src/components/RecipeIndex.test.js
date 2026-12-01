import React from 'react';
import RecipeIndex from './RecipeIndex';
import { groupByLetter, groupByCategory } from '../utils/indexing';
import { mount, click } from '../testUtils';

const categories = [{ id: 1, name: 'Soup' }, { id: 2, name: 'Dessert' }, { id: 3, name: 'Empty' }];
const r = (id, title, category_id, category_name) => ({ id, title, category_id, category_name });
const recipes = [
  r(1, 'chili', 1, 'Soup'),
  r(2, 'Apple Pie', 2, 'Dessert'),
  r(3, 'Brownies', 2, 'Dessert'),
  r(4, 'Apple Pie', 2, 'Dessert'), // a duplicate title
  r(5, '10 Layer Cake', 2, 'Dessert'),
  r(6, '2 Bean Soup', 1, 'Soup'),
  r(7, 'Éclair', 2, 'Dessert'),
  r(8, 'Mystery stew', null, null),
];

let view;
afterEach(() => view && view.unmount());
const texts = (selector) => [...view.container.querySelectorAll(selector)].map((el) => el.textContent);

test('names are sorted A-Z ignoring case and accents, with numbers in numeric order', () => {
  const titles = groupByLetter(recipes).flatMap((g) => g.recipes.map((x) => x.title));
  expect(titles).toEqual(['2 Bean Soup', '10 Layer Cake', 'Apple Pie', 'Apple Pie', 'Brownies', 'chili', 'Éclair', 'Mystery stew']);
});

test('numbers and symbols file under # first, then A-Z; an accented letter files under its plain letter', () => {
  const groups = groupByLetter(recipes);
  expect(groups.map((g) => g.letter)).toEqual(['#', 'A', 'B', 'C', 'E', 'M']);
  expect(groups.find((g) => g.letter === 'E').recipes[0].title).toBe('Éclair');
});

test('categories are A-Z, each with its recipes A-Z; empty categories are left out; uncategorized last', () => {
  const groups = groupByCategory(recipes, categories);
  expect(groups.map((g) => g.name)).toEqual(['Dessert', 'Soup', 'No category']);
  expect(groups[0].recipes.map((x) => x.title)).toEqual(['10 Layer Cake', 'Apple Pie', 'Apple Pie', 'Brownies', 'Éclair']);
});

test('duplicate titles are each listed, in both lists', () => {
  view = mount(<RecipeIndex recipes={recipes} categories={categories} onSelectRecipe={() => {}} />);
  expect(texts('.index-entry-title').filter((t) => t === 'Apple Pie')).toHaveLength(4); // twice by name, twice by category
});

test('the page shows a by-name section and a by-category section', () => {
  view = mount(<RecipeIndex recipes={recipes} categories={categories} onSelectRecipe={() => {}} />);
  expect(texts('.index-section-heading')).toEqual(['By name (8)', 'By category']);
  expect(texts('.index-group-heading').slice(-3)).toEqual(['Dessert (5)', 'Soup (2)', 'No category (1)']);
});

test('clicking an entry opens that recipe', () => {
  const onSelect = vi.fn();
  view = mount(<RecipeIndex recipes={recipes} categories={categories} onSelectRecipe={onSelect} />);
  click([...view.container.querySelectorAll('.index-entry')].find((el) => el.textContent.startsWith('Brownies')));
  expect(onSelect).toHaveBeenCalledWith(recipes[2]);
});
