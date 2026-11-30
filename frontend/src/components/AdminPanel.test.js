import React, { act } from 'react';
import axios from 'axios';
import AdminPanel from './AdminPanel';
import { mount, click, type, submit, flush, byText } from '../testUtils';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() }));

const users = [
  { id: 1, email: 'boss@example.com', username: 'boss', role: 'admin', status: 'active', recipe_count: 252, last_login_at: '2026-11-20 10:00:00' },
  { id: 2, email: 'alice@example.com', username: 'alice', role: 'user', status: 'active', recipe_count: 3, last_login_at: null },
  { id: 3, email: 'new@example.com', username: null, role: 'user', status: 'invited', recipe_count: 0, last_login_at: null },
  { id: 4, email: 'gone@example.com', username: 'gone', role: 'user', status: 'disabled', recipe_count: 1, last_login_at: '2026-10-01 08:00:00' },
];

let view;
const q = (sel) => view.container.querySelector(sel);
const rowFor = (email) => [...view.container.querySelectorAll('tbody tr')].find((tr) => tr.textContent.includes(email));
const btn = (row, label) => byText(row, 'button', label);

async function render(list = users) {
  axios.get.mockResolvedValue({ data: list });
  view = mount(<AdminPanel currentUserId={1} onDone={jest.fn()} />);
  await flush();
}

beforeEach(() => { window.confirm = jest.fn(() => true); });
afterEach(() => { if (view) view.unmount(); jest.resetAllMocks(); });

test('lists everyone with their type, status and recipe count', async () => {
  await render();
  expect(view.container.querySelectorAll('tbody tr')).toHaveLength(4);
  const alice = rowFor('alice@example.com').textContent;
  expect(alice).toMatch(/alice/);
  expect(alice).toMatch(/User/);
  expect(alice).toMatch(/Active/);
  expect(alice).toMatch(/Never/);
  expect(rowFor('boss@example.com').textContent).toMatch(/\(you\)/);
  expect(rowFor('new@example.com').textContent).toMatch(/Invited/);
  expect(rowFor('gone@example.com').textContent).toMatch(/Disabled/);
});

test('your own row has no actions, so you cannot lock yourself out', async () => {
  await render();
  expect(rowFor('boss@example.com').querySelectorAll('button')).toHaveLength(0);
});

test('each status offers the right actions', async () => {
  await render();
  const labels = (email) => [...rowFor(email).querySelectorAll('button')].map((b) => b.textContent);
  expect(labels('alice@example.com')).toEqual(['Make admin', 'Send reset link', 'Disable']);
  expect(labels('new@example.com')).toEqual(['Resend invite', 'Remove']);
  expect(labels('gone@example.com')).toEqual(['Enable']);
});

