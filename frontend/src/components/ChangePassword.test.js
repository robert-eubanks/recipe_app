import React from 'react';
import axios from 'axios';
import ChangePassword from './ChangePassword';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { post: vi.fn() } }));

let view;
afterEach(() => { if (view) view.unmount(); vi.resetAllMocks(); });
const f = (id) => view.container.querySelector(`#${id}`);
const fill = (cur, next, confirm) => { type(f('current-password'), cur); type(f('new-password'), next); type(f('confirm-password'), confirm); };

test('submits the current and new password and confirms', async () => {
  const onDone = vi.fn();
  view = mount(<ChangePassword onDone={onDone} />);
  axios.post.mockResolvedValue({ data: {} });
  fill('old passphrase here', 'new passphrase here', 'new passphrase here');
  submit(view.container.querySelector('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/auth/change-password', { currentPassword: 'old passphrase here', newPassword: 'new passphrase here' });
  expect(view.container.querySelector('[role="status"]').textContent).toMatch(/Other devices have been signed out/);
  click(byText(view.container, 'button', 'Done'));
  expect(onDone).toHaveBeenCalled();
});

test('does not call the server when the new passwords differ', async () => {
  view = mount(<ChangePassword onDone={vi.fn()} />);
  fill('old passphrase here', 'new passphrase here', 'new passphrase hxre');
  submit(view.container.querySelector('form'));
  await flush();
  expect(axios.post).not.toHaveBeenCalled();
  expect(view.container.querySelector('[role="alert"]').textContent).toMatch(/don't match/);
});

test('shows the server reason, such as a wrong current password, and keeps the form', async () => {
  view = mount(<ChangePassword onDone={vi.fn()} />);
  axios.post.mockRejectedValue({ response: { status: 400, data: { error: 'Your current password is incorrect' } } });
  fill('wrong', 'new passphrase here', 'new passphrase here');
  submit(view.container.querySelector('form'));
  await flush();
  expect(view.container.querySelector('[role="alert"]').textContent).toBe('Your current password is incorrect');
  expect(f('new-password')).not.toBeNull();
});
