import React from 'react';
import axios from 'axios';
import CookedToday from './CookedToday';
import { todayLocal, daysAgoLocal } from '../utils/dates';
import { mount, click, type, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

let view;
afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const notCooked = { total: 0, my_count: 0, my_latest: null, cooked_by: [] };
const button = (text) => byText(view.container, 'button', text);

async function render(summary = notCooked, onChanged = vi.fn()) {
  view = mount(<CookedToday recipeId={9} summary={summary} onChanged={onChanged} />);
  await flush();
  return onChanged;
}

test('one tap logs today, with no form, and offers undo, change date and a note', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  const onChanged = await render();
  click(button('Cooked today'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/recipes/9/cooks', { cooked_on: todayLocal() });
  expect(onChanged).toHaveBeenCalled();
  expect(view.container.querySelector('.cooked-bar-message').textContent).toBe('Logged for today');
  expect(button('Undo')).toBeDefined();
  expect(button('Change date')).toBeDefined();
  expect(button('Add a note')).toBeDefined();
});

test('undo deletes the entry just logged', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  axios.delete.mockResolvedValue({});
  const onChanged = await render();
  click(button('Cooked today'));
  await flush();
  click(button('Undo'));
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/cooks/41');
  expect(onChanged).toHaveBeenCalledTimes(2);
  expect(view.container.querySelector('.cooked-bar')).toBeNull();
});

test('change date offers yesterday, 2 days ago, and a date picker', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  axios.patch.mockResolvedValue({ data: { id: 41, cooked_on: daysAgoLocal(1), review: null } });
  await render();
  click(button('Cooked today'));
  await flush();
  click(button('Change date'));
  expect(button('2 days ago')).toBeDefined();
  expect(view.container.querySelector('input[type="date"]').max).toBe(todayLocal());
  click(button('Yesterday'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/cooks/41', { cooked_on: daysAgoLocal(1) });
  expect(view.container.querySelector('.cooked-bar-message').textContent).toBe('Logged for yesterday');
});

test('picking a date from the calendar moves the entry there', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  axios.patch.mockResolvedValue({ data: { id: 41, cooked_on: '2026-01-15', review: null } });
  await render();
  click(button('Cooked today'));
  await flush();
  click(button('Change date'));
  type(view.container.querySelector('input[type="date"]'), '2026-01-15');
  click(button('Use this date'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/cooks/41', { cooked_on: '2026-01-15' });
});

test('adding a note saves it on the entry', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  axios.patch.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: 'More garlic' } });
  await render();
  click(button('Cooked today'));
  await flush();
  click(button('Add a note'));
  type(view.container.querySelector('textarea'), 'More garlic');
  click(button('Save note'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/cooks/41', { review: 'More garlic' });
  expect(view.container.querySelector('.cooked-bar-note').textContent).toBe('More garlic');
  expect(button('Edit note')).toBeDefined();
});

test('already logged today: the button says so, and tapping it reopens the bar without a duplicate', async () => {
  const summary = { total: 1, my_count: 1, my_latest: { id: 7, cooked_on: todayLocal(), review: null }, cooked_by: [] };
  await render(summary);
  click(button('✓ Cooked today'));
  await flush();
  expect(axios.post).not.toHaveBeenCalled();
  expect(view.container.querySelector('.cooked-bar-message').textContent).toBe('Already logged for today');
});

test('deleting an entry that was already there asks first; declining keeps it', async () => {
  const summary = { total: 1, my_count: 1, my_latest: { id: 7, cooked_on: todayLocal(), review: 'long note' }, cooked_by: [] };
  axios.delete.mockResolvedValue({});
  await render(summary);
  click(button('✓ Cooked today'));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  click(button('Delete'));
  await flush();
  expect(confirm).toHaveBeenCalled();
  expect(axios.delete).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  click(button('Delete'));
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/cooks/7');
  confirm.mockRestore();
});

test('undoing a cook you just tapped needs no confirmation', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null, already_logged: false } });
  axios.delete.mockResolvedValue({});
  const confirm = vi.spyOn(window, 'confirm');
  await render();
  click(button('Cooked today'));
  await flush();
  click(button('Undo'));
  await flush();
  expect(confirm).not.toHaveBeenCalled();
  expect(axios.delete).toHaveBeenCalledWith('/api/cooks/41');
  confirm.mockRestore();
});

test("'Cooked today' uses the day of the tap, not the day the page was opened", async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 1, 23, 50)); // Nov 1, 11:50 pm
  axios.post.mockResolvedValue({ data: { id: 1, cooked_on: '2026-11-02', review: null } });
  // Yesterday (Nov 1) was logged; the page was opened then.
  await render({ total: 1, my_count: 1, my_latest: { id: 9, cooked_on: '2026-11-01', review: null }, cooked_by: [] });
  vi.setSystemTime(new Date(2026, 10, 2, 19, 0)); // the next evening, same page
  click(button('✓ Cooked today'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/recipes/9/cooks', { cooked_on: '2026-11-02' });
  vi.useRealTimers();
});

test('a future date typed into the picker is refused before saving', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  await render();
  click(button('Cooked today'));
  await flush();
  click(button('Change date'));
  type(view.container.querySelector('input[type="date"]'), '2999-06-01');
  click(button('Use this date'));
  await flush();
  expect(axios.patch).not.toHaveBeenCalled();
  expect(view.container.querySelector('.error-message').textContent).toContain('future');
});

test('a change in the history list closes the bar so it cannot act on stale data', async () => {
  axios.post.mockResolvedValue({ data: { id: 41, cooked_on: todayLocal(), review: null } });
  const onChanged = vi.fn();
  view = mount(<CookedToday recipeId={9} summary={notCooked} onChanged={onChanged} resetKey={0} />);
  await flush();
  click(button('Cooked today'));
  await flush();
  expect(view.container.querySelector('.cooked-bar')).not.toBeNull();
  view.unmount();
  view = mount(<CookedToday recipeId={9} summary={notCooked} onChanged={onChanged} resetKey={1} />);
  await flush();
  expect(view.container.querySelector('.cooked-bar')).toBeNull();
});

test('an error can always be closed', async () => {
  axios.post.mockRejectedValue({ response: { status: 500, data: { error: 'Database is busy' } } });
  await render();
  click(button('Cooked today'));
  await flush();
  expect(view.container.querySelector('.error-message')).not.toBeNull();
  click(view.container.querySelector('.cooked-bar-close'));
  expect(view.container.querySelector('.cooked-bar')).toBeNull();
});

test('a failed save shows why', async () => {
  axios.post.mockRejectedValue({ response: { status: 500, data: { error: 'Database is busy' } } });
  await render();
  click(button('Cooked today'));
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toContain('Database is busy');
});