test('inviting posts the email and role, adds the row, and says it was emailed', async () => {
  await render();
  const invited = { id: 9, email: 'fresh@example.com', username: null, role: 'admin', status: 'invited', recipe_count: 0, last_login_at: null };
  axios.post.mockResolvedValue({ data: { user: invited, emailSent: true } });
  type(q('input[type="email"]'), '  fresh@example.com ');
  const select = q('select');
  act(() => {
    select.value = 'admin';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  submit(q('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/admin/users', { email: 'fresh@example.com', role: 'admin' });
  expect(rowFor('fresh@example.com')).toBeDefined();
  expect(q('[role="status"]').textContent).toMatch(/Invitation emailed to fresh@example.com/);
  expect(q('input[type="email"]').value).toBe('');
});

test('when email is not set up, the admin is shown the link to pass along', async () => {
  await render();
  const link = 'http://localhost:3000/accept-invite?token=abc';
  axios.post.mockResolvedValue({ data: { user: { ...users[2], id: 10, email: 'x@example.com' }, emailSent: false, link } });
  type(q('input[type="email"]'), 'x@example.com');
  submit(q('form'));
  await flush();
  const notice = q('[role="status"]');
  expect(notice.textContent).toMatch(/Email isn't set up/);
  expect(notice.querySelector('input[aria-label="Link to send"]').value).toBe(link);
});

test('an invite that fails shows why, such as a duplicate email', async () => {
  await render();
  axios.post.mockRejectedValue({ response: { status: 409, data: { error: 'An account for that email already exists' } } });
  type(q('input[type="email"]'), 'alice@example.com');
  submit(q('form'));
  await flush();
  expect(q('[role="alert"]').textContent).toBe("Couldn't send invitation: An account for that email already exists");
});

test('promoting asks first, then updates the row', async () => {
  await render();
  axios.patch.mockResolvedValue({ data: { user: { ...users[1], role: 'admin' } } });
  click(btn(rowFor('alice@example.com'), 'Make admin'));
  await flush();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/alice an administrator/));
  expect(axios.patch).toHaveBeenCalledWith('/api/admin/users/2', { role: 'admin' });
  expect(rowFor('alice@example.com').textContent).toMatch(/Admin/);
  expect(btn(rowFor('alice@example.com'), 'Make regular user')).toBeDefined();
});

test('declining the confirmation changes nothing', async () => {
  await render();
  window.confirm = jest.fn(() => false);
  click(btn(rowFor('alice@example.com'), 'Disable'));
  await flush();
  expect(axios.patch).not.toHaveBeenCalled();
});

test('disabling and re-enabling an account', async () => {
  await render();
  axios.patch.mockResolvedValueOnce({ data: { user: { ...users[1], status: 'disabled' } } });
  click(btn(rowFor('alice@example.com'), 'Disable'));
  await flush();
  expect(axios.patch).toHaveBeenCalledWith('/api/admin/users/2', { status: 'disabled' });
  expect(rowFor('alice@example.com').textContent).toMatch(/Disabled/);

  axios.patch.mockResolvedValueOnce({ data: { user: { ...users[1], status: 'active' } } });
  click(btn(rowFor('alice@example.com'), 'Enable'));
  await flush();
  expect(rowFor('alice@example.com').textContent).toMatch(/Active/);
});

test('resending an invitation and sending a reset link report how they were delivered', async () => {
  await render();
  axios.post.mockResolvedValueOnce({ data: { emailSent: true } });
  click(btn(rowFor('new@example.com'), 'Resend invite'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/admin/users/3/resend-invite');
  expect(q('[role="status"]').textContent).toMatch(/Invitation emailed to new@example.com/);

  axios.post.mockResolvedValueOnce({ data: { emailSent: false, link: 'http://x/reset-password?token=t' } });
  click(btn(rowFor('alice@example.com'), 'Send reset link'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/admin/users/2/reset-link');
  expect(q('[role="status"]').textContent).toMatch(/password reset link for alice@example.com was not sent/);
  expect(q('input[aria-label="Link to send"]').value).toBe('http://x/reset-password?token=t');
});

test('removing a pending invitation drops the row', async () => {
  await render();
  axios.delete.mockResolvedValue({ data: {} });
  click(btn(rowFor('new@example.com'), 'Remove'));
  await flush();
  expect(axios.delete).toHaveBeenCalledWith('/api/admin/users/3');
  expect(rowFor('new@example.com')).toBeUndefined();
});

test('a failed action shows why and leaves the row alone', async () => {
  await render();
  axios.patch.mockRejectedValue({ response: { status: 400, data: { error: "You can't change your own role or status" } } });
  click(btn(rowFor('alice@example.com'), 'Make admin'));
  await flush();
  expect(q('[role="alert"]').textContent).toBe("Couldn't change role: You can't change your own role or status");
  expect(rowFor('alice@example.com').textContent).toMatch(/User/);
});

test('says so if the list cannot be loaded', async () => {
  axios.get.mockRejectedValue({ response: { status: 403, data: { error: 'Administrators only' } } });
  view = mount(<AdminPanel currentUserId={1} onDone={jest.fn()} />);
  await flush();
  expect(q('[role="alert"]').textContent).toBe("Couldn't load people: Administrators only");
});
