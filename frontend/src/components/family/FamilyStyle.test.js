import React, { act } from 'react';
import axios from 'axios';
import FamilyStyle, { MODERN_KEY } from './FamilyStyle';
import { useRoute } from '../../utils/router';
import { mount, click, flush, byText } from '../../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const BOXES = [
  { id: 1, username: 'me', display_name: null, name: 'me', recipe_count: 0, is_me: true },
  { id: 2, username: 'ann', display_name: 'Aunt Ann', name: 'Aunt Ann', recipe_count: 0, is_me: false },
];
const CATEGORIES = [{ id: 10, name: 'Soups' }, { id: 20, name: 'Desserts' }];
const card = (id, title, category_id, owner_id = 2, extra = {}) => ({
  id, title, category_id, owner_id, is_family: true, card_style: 'courier', author: null, can_edit: owner_id === 1,
  ingredients: [{ id: id * 10, text: 'flour' }], instructions: [{ id: id * 10 + 1, text: 'bake' }], tips: null, ...extra,
});
const RECIPES = [
  card(1, 'Pound cake', 20),
  card(2, 'Apple pie', 20, 2, { tips: 'Cool only five minutes', author: 'Grandma Ruth' }),
  card(3, 'Bean soup', 10),
  card(4, 'My stew', 10, 1),
  { ...card(5, 'Not family', 10), is_family: false },
];

let view;
let patched;
function Harness() {
  const route = useRoute();
  return <FamilyStyle route={route} recipes={RECIPES} categories={CATEGORIES} onRecipePatched={patched} onAddRecipe={vi.fn()} />;
}
async function open(path) {
  window.history.replaceState(null, '', path);
  patched = vi.fn();
  axios.get.mockResolvedValue({ data: BOXES });
  view = mount(<Harness />);
  await flush();
}
afterEach(() => { if (view) view.unmount(); vi.resetAllMocks(); localStorage.clear(); });

const path = () => window.location.pathname;
const press = (key) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const button = (text) => byText(view.container, 'button', text);

test('the shelf shows every box, labelled with the name shown, with counts from the recipes', async () => {
  await open('/family');
  const labels = [...view.container.querySelectorAll('.closed-box-label')].map((el) => el.textContent);
  expect(labels).toEqual(['me', 'Aunt Ann']);
  const captions = [...view.container.querySelectorAll('.closed-box-caption')].map((el) => el.textContent);
  expect(captions).toEqual(['Your box · 1 card', 'Aunt Ann · 3 cards']);
  click(view.container.querySelectorAll('.closed-box')[1]);
  expect(path()).toBe('/family/ann');
});

test('an open box shows a divider per category, alphabetical, and opening one pulls it out', async () => {
  await open('/family/ann');
  expect(view.container.querySelector('h2').textContent).toBe("Aunt Ann's recipe box");
  const tabs = [...view.container.querySelectorAll('.box-divider-tab')].map((el) => el.textContent);
  expect(tabs).toEqual(['Desserts', 'Soups']);
  click(view.container.querySelector('.box-divider'));
  await flush();
  expect(path()).toBe('/family/ann/c/20');
  const titles = [...view.container.querySelectorAll('.divider-card-list button')].map((el) => el.textContent);
  expect(titles).toEqual(['Apple pie', 'Pound cake']);
  expect(view.container.querySelector('.open-box').classList.contains('open-box-dimmed')).toBe(true);
});

test('Escape goes up one level at a time, back to the shelf', async () => {
  await open('/family/ann/r/2');
  press('Escape');
  await flush();
  expect(path()).toBe('/family/ann/c/20');
  press('Escape');
  await flush();
  expect(path()).toBe('/family/ann');
  press('Escape');
  await flush();
  expect(path()).toBe('/family');
});

test('the arrow keys and Previous / Next thumb through the box, dividers included, across categories', async () => {
  await open('/family/ann/c/20');
  expect(button('‹ Previous').disabled).toBe(true);
  press('ArrowRight');
  await flush();
  expect(path()).toBe('/family/ann/r/2'); // Apple pie
  click(button('Next ›'));
  await flush();
  expect(path()).toBe('/family/ann/r/1'); // Pound cake
  press('ArrowRight');
  await flush();
  expect(path()).toBe('/family/ann/c/10'); // the Soups divider
  press('ArrowRight');
  await flush();
  expect(path()).toBe('/family/ann/r/3');
  expect(button('Next ›').disabled).toBe(true);
  press('ArrowLeft');
  await flush();
  expect(path()).toBe('/family/ann/c/10');
});

test('thumbing replaces the address, so the browser\'s Back still goes up a level', async () => {
  await open('/family/ann/c/20');
  const before = window.history.length;
  press('ArrowRight');
  press('ArrowRight');
  await flush();
  expect(window.history.length).toBe(before);
});

test('keys typed into a field are left alone', async () => {
  await open('/family/ann/r/2');
  const input = document.createElement('input');
  document.body.appendChild(input);
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  expect(path()).toBe('/family/ann/r/2');
  input.remove();
});

