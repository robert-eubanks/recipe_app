import React from 'react';
import AddCategory from './AddCategory';
import { mount, click, type, submit, flush, byText } from '../testUtils';

let view;
afterEach(() => view && view.unmount());

const open = () => click(byText(view.container, 'button', '+ Add category'));
const input = () => view.container.querySelector('input');

test('starts collapsed and opens an input when clicked', () => {
  view = mount(<AddCategory onAdd={jest.fn()} />);
  expect(input()).toBeNull();
  open();
  expect(input()).not.toBeNull();
});

test('submits the trimmed name and collapses on success', async () => {
  const onAdd = jest.fn().mockResolvedValue();
  view = mount(<AddCategory onAdd={onAdd} />);
  open();
  type(input(), '  Salads  ');
  submit(view.container.querySelector('form'));
  await flush();
  expect(onAdd).toHaveBeenCalledWith('Salads');
  expect(input()).toBeNull();
});

test('shows the server reason next to the input and keeps the text on failure', async () => {
  const onAdd = jest.fn().mockRejectedValue({ response: { status: 409, data: { error: 'A category named "Soup" already exists' } } });
  view = mount(<AddCategory onAdd={onAdd} />);
  open();
  type(input(), 'soup');
  submit(view.container.querySelector('form'));
  await flush();
  expect(view.container.querySelector('[role="alert"]').textContent)
    .toBe('Couldn\'t add category: A category named "Soup" already exists');
  expect(input().value).toBe('soup');
});

test('does not submit an empty name', async () => {
  const onAdd = jest.fn();
  view = mount(<AddCategory onAdd={onAdd} />);
  open();
  submit(view.container.querySelector('form'));
  await flush();
  expect(onAdd).not.toHaveBeenCalled();
});

test('cancel collapses and clears', () => {
  view = mount(<AddCategory onAdd={jest.fn()} />);
  open();
  type(input(), 'x');
  click(byText(view.container, 'button', 'Cancel'));
  expect(input()).toBeNull();
});
