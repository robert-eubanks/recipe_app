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
  expect(view.container.querySelector('.cooked-bar-message').textContent).toBe('Logged for today');
});

test('a failed save shows why', async () => {
  axios.post.mockRejectedValue({ response: { status: 500, data: { error: 'Database is busy' } } });
  await render();
  click(button('Cooked today'));
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toContain('Database is busy');
});
