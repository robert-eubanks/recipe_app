import React from 'react';
import axios from 'axios';
import Profile from './Profile';
import { AuthContext } from './AuthGate';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { patch: vi.fn(), post: vi.fn() } }));

const USER = { id: 3, email: 'ann@example.com', username: 'ann', display_name: null, name: 'ann', role: 'user', prefs: {} };

let view;
let updateUser;
afterEach(() => { if (view) view.unmount(); vi.resetAllMocks(); });
const f = (id) => view.container.querySelector(`#${id}`);
const render = (onDone = vi.fn()) => {
  updateUser = vi.fn();
  view = mount(
    <AuthContext.Provider value={{ user: USER, logout: vi.fn(), updateUser }}>
      <Profile onDone={onDone} />
    </AuthContext.Provider>
  );
  return onDone;
};
const saveButton = () => byText(view.container, 'button', 'Save');

test('shows the current names, with Save off until something changes', () => {
  render();
  expect(f('profile-username').value).toBe('ann');
  expect(f('profile-display-name').value).toBe('');
  expect(f('profile-display-name').placeholder).toBe('ann');
  expect(saveButton().disabled).toBe(true);
});

test('saves the names and hands the updated user to the app', async () => {
  render();
  const fresh = { ...USER, display_name: 'Aunt Ann', name: 'Aunt Ann' };
  axios.patch.mockResolvedValue({ data: { user: fresh } });
  type(f('profile-display-name'), ' Aunt Ann ');
  submit(view.container.querySelector('form'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/auth/profile', { username: 'ann', display_name: 'Aunt Ann' });
  expect(updateUser).toHaveBeenCalledWith(fresh);
  expect(view.container.querySelector('[role="status"]').textContent).toBe('Saved.');
});

test('shows the server reason, such as a taken username, and keeps the form', async () => {
  render();
  axios.patch.mockRejectedValue({ response: { status: 409, data: { error: 'That username is taken. Choose another.' } } });
  type(f('profile-username'), 'bob');
  submit(view.container.querySelector('form'));
  await flush();
  expect(view.container.querySelector('[role="alert"]').textContent).toBe('That username is taken. Choose another.');
  expect(f('profile-username').value).toBe('bob');
  expect(updateUser).not.toHaveBeenCalled();
});

test('includes the change-password form, and Done leaves the page', () => {
  const onDone = render();
  expect(f('current-password')).not.toBeNull();
  expect(byText(view.container, 'button', 'Cancel')).toBeUndefined();
  click(byText(view.container, 'button', 'Done'));
  expect(onDone).toHaveBeenCalled();
});
