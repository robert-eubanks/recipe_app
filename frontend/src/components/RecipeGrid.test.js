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
  const onSelect = vi.fn();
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

test('shows how often and when a recipe was last cooked, and nothing for never-cooked', () => {
  view = mount(<RecipeGrid recipes={[
    { id: 1, title: 'Chili', cook_count: 3, last_cooked_on: '2026-10-12' },
    { id: 2, title: 'Pie', cook_count: 1, last_cooked_on: '2026-09-01' },
    { id: 3, title: 'Soup', cook_count: 0, last_cooked_on: null },
  ]} onSelectRecipe={() => {}} />);
  const lines = [...view.container.querySelectorAll('.recipe-card')].map((c) => c.querySelector('.recipe-card-cooked')?.textContent || null);
  expect(lines[0]).toMatch(/^Cooked 3× · last /);
  expect(lines[0]).toContain('2026');
  expect(lines[1]).toMatch(/^Cooked once · last /);
  expect(lines[2]).toBeNull();
});

test('a recipe marked "We\'ve made this" but never logged with a date says "Made before"', () => {
  view = mount(<RecipeGrid recipes={[{ ...recipes[0], cook_count: 0, made_before_count: 2 }]} onSelectRecipe={() => {}} />);
  expect(view.container.querySelector('.recipe-card-cooked').textContent).toBe('Made before');
});

test('with a selection, cards are checkboxes that toggle instead of opening', () => {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  view = mount(<RecipeGrid recipes={recipes} onSelectRecipe={onSelect} selected={new Set([2])} onToggleSelected={onToggle} />);
  const checks = view.container.querySelectorAll('.recipe-card-check');
  expect([...checks].map((c) => c.checked)).toEqual([false, true]);
  expect(checks[0].getAttribute('aria-label')).toBe('Select Pho');
  click(checks[0]);
  expect(onToggle).toHaveBeenCalledWith(1);
  expect(onSelect).not.toHaveBeenCalled();
});
