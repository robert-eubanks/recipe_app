import React from 'react';
import RecipeGrid from './RecipeGrid';
import { mount, click } from '../testUtils';

let view;
afterEach(() => view && view.unmount());

const recipes = [
  { id: 1, title: 'Pho', category_name: 'Soup', image_path: '/uploads/pho.jpg' },
  { id: 2, title: 'Toast', category_name: null, image_path: null },
];

test('shows photo, title and category for each recipe', () => {
  view = mount(<RecipeGrid recipes={recipes} onSelectRecipe={() => {}} />);
  const cards = view.container.querySelectorAll('.recipe-card');
  expect(cards).toHaveLength(2);
  expect(cards[0].querySelector('img').getAttribute('src')).toBe('/uploads/pho.jpg');
  expect(cards[0].textContent).toContain('Pho');
  expect(cards[0].textContent).toContain('Soup');
});

test('falls back to "Food" placeholder and "Uncategorized"', () => {
  view = mount(<RecipeGrid recipes={recipes} onSelectRecipe={() => {}} />);
  const card = view.container.querySelectorAll('.recipe-card')[1];
  expect(card.querySelector('img')).toBeNull();
  expect(card.querySelector('.recipe-card-placeholder').textContent).toBe('Food');
  expect(card.textContent).toContain('Uncategorized');
});

test('clicking a card selects that recipe', () => {
  const onSelect = jest.fn();
  view = mount(<RecipeGrid recipes={recipes} onSelectRecipe={onSelect} />);
  click(view.container.querySelectorAll('.recipe-card')[1]);
  expect(onSelect).toHaveBeenCalledWith(recipes[1]);
});

test('shows the empty message when there are no recipes', () => {
  view = mount(<RecipeGrid recipes={[]} onSelectRecipe={() => {}} emptyMessage="Nothing here" />);
  expect(view.container.textContent).toBe('Nothing here');
});

test('shows the average rating and how many people rated, only when rated', () => {
  const rated = [
    { id: 1, title: 'Rated', category_name: 'Soup', image_path: null, rating_avg: 4.67, rating_count: 3 },
    { id: 2, title: 'Once', category_name: 'Soup', image_path: null, rating_avg: 5, rating_count: 1 },
    { id: 3, title: 'Unrated', category_name: 'Soup', image_path: null, rating_avg: null, rating_count: 0 },
  ];
  view = mount(<RecipeGrid recipes={rated} onSelectRecipe={() => {}} />);
  const cards = view.container.querySelectorAll('.recipe-card');
  expect(cards[0].querySelector('.recipe-card-rating').textContent).toBe('★ 4.7 (3)');
  expect(cards[0].querySelector('.recipe-card-rating').getAttribute('aria-label')).toBe('Average rating 4.7 out of 5 from 3 ratings');
  expect(cards[1].querySelector('.recipe-card-rating').getAttribute('aria-label')).toBe('Average rating 5.0 out of 5 from 1 rating');
  expect(cards[2].querySelector('.recipe-card-rating')).toBeNull();
});
