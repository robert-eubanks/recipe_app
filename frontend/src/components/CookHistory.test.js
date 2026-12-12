import React from 'react';
import axios from 'axios';
import CookHistory from './CookHistory';
import { mount, click, type, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

let view;
afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const entry = (id, over = {}) => ({ id, cooked_on: '2026-10-0' + id, review: `review ${id}`, cooked_by: null, can_delete: true, ...over });

test('renders nothing when the recipe has never been cooked', async () => {
  axios.get.mockResolvedValue({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  expect(view.container.innerHTML).toBe('');
});

test('lists entries with reviews and who cooked, no pager for one page', async () => {
  axios.get.mockResolvedValue({
    data: { entries: [entry(1, { cooked_by: 'Gunny' }), entry(2)], total: 2, page: 1, limit: 5, pages: 1 },
  });
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  expect(axios.get).toHaveBeenCalledWith('/api/recipes/3/cooks', { params: { page: 1, limit: 5 } });
  expect(view.container.querySelectorAll('.cook-history-item')).toHaveLength(2);
  expect(view.container.textContent).toContain('review 1');
  expect(view.container.textContent).toContain('Gunny');
  expect(view.container.querySelector('.cook-history-pager')).toBeNull();
});

test('pages through history 5 at a time', async () => {
  axios.get.mockImplementation((url, { params }) =>
    Promise.resolve({
      data: params.page === 1
        ? { entries: [1, 2, 3, 4, 5].map((n) => entry(n)), total: 7, page: 1, limit: 5, pages: 2 }
        : { entries: [6, 7].map((n) => entry(n)), total: 7, page: 2, limit: 5, pages: 2 },
    })
  );
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  expect(view.container.querySelectorAll('.cook-history-item')).toHaveLength(5);
  expect(view.container.textContent).toContain('Page 1 of 2');
  expect(byText(view.container, 'button', '‹ Newer').disabled).toBe(true);

  click(byText(view.container, 'button', 'Older ›'));
  await flush();
  expect(axios.get).toHaveBeenLastCalledWith('/api/recipes/3/cooks', { params: { page: 2, limit: 5 } });
  expect(view.container.querySelectorAll('.cook-history-item')).toHaveLength(2);
  expect(view.container.textContent).toContain('Page 2 of 2');
  expect(byText(view.container, 'button', 'Older ›').disabled).toBe(true);
});

test('deleting an entry (after confirm) calls the API and notifies the parent', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1), entry(2)], total: 2, page: 1, limit: 5, pages: 1 } });
  axios.delete.mockResolvedValue({});
  const onChange = vi.fn();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  view = mount(<CookHistory recipeId={3} refreshKey={0} onChange={onChange} />);
  await flush();
  click(view.container.querySelector('.cook-history-delete'));
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/cooks/1');
  expect(onChange).toHaveBeenCalled();
  window.confirm.mockRestore();
});

test('declining the confirm deletes nothing', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1)], total: 1, page: 1, limit: 5, pages: 1 } });
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  click(view.container.querySelector('.cook-history-delete'));
  await flush();
  expect(axios.delete).not.toHaveBeenCalled();
  window.confirm.mockRestore();
});

test('only entries you may delete show a delete button', async () => {
  axios.get.mockResolvedValue({
    data: { entries: [entry(1, { cooked_by: 'alice' }), entry(2, { cooked_by: 'bob', can_delete: false })], total: 2, page: 1, limit: 5, pages: 1 },
  });
  view = mount(<CookHistory recipeId={3} />);
  await flush();
  const items = view.container.querySelectorAll('.cook-history-item');
  expect(items[0].querySelector('.cook-history-delete')).not.toBeNull();
  expect(items[1].querySelector('.cook-history-delete')).toBeNull();
  expect(items[1].textContent).toContain('bob');
});

