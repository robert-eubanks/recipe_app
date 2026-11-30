import React from 'react';
import axios from 'axios';
import Comments from './Comments';
import { mount, click, type, submit, flush, byText } from '../testUtils';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() }));

const comment = (id, over = {}) => ({
  id, recipe_id: 5, user_id: 1, username: 'alice', body: `comment ${id}`,
  created_at: '2026-11-01 12:00:00', updated_at: '2026-11-01 12:00:00',
  edited: false, can_edit: false, can_delete: false, ...over,
});

let view;
const q = (sel) => view.container.querySelector(sel);
const items = () => [...view.container.querySelectorAll('.comment')];
const itemWith = (text) => items().find((li) => li.textContent.includes(text));

async function render(list) {
  axios.get.mockResolvedValue({ data: list });
  view = mount(<Comments recipeId={5} />);
  await flush();
}

beforeEach(() => { window.confirm = jest.fn(() => true); });
afterEach(() => { if (view) view.unmount(); jest.resetAllMocks(); });

test('loads this recipe\'s comments and shows who wrote each, in order', async () => {
  await render([comment(1, { username: 'alice' }), comment(2, { username: 'bob' })]);
  expect(axios.get).toHaveBeenCalledWith('/api/recipes/5/comments');
  expect(items().map((li) => li.querySelector('.comment-author').textContent)).toEqual(['alice', 'bob']);
  expect(view.container.textContent).toContain('Notes & Comments (2)');
});

test('invites the first comment when there are none', async () => {
  await render([]);
  expect(view.container.textContent).toMatch(/No notes yet/);
  expect(items()).toHaveLength(0);
});

test('someone else\'s comment has no Edit or Delete; yours has both; an admin gets Delete only', async () => {
  await render([
    comment(1, { username: 'bob', can_edit: false, can_delete: false }),
    comment(2, { username: 'alice', can_edit: true, can_delete: true }),
    comment(3, { username: 'carol', can_edit: false, can_delete: true }),
  ]);
  const labels = (li) => [...li.querySelectorAll('.comment-actions button')].map((b) => b.textContent);
  expect(labels(itemWith('comment 1'))).toEqual([]);
  expect(labels(itemWith('comment 2'))).toEqual(['Edit', 'Delete']);
  expect(labels(itemWith('comment 3'))).toEqual(['Delete']);
});

test('marks edited comments', async () => {
  await render([comment(1, { edited: true })]);
  expect(q('.comment-date').textContent).toContain('(edited)');
});

test('adding a comment posts it, appends it, and clears the box', async () => {
  await render([comment(1)]);
  axios.post.mockResolvedValue({ data: comment(2, { username: 'me', body: 'Add lemon zest', can_edit: true, can_delete: true }) });
  type(q('textarea[aria-label="Add a note or comment"]'), 'Add lemon zest');
  submit(q('form.comment-new'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/recipes/5/comments', { body: 'Add lemon zest' });
  expect(items()).toHaveLength(2);
  expect(items()[1].textContent).toContain('Add lemon zest');
  expect(q('textarea[aria-label="Add a note or comment"]').value).toBe('');
});

test('does not post an empty comment', async () => {
  await render([]);
  const add = byText(view.container, 'button', 'Add comment');
  expect(add.disabled).toBe(true);
  type(q('textarea[aria-label="Add a note or comment"]'), '   ');
  expect(add.disabled).toBe(true);
});

test('a failed post says why and keeps what you typed', async () => {
  await render([]);
  axios.post.mockRejectedValue({ response: { status: 400, data: { error: 'Comments must be 5,000 characters or fewer' } } });
  type(q('textarea[aria-label="Add a note or comment"]'), 'a long one');
  submit(q('form.comment-new'));
  await flush();
  expect(q('.comment-new [role="alert"]').textContent).toBe("Couldn't add comment: Comments must be 5,000 characters or fewer");
  expect(q('textarea[aria-label="Add a note or comment"]').value).toBe('a long one');
});

test('editing your comment replaces its text and marks it edited', async () => {
  await render([comment(1, { can_edit: true, can_delete: true, body: 'Original' })]);
  click(byText(items()[0], 'button', 'Edit'));
  expect(q('textarea[aria-label="Edit comment"]').value).toBe('Original');
  axios.put.mockResolvedValue({ data: comment(1, { can_edit: true, can_delete: true, body: 'Reworded', edited: true }) });
  type(q('textarea[aria-label="Edit comment"]'), 'Reworded');
  submit(items()[0].querySelector('form'));
  await flush();
  expect(axios.put).toHaveBeenCalledWith('/api/comments/1', { body: 'Reworded' });
  expect(items()[0].querySelector('.comment-body').textContent).toBe('Reworded');
  expect(q('.comment-date').textContent).toContain('(edited)');
  expect(q('textarea[aria-label="Edit comment"]')).toBeNull();
});

test('cancelling an edit keeps the original', async () => {
  await render([comment(1, { can_edit: true, can_delete: true, body: 'Original' })]);
  click(byText(items()[0], 'button', 'Edit'));
  type(q('textarea[aria-label="Edit comment"]'), 'Changed my mind');
  click(byText(items()[0], 'button', 'Cancel'));
  expect(axios.put).not.toHaveBeenCalled();
  expect(items()[0].querySelector('.comment-body').textContent).toBe('Original');
});

test('a failed edit shows why and keeps the editor open with your text', async () => {
  await render([comment(1, { can_edit: true, can_delete: true })]);
  click(byText(items()[0], 'button', 'Edit'));
  axios.put.mockRejectedValue({ response: { status: 403, data: { error: 'You can only edit your own comments' } } });
  type(q('textarea[aria-label="Edit comment"]'), 'my new text');
  submit(items()[0].querySelector('form'));
  await flush();
  expect(items()[0].querySelector('[role="alert"]').textContent).toBe("Couldn't save your changes: You can only edit your own comments");
  expect(q('textarea[aria-label="Edit comment"]').value).toBe('my new text');
});

test('deleting asks first, then removes just that comment', async () => {
  await render([comment(1, { can_delete: true }), comment(2)]);
  axios.delete.mockResolvedValue({ data: {} });
  click(byText(items()[0], 'button', 'Delete'));
  await flush();
  expect(window.confirm).toHaveBeenCalled();
  expect(axios.delete).toHaveBeenCalledWith('/api/comments/1');
  expect(items()).toHaveLength(1);
  expect(items()[0].textContent).toContain('comment 2');
});

test('declining the delete confirmation does nothing', async () => {
  await render([comment(1, { can_delete: true })]);
  window.confirm = jest.fn(() => false);
  click(byText(items()[0], 'button', 'Delete'));
  await flush();
  expect(axios.delete).not.toHaveBeenCalled();
  expect(items()).toHaveLength(1);
});

test('a failed delete shows why and keeps the comment', async () => {
  await render([comment(1, { can_delete: true })]);
  axios.delete.mockRejectedValue({ response: { status: 403, data: { error: 'You can only delete your own comments' } } });
  click(byText(items()[0], 'button', 'Delete'));
  await flush();
  expect(items()[0].querySelector('[role="alert"]').textContent).toBe("Couldn't delete comment: You can only delete your own comments");
  expect(items()).toHaveLength(1);
});

test('says so if the comments cannot be loaded', async () => {
  axios.get.mockRejectedValue({ response: { status: 500, data: '<html>' } });
  view = mount(<Comments recipeId={5} />);
  await flush();
  expect(q('[role="alert"]').textContent).toBe("Couldn't load comments: the server hit a problem (HTTP 500)");
});
