import React, { act } from 'react';
import axios from 'axios';
import RecipeDetail from './RecipeDetail';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const baseRecipe = {
  id: 7,
  title: 'Osso Buco',
  category_id: 1,
  owner_username: 'alice',
  can_edit: false,
  rating_avg: null,
  rating_count: 0,
  my_rating: null,
  tags: [],
  ingredients: [{ id: 1, text: 'veal shanks', section: null }],
  instructions: [{ id: 1, text: 'Braise.', section: null }],
};

let view;
async function render(props = {}, recipe = baseRecipe) {
  axios.get.mockImplementation((url) => {
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  view = mount(
    <RecipeDetail
      recipe={recipe}
      categories={[{ id: 1, name: 'Meat' }]}
      onUpdate={vi.fn()}
      onDelete={vi.fn()}
      onRate={vi.fn()}
      onCookCountChange={vi.fn()}
      {...props}
    />
  );
  await flush();
}

afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const q = (sel) => view.container.querySelector(sel);
const rows = () => Object.fromEntries([...view.container.querySelectorAll('.recipe-display-meta-row')].map((r) => [r.firstElementChild.textContent, r]));
const yourStars = () => rows()['Your Rating'].querySelectorAll('.star');

// ---- who can change a recipe ----

test("someone else's recipe shows no Edit or Delete, but you can still log a cook", async () => {
  await render();
  expect(byText(view.container, 'button', 'Edit')).toBeUndefined();
  expect(byText(view.container, 'button', 'Delete')).toBeUndefined();
  expect(byText(view.container, 'button', 'Cooked today')).toBeDefined();
});

test('your own recipe (or any recipe, as an admin) shows Edit and Delete', async () => {
  await render({}, { ...baseRecipe, can_edit: true });
  expect(byText(view.container, 'button', 'Edit')).toBeDefined();
  expect(byText(view.container, 'button', 'Delete')).toBeDefined();
});

test('Delete asks the parent to delete this recipe', async () => {
  const onDelete = vi.fn();
  await render({ onDelete }, { ...baseRecipe, can_edit: true });
  click(byText(view.container, 'button', 'Delete'));
  expect(onDelete).toHaveBeenCalledWith(7);
});

test('says who added the recipe', async () => {
  await render();
  expect(q('.recipe-display-added-by').textContent).toBe('Added by alice');
});

test('the edit form has no rating or notes, since those are per person', async () => {
  await render({}, { ...baseRecipe, can_edit: true });
  click(byText(view.container, 'button', 'Edit'));
  expect(q('form.recipe-detail')).not.toBeNull(); // the edit form itself
  expect(q('textarea[name="notes"]')).toBeNull();
  expect(q('.star-rating')).toBeNull();
});

// ---- ratings: the average for everyone, plus your own ----

test('shows the average and how many people rated', async () => {
  await render({}, { ...baseRecipe, rating_avg: 4.67, rating_count: 3 });
  expect(rows().Rating.textContent).toContain('4.7 (3 ratings)');
  expect(rows().Rating.querySelectorAll('.star-filled')).toHaveLength(5); // 4.67 rounds to 5 stars
});

test('says so when nobody has rated yet, and uses the singular for one rating', async () => {
  await render();
  expect(rows().Rating.textContent).toContain('No ratings yet');
  view.unmount();
  await render({}, { ...baseRecipe, rating_avg: 3, rating_count: 1 });
  expect(rows().Rating.textContent).toContain('3.0 (1 rating)');
});

test('the average itself is not clickable, only your own rating is', async () => {
  await render({}, { ...baseRecipe, rating_avg: 4, rating_count: 2 });
  expect(rows().Rating.querySelector('.star-rating-interactive')).toBeNull();
  expect(rows()['Your Rating'].querySelector('.star-rating-interactive')).not.toBeNull();
});

test('clicking a star in view mode saves your rating without opening the edit form', async () => {
  const onRate = vi.fn();
  await render({ onRate });
  click(yourStars()[3]);
  expect(onRate).toHaveBeenCalledWith(7, 4);
  expect(q('form.recipe-detail')).toBeNull(); // still in view mode
});

test('you can rate a recipe you cannot edit', async () => {
  const onRate = vi.fn();
  await render({ onRate }, { ...baseRecipe, can_edit: false });
  click(yourStars()[4]);
  expect(onRate).toHaveBeenCalledWith(7, 5);
});

test('shows your current rating, and clicking it again clears just yours', async () => {
  const onRate = vi.fn();
  await render({ onRate }, { ...baseRecipe, rating_avg: 3, rating_count: 2, my_rating: 4 });
  expect(rows()['Your Rating'].querySelectorAll('.star-filled')).toHaveLength(4);
  expect(rows()['Your Rating'].textContent).toContain('Click your rating again to remove it');
  click(yourStars()[3]);
  expect(onRate).toHaveBeenCalledWith(7, 0);
});

test('re-rating with a different star replaces it', async () => {
  const onRate = vi.fn();
  await render({ onRate }, { ...baseRecipe, rating_avg: 4, rating_count: 1, my_rating: 4 });
  click(yourStars()[1]);
  expect(onRate).toHaveBeenCalledWith(7, 2);
});

// ---- comments live on the page ----

test('the recipe page includes the notes & comments thread for this recipe', async () => {
  await render();
  expect(axios.get).toHaveBeenCalledWith('/api/recipes/7/comments');
  expect(view.container.textContent).toContain('Notes & Comments');
  expect(q('textarea[aria-label="Add a note or comment"]')).not.toBeNull();
});

// ---- editing safely ----

const mine = { ...baseRecipe, can_edit: true };
const titleInput = () => q('form input[name="title"]');
const startEdit = () => click(byText(view.container, 'button', 'Edit'));

test('a failed save keeps the form open with everything typed', async () => {
  const onUpdate = vi.fn().mockResolvedValue(false);
  await render({ onUpdate }, mine);
  startEdit();
  type(titleInput(), 'Osso Buco, my way');
  submit(q('form.recipe-detail'));
  await flush();
  expect(onUpdate).toHaveBeenCalledTimes(1);
  expect(titleInput().value).toBe('Osso Buco, my way');
});

test('a successful save closes the form', async () => {
  await render({ onUpdate: vi.fn().mockResolvedValue(true) }, mine);
  startEdit();
  type(titleInput(), 'Renamed');
  submit(q('form.recipe-detail'));
  await flush();
  expect(titleInput()).toBeNull();
});

test('Save is disabled while saving, so a second click does nothing', async () => {
  let finish;
  const onUpdate = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  await render({ onUpdate }, mine);
  startEdit();
  submit(q('form.recipe-detail'));
  await flush();
  const save = byText(view.container, 'button', 'Saving…');
  expect(save.disabled).toBe(true);
  submit(q('form.recipe-detail'));
  await flush();
  expect(onUpdate).toHaveBeenCalledTimes(1);
  finish(true);
  await flush();
});

test('Cancel throws edits away: editing again starts from the saved recipe', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  await render({}, mine);
  startEdit();
  type(titleInput(), 'Something else');
  click(byText(view.container, 'button', 'Cancel'));
  expect(window.confirm).toHaveBeenCalled();
  startEdit();
  expect(titleInput().value).toBe('Osso Buco');
});

test('Cancel with unsaved changes asks first, and saying no keeps editing', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  await render({}, mine);
  startEdit();
  type(titleInput(), 'Half done');
  click(byText(view.container, 'button', 'Cancel'));
  expect(titleInput().value).toBe('Half done');
});

