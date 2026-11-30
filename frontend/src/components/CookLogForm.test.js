import React from 'react';
import axios from 'axios';
import CookLogForm, { todayLocal } from './CookLogForm';
import { AuthContext } from './AuthGate';
import { mount, click, type, submit, flush, byText } from '../testUtils';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn() }));

let view;
afterEach(() => {
  if (view) view.unmount();
  jest.resetAllMocks();
});

const recipe = { id: 9, title: 'Chili' };

test('todayLocal formats the local date as YYYY-MM-DD', () => {
  expect(todayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('saves the cook with date, review and name, then calls onSaved', async () => {
  axios.post.mockResolvedValue({ data: {} });
  const onSaved = jest.fn();
  view = mount(<CookLogForm recipe={recipe} onSaved={onSaved} onCancel={() => {}} />);
  expect(view.container.textContent).toContain('Cooked: Chili');

  type(view.container.querySelector('input[type="text"]'), 'Gunny');
  type(view.container.querySelector('textarea'), 'Needs more cumin');
  submit(view.container.querySelector('form'));
  await flush();

  expect(axios.post).toHaveBeenCalledWith('/api/recipes/9/cooks', {
    cooked_on: todayLocal(),
    review: 'Needs more cumin',
    cooked_by: 'Gunny',
  });
  expect(onSaved).toHaveBeenCalled();
});

test('leaves the name blank (meaning "me") and shows the username as the placeholder', async () => {
  axios.post.mockResolvedValue({ data: {} });
  view = mount(
    <AuthContext.Provider value={{ user: { username: 'alice' }, logout: jest.fn() }}>
      <CookLogForm recipe={recipe} onSaved={() => {}} onCancel={() => {}} />
    </AuthContext.Provider>
  );
  const input = view.container.querySelector('input[type="text"]');
  expect(input.value).toBe('');
  expect(input.placeholder).toBe('alice');
  submit(view.container.querySelector('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/recipes/9/cooks', { cooked_on: todayLocal(), review: '', cooked_by: '' });
});

test('does not remember a name between visits (shared devices)', () => {
  localStorage.setItem('recipe-app:cooked-by', 'Someone Else');
  view = mount(<CookLogForm recipe={recipe} onSaved={() => {}} onCancel={() => {}} />);
  expect(view.container.querySelector('input[type="text"]').value).toBe('');
  localStorage.clear();
});

test('shows the server error and stays on the form when saving fails', async () => {
  axios.post.mockRejectedValue({ response: { data: { error: 'cooked_on must be YYYY-MM-DD' } } });
  const onSaved = jest.fn();
  view = mount(<CookLogForm recipe={recipe} onSaved={onSaved} onCancel={() => {}} />);
  submit(view.container.querySelector('form'));
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toBe('cooked_on must be YYYY-MM-DD');
  expect(onSaved).not.toHaveBeenCalled();
});

test('Cancel calls onCancel without saving', () => {
  const onCancel = jest.fn();
  view = mount(<CookLogForm recipe={recipe} onSaved={() => {}} onCancel={onCancel} />);
  click(byText(view.container, 'button', 'Cancel'));
  expect(onCancel).toHaveBeenCalled();
  expect(axios.post).not.toHaveBeenCalled();
});
