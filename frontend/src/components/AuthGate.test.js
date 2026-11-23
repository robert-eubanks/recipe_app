import React, { act, useContext } from 'react';
import axios from 'axios';
import AuthGate, { AuthContext } from './AuthGate';
import { mount, click, type, submit, flush, byText } from '../testUtils';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  interceptors: { response: { use: jest.fn(() => 1), eject: jest.fn() } },
}));

function Child() {
  const { logout } = useContext(AuthContext);
  return (
    <div>
      <span className="app">the app</span>
      {logout && <button type="button" onClick={logout}>Log out</button>}
    </div>
  );
}

let view;
async function render(session) {
  axios.get.mockResolvedValue({ data: session });
  view = mount(<AuthGate><Child /></AuthGate>);
  await flush();
}

const passwordInput = () => view.container.querySelector('input[type="password"]');
const hasApp = () => view.container.querySelector('.app') !== null;

afterEach(() => {
  if (view) view.unmount();
  jest.clearAllMocks();
});

test('renders the app straight away when no password is required', async () => {
  await render({ authRequired: false, authenticated: true });
  expect(hasApp()).toBe(true);
  expect(passwordInput()).toBeNull();
  expect(byText(view.container, 'button', 'Log out')).toBeUndefined();
});

test('renders the app when already signed in, and offers log out', async () => {
  await render({ authRequired: true, authenticated: true });
  expect(hasApp()).toBe(true);
  expect(byText(view.container, 'button', 'Log out')).toBeDefined();
});

test('shows the login screen, not the app, when a password is required', async () => {
  await render({ authRequired: true, authenticated: false });
  expect(passwordInput()).not.toBeNull();
  expect(hasApp()).toBe(false);
});

test('signing in with the right password reveals the app', async () => {
  await render({ authRequired: true, authenticated: false });
  axios.post.mockResolvedValue({ data: {} });
  type(passwordInput(), 'pancakes');
  submit(view.container.querySelector('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/login', { password: 'pancakes' });
  expect(hasApp()).toBe(true);
});

test('a wrong password shows the server error and stays on the login screen', async () => {
  await render({ authRequired: true, authenticated: false });
  axios.post.mockRejectedValue({ response: { status: 401, data: { error: 'Incorrect password' } } });
  type(passwordInput(), 'nope');
  submit(view.container.querySelector('form'));
  await flush();
  expect(view.container.querySelector('[role="alert"]').textContent).toBe('Incorrect password');
  expect(hasApp()).toBe(false);
});

test('logging out returns to the login screen', async () => {
  await render({ authRequired: true, authenticated: true });
  axios.post.mockResolvedValue({ data: {} });
  click(byText(view.container, 'button', 'Log out'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/logout');
  expect(passwordInput()).not.toBeNull();
  expect(hasApp()).toBe(false);
});

test('a 401 from any request sends the visitor back to login', async () => {
  await render({ authRequired: true, authenticated: true });
  const onRejected = axios.interceptors.response.use.mock.calls[0][1];
  await act(async () => {
    await expect(onRejected({ response: { status: 401 }, config: { url: '/api/recipes' } })).rejects.toBeDefined();
  });
  expect(passwordInput()).not.toBeNull();
});

test('if the session check fails, the app still loads', async () => {
  axios.get.mockRejectedValue(new Error('network'));
  view = mount(<AuthGate><Child /></AuthGate>);
  await flush();
  expect(hasApp()).toBe(true);
});