test('Cancel with no changes closes without asking', async () => {
  vi.spyOn(window, 'confirm');
  await render({}, mine);
  startEdit();
  click(byText(view.container, 'button', 'Cancel'));
  expect(window.confirm).not.toHaveBeenCalled();
  expect(titleInput()).toBeNull();
});

test('tips show below the directions, one paragraph per line', async () => {
  await render({}, { ...baseRecipe, tips: 'Use cold butter.\n\nChill the dough.' });
  const tips = q('.recipe-display-tips');
  expect(tips).not.toBeNull();
  expect(tips.querySelector('h2').textContent).toBe('Tips');
  expect([...tips.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Use cold butter.', 'Chill the dough.']);
  expect(q('.recipe-display-columns').compareDocumentPosition(tips) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('no tips means no Tips section at all', async () => {
  await render({}, { ...baseRecipe, tips: null });
  expect(q('.recipe-display-tips')).toBeNull();
  expect(view.container.textContent).not.toContain('Tips');
});

test('a recipe someone else added gets an add button to your recipe box, and remove once it is there', async () => {
  const onToggleBox = vi.fn();
  await render({ onToggleBox }, { ...baseRecipe, owned_by_me: 0, in_my_box: 0, box_added: 0 });
  const add = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Add to my recipe box');
  expect(add).toBeTruthy();
  click(add);
  expect(onToggleBox).toHaveBeenCalledWith(7, true);
  await view.unmount();
  await render({ onToggleBox }, { ...baseRecipe, owned_by_me: 0, in_my_box: 1, box_added: 1 });
  const remove = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Remove from my recipe box');
  click(remove);
  expect(onToggleBox).toHaveBeenLastCalledWith(7, false);
});

test('your own recipe can be taken out of your box like any other', async () => {
  const onToggleBox = vi.fn();
  await render({ onToggleBox }, { ...baseRecipe, owned_by_me: 1, in_my_box: 1, box_added: 0, can_edit: true });
  const remove = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Remove from my recipe box');
  expect(remove).toBeDefined();
  click(remove);
  expect(onToggleBox).toHaveBeenCalledWith(7, false);
});

test('the favorite button shows the count and who favorited, and toggles', async () => {
  const onToggleFavorite = vi.fn();
  await render({ onToggleFavorite }, { ...baseRecipe, fav_count: 2, i_favorited: 0, favorited_by: ['bob', 'fan'] });
  expect(q('.recipe-favorites').textContent).toContain('2 favorites');
  expect(q('.recipe-favorites').textContent).toContain('Favorited by bob, fan');
  const fav = byText(view.container, 'button', '♡ Favorite');
  click(fav);
  expect(onToggleFavorite).toHaveBeenLastCalledWith(7, true);
});

test('unfavoriting from the recipe page, and no favorites line when there are none', async () => {
  const onToggleFavorite = vi.fn();
  await render({ onToggleFavorite }, { ...baseRecipe, fav_count: 1, i_favorited: 1, favorited_by: ['you'] });
  click(byText(view.container, 'button', '♥ Favorited'));
  expect(onToggleFavorite).toHaveBeenLastCalledWith(7, false);
});

test('no favorites line when nobody has favorited a recipe', async () => {
  await render({ onToggleFavorite: vi.fn() }, { ...baseRecipe, fav_count: 0, i_favorited: 0, favorited_by: [] });
  expect(q('.recipe-favorites')).toBeNull();
});


// ---- cook count ----

test('the cook total is passed up so lists update without reloading every recipe', async () => {
  const onCookCountChange = vi.fn();
  await render({ onCookCountChange });
  axios.get.mockImplementation((url) => {
    if (url.endsWith('/cooks/summary')) return Promise.resolve({ data: { total: 3, last_cooked_on: '2026-10-12', my_count: 1, my_latest: null, cooked_by: [] } });
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  view.unmount();
  view = mount(
    <RecipeDetail recipe={baseRecipe} categories={[]} onUpdate={vi.fn()} onDelete={vi.fn()} onRate={vi.fn()} onCookCountChange={onCookCountChange} />
  );
  await flush();
  expect(axios.get).toHaveBeenCalledWith('/api/recipes/7/cooks/summary');
  expect(onCookCountChange).toHaveBeenLastCalledWith(7, 3, '2026-10-12');
});

test('deleting a cook on page 2 of the history stays on page 2', async () => {
  const entries = (ids) => ids.map((id) => ({ id, cooked_on: `2026-10-${String(id).padStart(2, '0')}`, review: null, cooked_by: 'bob', can_delete: true }));
  axios.get.mockImplementation((url, opts) => {
    if (url.endsWith('/cooks/summary')) return Promise.resolve({ data: { total: 8, my_count: 8, my_latest: null, cooked_by: [] } });
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    const page = opts?.params?.page || 1;
    return Promise.resolve({ data: page === 1
      ? { entries: entries([1, 2, 3, 4, 5]), total: 8, page: 1, limit: 5, pages: 2 }
      : { entries: entries([6, 7, 8]), total: 8, page: 2, limit: 5, pages: 2 } });
  });
  axios.delete.mockResolvedValue({});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  view = mount(<RecipeDetail recipe={baseRecipe} categories={[]} onUpdate={vi.fn()} onDelete={vi.fn()} onRate={vi.fn()} />);
  await flush();
  click(byText(view.container, 'button', 'Older ›'));
  await flush();
  expect(view.container.textContent).toContain('Page 2 of 2');
  click(view.container.querySelector('.cook-history-delete'));
  await flush();
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/cooks/6');
  expect(view.container.textContent).toContain('Page 2 of 2');
  window.confirm.mockRestore();
});

test('an older summary response that arrives late is ignored', async () => {
  let resolveFirst;
  let calls = 0;
  axios.get.mockImplementation((url) => {
    if (url.endsWith('/cooks/summary')) {
      calls += 1;
      if (calls === 1) return new Promise((resolve) => { resolveFirst = resolve; });
      return Promise.resolve({ data: { total: 0, last_cooked_on: null, my_count: 0, my_latest: null, cooked_by: [] } });
    }
    if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  });
  axios.post.mockResolvedValue({ data: { id: 5, cooked_on: '2026-11-01', review: null } });
  const onCookCountChange = vi.fn();
  view = mount(<RecipeDetail recipe={baseRecipe} categories={[]} onUpdate={vi.fn()} onDelete={vi.fn()} onRate={vi.fn()} onCookCountChange={onCookCountChange} />);
  await flush();
  // A second load starts (after logging a cook) and finishes first.
  click(byText(view.container, 'button', 'Cooked today'));
  await flush();
  expect(onCookCountChange).toHaveBeenLastCalledWith(7, 0, null);
  // Now the first, older request comes back claiming 1 cook: it must not win.
  resolveFirst({ data: { total: 1, last_cooked_on: '2026-11-01', my_count: 1, my_latest: null, cooked_by: [] } });
  await flush();
  expect(onCookCountChange).toHaveBeenLastCalledWith(7, 0, null);
});

// ---- printing ----

test('Print prints the page with the recipe title as the document title, then restores it', async () => {
  await render();
  document.title = 'Second Helpings';
  const titles = [];
  const print = vi.spyOn(window, 'print').mockImplementation(() => titles.push(document.title));
  click(byText(view.container, 'button', 'Print'));
  expect(print).toHaveBeenCalled();
  expect(titles).toEqual(['Osso Buco']);
  expect(document.title).toBe('Second Helpings');
  print.mockRestore();
});

test('your own rating row is marked so it is left off a printout', async () => {
  await render();
  expect(q('.recipe-display-my-rating')).not.toBeNull();
});

// ---- "We've made this" ----

const summaryWith = (extra) => (url) => {
  if (url.endsWith('/comments')) return Promise.resolve({ data: [] });
  if (url.endsWith('/cooks/summary')) {
    return Promise.resolve({ data: { total: 0, last_cooked_on: null, my_count: 0, my_latest: null, cooked_by: [], made_before: [], i_made_before: false, ...extra } });
  }
  return Promise.resolve({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
};

test('"We\'ve made this" marks a never-logged recipe as cooked, with no date, and can be undone', async () => {
  const onMadeBeforeChange = vi.fn();
  await render({ onMadeBeforeChange });
  axios.get.mockImplementation(summaryWith({}));
  axios.put.mockResolvedValueOnce({ data: { made_before_count: 1, i_made_before: true, made_before: [{ name: 'me', is_me: true }] } });
  click(byText(view.container, 'button', "We've made this"));
  await flush();
  expect(axios.put).toHaveBeenCalledWith('/api/recipes/7/made-before', { made: true });
  expect(axios.post).not.toHaveBeenCalled(); // no dated cook is logged
  expect(onMadeBeforeChange).toHaveBeenCalledWith(7, 1, true);
  const pressed = byText(view.container, 'button', "✓ We've made this");
  expect(pressed.getAttribute('aria-pressed')).toBe('true');
  expect(q('.cook-history-summary').textContent).toContain('Made before (no date): you');

  axios.put.mockResolvedValueOnce({ data: { made_before_count: 0, i_made_before: false, made_before: [] } });
  click(pressed);
  await flush();
  expect(axios.put).toHaveBeenLastCalledWith('/api/recipes/7/made-before', { made: false });
  expect(onMadeBeforeChange).toHaveBeenLastCalledWith(7, 0, false);
  expect(byText(view.container, 'button', "We've made this")).toBeDefined();
});

test('"We\'ve made this" is not offered once someone has logged a dated cook', async () => {
  axios.get.mockImplementation(summaryWith({ total: 2, cooked_by: [{ name: 'bob', count: 2, is_me: false }] }));
  view = mount(<RecipeDetail recipe={baseRecipe} categories={[]} onUpdate={vi.fn()} onDelete={vi.fn()} onRate={vi.fn()} />);
  await flush();
  expect(byText(view.container, 'button', "We've made this")).toBeUndefined();
});

test('your own "We\'ve made this" mark can still be undone after a dated cook', async () => {
  axios.get.mockImplementation(summaryWith({ total: 1, cooked_by: [{ name: 'bob', count: 1 }], i_made_before: true, made_before: [{ name: 'me', is_me: true }] }));
  view = mount(<RecipeDetail recipe={baseRecipe} categories={[]} onUpdate={vi.fn()} onDelete={vi.fn()} onRate={vi.fn()} />);
  await flush();
  expect(byText(view.container, 'button', "✓ We've made this")).toBeDefined();
});

test('a failed "We\'ve made this" says so and changes nothing', async () => {
  const onMadeBeforeChange = vi.fn();
  await render({ onMadeBeforeChange });
  axios.put.mockRejectedValueOnce(new Error('offline'));
  click(byText(view.container, 'button', "We've made this"));
  await flush();
  expect(q('.error-message').textContent).toContain("Couldn't save that");
  expect(onMadeBeforeChange).not.toHaveBeenCalled();
  expect(byText(view.container, 'button', "We've made this")).toBeDefined();
});

// ---- menu and shopping list ----

test('Add to menu toggles the recipe on and off your menu', async () => {
  const onToggleMenu = vi.fn();
  await render({ onToggleMenu });
  click(byText(view.container, 'button', 'Add to this week'));
  expect(onToggleMenu).toHaveBeenCalledWith(7, true);
  view.unmount();
  await render({ onToggleMenu }, { ...baseRecipe, on_my_menu: 1 });
  const on = byText(view.container, 'button', '✓ This week');
  expect(on.getAttribute('aria-pressed')).toBe('true');
  click(on);
  expect(onToggleMenu).toHaveBeenLastCalledWith(7, false);
});

test('Add to shopping list opens the ingredient picker, then says what was added', async () => {
  const onOpenShoppingList = vi.fn();
  await render({ onOpenShoppingList });
  axios.post.mockResolvedValue({ data: { items: [] } });
  click(byText(view.container, 'button', 'Add to shopping list'));
  expect(q('.shopping-picker').textContent).toContain('veal shanks');
  click(byText(view.container, 'button', 'Add 1 item'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/shopping/items', { items: [{ text: 'veal shanks', recipe_id: 7 }] });
  expect(q('.shopping-picker')).toBeNull();
  expect(q('.shopping-added').textContent).toContain('Added 1 item to your shopping list');
  click(byText(view.container, 'button', 'View list'));
  expect(onOpenShoppingList).toHaveBeenCalled();
});

// ---- cook mode ----

const settle = () => act(() => new Promise((resolve) => { setTimeout(resolve, 50); }));

test('Start cooking opens the recipe with things to tick off; Done closes it and keeps the ticks', async () => {
  await render();
  const start = window.history.length;
  click(byText(view.container, 'button', 'Start cooking'));
  expect(window.history.length).toBe(start + 1); // so Back closes it
  expect(q('.cook-mode').textContent).toContain('veal shanks');
  expect(q('.cook-mode').textContent).toContain('Braise.');
  click(q('.cook-mode input[type="checkbox"]'));
  expect(q('.cook-mode input[type="checkbox"]').checked).toBe(true);
  click(byText(view.container, 'button', 'Done'));
  await settle();
  expect(q('.cook-mode')).toBeNull();
  click(byText(view.container, 'button', 'Start cooking'));
  expect(q('.cook-mode input[type="checkbox"]').checked).toBe(true);
});

test('cook mode keeps the screen on while open, and says when it cannot', async () => {
  const release = vi.fn();
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: vi.fn().mockResolvedValue({ release }) } });
  try {
    await render();
    click(byText(view.container, 'button', 'Start cooking'));
    await flush();
    expect(q('.cook-mode-status').textContent).toContain('will stay on');
    click(byText(view.container, 'button', 'Done'));
    await settle();
    expect(release).toHaveBeenCalledTimes(1);
  } finally {
    delete navigator.wakeLock;
  }
  click(byText(view.container, 'button', 'Start cooking'));
  await flush();
  expect(q('.cook-mode-status').textContent).toContain('may turn off');
});
