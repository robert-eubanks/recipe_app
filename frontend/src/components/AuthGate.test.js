import React, { act, useContext } from 'react';
import axios from 'axios';
import AuthGate, { AuthContext } from './AuthGate';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    interceptors: { response: { use: vi.fn(() => 1), eject: vi.fn() } },
  },
}));

const alice = { id: 1, email: 'alice@example.com', username: 'alice', role: 'user' };

function Child() {
  const { user, logout } = useContext(AuthContext);
  return (
    <div className="app">
      <span className="who">{user.username}</span>
      <button type="button" onClick={logout}>Log out</button>
    </div>
  );
}

let view;
const q = (sel) => view.container.querySelector(sel);
const hasApp = () => q('.app') !== null;
const field = (id) => q(`#${id}`);
const go = (url) => window.history.pushState({}, '', url);

async function render({ me = { user: null }, extra = {} } = {}) {
  axios.get.mockImplementation((url) => {
    if (url === '/api/auth/me') return me instanceof Error ? Promise.reject(me) : Promise.resolve({ data: me });
    if (extra[url]) return extra[url]();
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  view = mount(<AuthGate><Child /></AuthGate>);
  await flush();
}

afterEach(() => {
  if (view) view.unmount();
  view = null;
  go('/');
  vi.clearAllMocks();
});

// ---- the basics ----

test('shows the app, and who is signed in, when there is a session', async () => {
  await render({ me: { user: alice } });
  expect(hasApp()).toBe(true);
  expect(q('.who').textContent).toBe('alice');
});

test('shows sign-in, and none of the app, when signed out', async () => {
  await render();
  expect(hasApp()).toBe(false);
  expect(field('login-identifier')).not.toBeNull();
  expect(field('login-password').type).toBe('password');
});

test('says so when the server cannot be reached, and can retry', async () => {
  await render({ me: new Error('network') });
  expect(q('[role="alert"]').textContent).toMatch(/Couldn't reach the server/);
  axios.get.mockResolvedValue({ data: { user: alice } });
  click(byText(view.container, 'button', 'Try again'));
  await flush();
  expect(hasApp()).toBe(true);
});

// ---- sign in ----

test('signing in with email or username shows the app', async () => {
  await render();
  axios.post.mockResolvedValue({ data: { user: alice } });
  type(field('login-identifier'), '  alice  ');
  type(field('login-password'), 'a long passphrase');
  submit(q('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/auth/login', { identifier: 'alice', password: 'a long passphrase' });
  expect(q('.who').textContent).toBe('alice');
});

test('a failed sign-in shows the server message and clears the password', async () => {
  await render();
  axios.post.mockRejectedValue({ response: { status: 401, data: { error: 'Incorrect email/username or password' } } });
  type(field('login-identifier'), 'alice');
  type(field('login-password'), 'wrong password');
  submit(q('form'));
  await flush();
  expect(q('[role="alert"]').textContent).toBe('Incorrect email/username or password');
  expect(field('login-password').value).toBe('');
  expect(hasApp()).toBe(false);
});

test('the sign-in button stays disabled until both fields are filled', async () => {
  await render();
  const button = byText(view.container, 'button', 'Sign in');
  expect(button.disabled).toBe(true);
  type(field('login-identifier'), 'alice');
  expect(button.disabled).toBe(true);
  type(field('login-password'), 'x');
  expect(button.disabled).toBe(false);
});

test('Show reveals the password and Hide conceals it again', async () => {
  await render();
  click(byText(view.container, 'button', 'Show'));
  expect(field('login-password').type).toBe('text');
  click(byText(view.container, 'button', 'Hide'));
  expect(field('login-password').type).toBe('password');
});

test('logging out returns to sign-in', async () => {
  await render({ me: { user: alice } });
  axios.post.mockResolvedValue({ data: {} });
  click(byText(view.container, 'button', 'Log out'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/auth/logout');
  expect(hasApp()).toBe(false);
  expect(field('login-identifier')).not.toBeNull();
});

test('a 401 from any request signs the visitor out, except from the sign-in calls themselves', async () => {
  await render({ me: { user: alice } });
  const onRejected = axios.interceptors.response.use.mock.calls[0][1];
  await act(async () => {
    await expect(onRejected({ response: { status: 401 }, config: { url: '/api/auth/login' } })).rejects.toBeDefined();
  });
  expect(hasApp()).toBe(true);
  await act(async () => {
    await expect(onRejected({ response: { status: 401 }, config: { url: '/api/recipes' } })).rejects.toBeDefined();
  });
  expect(hasApp()).toBe(false);
  expect(field('login-identifier')).not.toBeNull();
});

// ---- forgotten password ----

test('forgot password sends the email address and shows a neutral confirmation', async () => {
  await render();
  click(byText(view.container, 'button', 'Forgot your password?'));
  axios.post.mockResolvedValue({ data: { message: 'ok' } });
  type(field('forgot-email'), 'alice@example.com');
  submit(q('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/auth/forgot', { email: 'alice@example.com' });
  expect(q('[role="status"]').textContent).toMatch(/If that address belongs to an account/);
  click(byText(view.container, 'button', 'Back to sign in'));
  expect(field('login-identifier')).not.toBeNull();
});

// ---- accepting an invitation ----

describe('accepting an invitation', () => {
  const inviteOk = () => Promise.resolve({ data: { email: 'new@example.com' } });

  test('shows the invited email and asks for a username and password', async () => {
    go('/accept-invite?token=abc123');
    await render({ extra: { '/api/auth/invite': inviteOk } });
    expect(axios.get).toHaveBeenCalledWith('/api/auth/invite', { params: { token: 'abc123' } });
    expect(field('invite-email').value).toBe('new@example.com');
    expect(field('invite-email').readOnly).toBe(true);
    expect(field('invite-password').getAttribute('autocomplete')).toBe('new-password');
    expect(field('invite-username').getAttribute('autocomplete')).toBe('username');
  });

  test('refuses mismatched passwords without calling the server', async () => {
    go('/accept-invite?token=abc123');
    await render({ extra: { '/api/auth/invite': inviteOk } });
    type(field('invite-username'), 'newbie');
    type(field('invite-password'), 'a long passphrase');
    type(field('invite-confirm'), 'a different passphrase');
    submit(q('form'));
    await flush();
    expect(q('[role="alert"]').textContent).toBe("The two passwords don't match");
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('creating the account signs in, shows the app, and leaves the invite URL', async () => {
    go('/accept-invite?token=abc123');
    await render({ extra: { '/api/auth/invite': inviteOk } });
    axios.post.mockResolvedValue({ data: { user: { ...alice, username: 'newbie' } } });
    type(field('invite-username'), ' newbie ');
    type(field('invite-password'), 'a long passphrase');
    type(field('invite-confirm'), 'a long passphrase');
    submit(q('form'));
    await flush();
    expect(axios.post).toHaveBeenCalledWith('/api/auth/accept-invite', { token: 'abc123', username: 'newbie', password: 'a long passphrase' });
    expect(q('.who').textContent).toBe('newbie');
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('');
  });

  test('shows the server\'s reason when the username or password is refused', async () => {
    go('/accept-invite?token=abc123');
    await render({ extra: { '/api/auth/invite': inviteOk } });
    axios.post.mockRejectedValue({ response: { status: 409, data: { error: 'That username is taken. Choose another.' } } });
    type(field('invite-username'), 'taken');
    type(field('invite-password'), 'a long passphrase');
    type(field('invite-confirm'), 'a long passphrase');
    submit(q('form'));
    await flush();
    expect(q('[role="alert"]').textContent).toBe('That username is taken. Choose another.');
    expect(field('invite-username').value).toBe('taken');
  });

  test('an invalid or expired link explains itself and offers sign-in', async () => {
    go('/accept-invite?token=bad');
    await render({ extra: { '/api/auth/invite': () => Promise.reject({ response: { status: 400, data: { error: 'This invitation link is invalid or has expired. Ask the administrator for a new one.' } } }) } });
    expect(q('[role="alert"]').textContent).toMatch(/invalid or has expired/);
    expect(field('invite-password')).toBeNull();
    click(byText(view.container, 'button', 'Go to sign in'));
    expect(field('login-identifier')).not.toBeNull();
    expect(window.location.pathname).toBe('/');
  });
});

// ---- resetting a password from the emailed link ----

describe('resetting a password', () => {
  const resetOk = () => Promise.resolve({ data: { username: 'alice' } });

  test('asks for a new password for the right account', async () => {
    go('/reset-password?token=zzz');
    await render({ extra: { '/api/auth/reset': resetOk } });
    expect(axios.get).toHaveBeenCalledWith('/api/auth/reset', { params: { token: 'zzz' } });
    expect(view.container.textContent).toMatch(/Resetting the password for alice/);
    expect(field('reset-password').getAttribute('autocomplete')).toBe('new-password');
  });

  test('a successful reset returns to sign-in with a confirmation', async () => {
    go('/reset-password?token=zzz');
    await render({ extra: { '/api/auth/reset': resetOk } });
    axios.post.mockResolvedValue({ data: {} });
    type(field('reset-password'), 'a brand new passphrase');
    type(field('reset-confirm'), 'a brand new passphrase');
    submit(q('form'));
    await flush();
    expect(axios.post).toHaveBeenCalledWith('/api/auth/reset', { token: 'zzz', password: 'a brand new passphrase' });
    expect(field('login-identifier')).not.toBeNull();
    expect(q('[role="status"]').textContent).toMatch(/password was updated/i);
    expect(window.location.pathname).toBe('/');
  });

  test('mismatched or rejected passwords show why and keep the form', async () => {
    go('/reset-password?token=zzz');
    await render({ extra: { '/api/auth/reset': resetOk } });
    type(field('reset-password'), 'one passphrase here');
    type(field('reset-confirm'), 'another passphrase');
    submit(q('form'));
    await flush();
    expect(q('[role="alert"]').textContent).toBe("The two passwords don't match");

    axios.post.mockRejectedValue({ response: { status: 400, data: { error: 'Password must be at least 10 characters' } } });
    type(field('reset-password'), 'short');
    type(field('reset-confirm'), 'short');
    submit(q('form'));
    await flush();
    expect(q('[role="alert"]').textContent).toBe('Password must be at least 10 characters');
  });

  test('a dead link offers to request a new one', async () => {
    go('/reset-password?token=old');
    await render({ extra: { '/api/auth/reset': () => Promise.reject({ response: { status: 400, data: { error: 'This password reset link is invalid or has expired. Request a new one.' } } }) } });
    expect(q('[role="alert"]').textContent).toMatch(/invalid or has expired/);
    click(byText(view.container, 'button', 'Request a new link'));
    expect(field('forgot-email')).not.toBeNull();
  });
});
