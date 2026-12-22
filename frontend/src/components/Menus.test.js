import React from 'react';
import axios from 'axios';
import Menus from './Menus';
import { mount, click, type, submit, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

let view;
afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const menu = (id, name, extra = {}) => ({ id, name, shared: false, is_mine: true, owner: 'me', recipe_count: 0, ...extra });

test('lists the running menu, your menus, and menus shared by family', async () => {
  axios.get.mockResolvedValue({ data: {
    mine: [menu(1, 'Thanksgiving', { recipe_count: 3, shared: true }), menu(2, 'Weeknights', { recipe_count: 1 })],
    shared: [menu(9, 'Picnic', { is_mine: false, owner: 'alice', recipe_count: 2, shared: true })],
  } });
  const onOpenMenu = vi.fn();
  const onOpenRunningMenu = vi.fn();
  view = mount(<Menus onOpenMenu={onOpenMenu} onOpenRunningMenu={onOpenRunningMenu} runningCount={4} />);
  await flush();
  const entries = [...view.container.querySelectorAll('.menus-entry')].map((e) => e.textContent);
  expect(entries).toEqual([
    'This weekwhat you plan to cook · 4 recipes · private',
    'Thanksgiving3 recipes · shared with family',
    'Weeknights1 recipe · private',
    'Picnicby alice · 2 recipes',
  ]);
  click(view.container.querySelectorAll('.menus-entry')[3]);
  expect(onOpenMenu).toHaveBeenCalledWith(9);
  click(view.container.querySelectorAll('.menus-entry')[0]);
  expect(onOpenRunningMenu).toHaveBeenCalled();
});

test('makes a new menu, private unless ticked, and opens it', async () => {
  axios.get.mockResolvedValue({ data: { mine: [], shared: [] } });
  axios.post.mockResolvedValue({ data: { menu: menu(5, 'Party') } });
  const onOpenMenu = vi.fn();
  view = mount(<Menus onOpenMenu={onOpenMenu} onOpenRunningMenu={() => {}} runningCount={0} />);
  await flush();
  expect(view.container.querySelector('h3')).toBeNull(); // nothing shared, no heading
  type(view.container.querySelector('#new-menu-name'), 'Party');
  click(view.container.querySelector('.menus-share input'));
  submit(view.container.querySelector('form'));
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/menus', { name: 'Party', shared: true });
  expect(onOpenMenu).toHaveBeenCalledWith(5);
});

test('shows why a new menu was refused', async () => {
  axios.get.mockResolvedValue({ data: { mine: [], shared: [] } });
  axios.post.mockRejectedValue({ response: { status: 409, data: { error: 'You already have a menu called "Party"' } } });
  view = mount(<Menus onOpenMenu={() => {}} onOpenRunningMenu={() => {}} runningCount={0} />);
  await flush();
  type(view.container.querySelector('#new-menu-name'), 'Party');
  submit(view.container.querySelector('form'));
  await flush();
  expect(view.container.querySelector('[role="alert"]').textContent).toContain('already have a menu called "Party"');
  expect(byText(view.container, 'button', 'Make menu').disabled).toBe(false);
});