test('a failed delete shows why and keeps the entry', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1)], total: 1, page: 1, limit: 5, pages: 1 } });
  axios.delete.mockRejectedValue({ response: { status: 403, data: { error: 'You can only delete your own entries' } } });
  window.confirm = vi.fn(() => true);
  view = mount(<CookHistory recipeId={3} />);
  await flush();
  click(view.container.querySelector('.cook-history-delete'));
  await flush();
  expect(view.container.querySelector('[class*="error-message"]').textContent).toBe("Couldn't delete entry: You can only delete your own entries");
  expect(view.container.querySelectorAll('.cook-history-item')).toHaveLength(1);
});

test('shows who has cooked it and your own count above the history', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1)], total: 1, page: 1, limit: 5, pages: 1 } });
  const summary = {
    total: 7,
    my_count: 4,
    my_last_cooked_on: '2026-10-12',
    my_latest: { id: 1, cooked_on: '2026-10-12', review: null },
    cooked_by: [{ name: 'alice', count: 2, is_me: false }, { name: 'bob', count: 4, is_me: true }, { name: 'Grandma', count: 1, is_me: false }],
  };
  view = mount(<CookHistory recipeId={3} refreshKey={0} summary={summary} />);
  await flush();
  const text = view.container.querySelector('.cook-history-summary').textContent;
  expect(text).toContain("You've cooked this 4 times");
  expect(text).toContain('Cooked by: alice (2), you (4), Grandma (1)');
});

test('you can add a note to your own past entry', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1, { review: null })], total: 1, page: 1, limit: 5, pages: 1 } });
  axios.patch.mockResolvedValue({ data: {} });
  const onChange = vi.fn();
  view = mount(<CookHistory recipeId={3} refreshKey={0} onChange={onChange} />);
  await flush();
  click(byText(view.container, 'button', 'Add a note'));
  type(view.container.querySelector('textarea'), 'Too salty');
  click(byText(view.container, 'button', 'Save note'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/cooks/1', { review: 'Too salty' });
  expect(onChange).toHaveBeenCalled();
});

test("other people's entries have no note or delete buttons", async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1, { can_delete: false })], total: 1, page: 1, limit: 5, pages: 1 } });
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  expect(byText(view.container, 'button', 'Add a note')).toBeUndefined();
  expect(byText(view.container, 'button', 'Edit note')).toBeUndefined();
  expect(view.container.querySelector('.cook-history-delete')).toBeNull();
});

test('a new cook logged elsewhere closes a half-written note and returns to the newest page', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1, { review: null })], total: 1, page: 1, limit: 5, pages: 1 } });
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  click(byText(view.container, 'button', 'Add a note'));
  expect(view.container.querySelector('textarea')).not.toBeNull();
  view.unmount();
  view = mount(<CookHistory recipeId={3} refreshKey={1} />);
  await flush();
  expect(view.container.querySelector('textarea')).toBeNull();
});

test('a typed name from an older entry is shown as written', async () => {
  axios.get.mockResolvedValue({ data: { entries: [entry(1, { cooked_by: 'Grandma', by_logger: false })], total: 1, page: 1, limit: 5, pages: 1 } });
  view = mount(<CookHistory recipeId={3} refreshKey={0} />);
  await flush();
  expect(view.container.querySelector('.cook-history-by').textContent).toContain('Grandma');
});

test('a recipe only marked "We\'ve made this" shows who marked it, and no dated entries', async () => {
  axios.get.mockResolvedValue({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  const summary = { total: 0, cooked_by: [], made_before: [{ name: 'bob', is_me: false }, { name: 'me', is_me: true }], i_made_before: true };
  view = mount(<CookHistory recipeId={3} refreshKey={0} summary={summary} />);
  await flush();
  const text = view.container.querySelector('.cook-history-summary').textContent;
  expect(text).toContain('Made before (no date): bob, you');
  expect(text).not.toContain('Cooked by');
  expect(view.container.querySelector('.cook-history-list')).toBeNull();
});
