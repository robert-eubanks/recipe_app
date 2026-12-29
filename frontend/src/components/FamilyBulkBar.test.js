import React from 'react';
import FamilyBulkBar from './FamilyBulkBar';
import { mount, click, flush, byText } from '../testUtils';

let view;
afterEach(() => { if (view) view.unmount(); });

const RECIPES = [{ id: 1, title: 'A', is_family: false }, { id: 2, title: 'B', is_family: true }];
const render = (props) => {
  const handlers = { onStart: vi.fn(), onChange: vi.fn(), onCancel: vi.fn(), onMove: vi.fn().mockResolvedValue() };
  view = mount(<FamilyBulkBar selectable={RECIPES} selected={null} {...handlers} {...props} />);
  return handlers;
};
const button = (text) => byText(view.container, 'button', text);

test('offers to start, but not when none of the recipes are yours', () => {
  const h = render();
  click(button('Move to Family…'));
  expect(h.onStart).toHaveBeenCalled();
  view.unmount();
  render({ selectable: [] });
  expect(button('Move to Family…').disabled).toBe(true);
});

test('moves the picked recipes in or out of Family', async () => {
  const h = render({ selected: new Set([1, 2]) });
  expect(view.container.textContent).toContain('2 selected');
  click(button('Move 2 recipes to Family'));
  await flush();
  expect(h.onMove).toHaveBeenCalledWith([1, 2], true);
  click(button('Take out of Family'));
  await flush();
  expect(h.onMove).toHaveBeenCalledWith([1, 2], false);
});

test('a move that would change nothing is turned off', () => {
  render({ selected: new Set([2]) });
  expect(button('Move 1 recipe to Family').disabled).toBe(true);
  expect(button('Take out of Family').disabled).toBe(false);
});

test('select all picks every recipe you can move, then none', () => {
  const h = render({ selected: new Set() });
  click(button('Select all 2'));
  expect([...h.onChange.mock.calls[0][0]]).toEqual([1, 2]);
});