test('a card is written in its style with its author, and turns over to its notes', async () => {
  await open('/family/ann/r/2');
  const front = view.container.querySelector('.recipe-index-card');
  expect(front.classList.contains('card-style-courier')).toBe(true);
  expect(front.querySelector('.index-card-title').textContent).toBe('Apple pie');
  expect(front.textContent).toContain('From the kitchen of Grandma Ruth');
  expect(button('↑ Back to Desserts')).toBeDefined();

  click(button('Turn over ↻'));
  const back = view.container.querySelector('.card-back');
  expect(back.textContent).toContain('Cool only five minutes');
  expect(view.container.querySelector('.card-front')).toBeNull(); // only the side facing up is drawn
});

test('without an author, a card is from the kitchen of its owner', async () => {
  await open('/family/ann/r/1');
  expect(view.container.querySelector('.card-byline').textContent).toBe('From the kitchen of Aunt Ann');
});

test('every card opens as a card; the easy-to-read view is for the card it was turned on for', async () => {
  localStorage.setItem(MODERN_KEY, '1'); // left over from when the choice was remembered
  await open('/family/ann/r/2');
  expect(view.container.querySelector('.recipe-index-card')).not.toBeNull();
  click(button('Easy-to-read view'));
  expect(view.container.querySelector('.modern-card')).not.toBeNull();
  expect(view.container.querySelector('.recipe-index-card')).toBeNull();
  click(button('Next ›'));
  expect(path()).toBe('/family/ann/r/1');
  expect(view.container.querySelector('.recipe-index-card')).not.toBeNull();
  expect(view.container.querySelector('.modern-card')).toBeNull();
});

test('when the directions move to the back, the note saying so turns the card over', async () => {
  // jsdom lays nothing out: make the front of the card look too full.
  const sh = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function () { return this.classList.contains('card-front') ? 500 : 0; });
  const ch = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
  try {
    await open('/family/ann/r/1');
    const note = button('Directions on the back ↻');
    expect(view.container.querySelector('.card-front .card-directions')).toBeNull();
    click(note);
    expect(view.container.querySelector('.card-back .card-directions')).not.toBeNull();
  } finally {
    sh.mockRestore(); ch.mockRestore();
  }
});

test('a description is set off from the ingredients by a rule', async () => {
  RECIPES[0].description = 'Dense and buttery';
  try {
    await open('/family/ann/r/1');
    const rule = view.container.querySelector('.card-front .card-rule');
    expect(rule).not.toBeNull();
    expect(rule.previousElementSibling.textContent).toBe('Dense and buttery');
    expect(rule.nextElementSibling.className).toBe('card-ingredients');
  } finally {
    delete RECIPES[0].description;
  }
});

test('only the owner can add a scan of the original card, from the back', async () => {
  await open('/family/ann/r/2');
  click(button('Turn over ↻'));
  expect(view.container.querySelector('.card-scan-actions')).toBeNull();
  view.unmount();

  await open('/family/me/r/4');
  click(button('Turn over ↻'));
  const input = view.container.querySelector('.card-scan-actions input[type="file"]');
  axios.post.mockResolvedValue({ data: { card_scan_path: '/uploads/4-1.jpg' } });
  act(() => {
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'card.jpg', { type: 'image/jpeg' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await flush();
  expect(axios.post.mock.calls[0][0]).toBe('/api/recipes/4/card-scan');
  expect(patched).toHaveBeenCalledWith(4, { card_scan_path: '/uploads/4-1.jpg' });
});

test('an unknown box or card says so instead of showing nothing', async () => {
  await open('/family/nobody');
  expect(view.container.textContent).toContain('There\'s no recipe box for "nobody".');
  view.unmount();
  await open('/family/ann/r/5'); // a recipe that isn't a family recipe
  expect(view.container.textContent).toContain("That card isn't in this box.");
});

test('your own empty box offers to add a family recipe', async () => {
  window.history.replaceState(null, '', '/family/me');
  axios.get.mockResolvedValue({ data: BOXES });
  const onAdd = vi.fn();
  view = mount(<FamilyStyle route={{ name: 'family-box', username: 'me' }} recipes={[]} categories={CATEGORIES} onAddRecipe={onAdd} />);
  await flush();
  expect(view.container.textContent).toContain('Your box is empty.');
  click(button('Add a family recipe'));
  expect(onAdd).toHaveBeenCalled();
});

test('searching the shelf finds cards in every box by title, ingredient or author', async () => {
  await open('/family');
  const input = view.container.querySelector('#family-search-input');
  const results = () => [...view.container.querySelectorAll('.family-search-results li')].map((li) => li.textContent);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'stew');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(results()).toEqual(['My stewYour box']);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'ruth');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(results()).toEqual(["Apple pieAunt Ann's box"]);
  click(view.container.querySelector('.family-search-results button'));
  expect(path()).toBe('/family/ann/r/2');
});

test('a search that matches nothing says so, and non-family recipes are never found', async () => {
  await open('/family');
  const input = view.container.querySelector('#family-search-input');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Not family');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(view.container.querySelector('.family-search-none').textContent).toBe('No family cards match "Not family".');
});

test('Print card prints just this card', async () => {
  await open('/family/ann/r/2');
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    expect(document.body.classList.contains('print-family-card')).toBe(true);
  });
  click(button('Print card'));
  expect(print).toHaveBeenCalled();
  act(() => { window.dispatchEvent(new Event('afterprint')); });
  expect(document.body.classList.contains('print-family-card')).toBe(false);
  const pages = document.querySelectorAll('body > .card-print .card-print-page');
  expect(pages).toHaveLength(2); // front, and a back for the notes
  expect(pages[1].textContent).toContain('Cool only five minutes');
});
