import React from 'react';
import SearchBar from './SearchBar';
import { mount, click, type, submit, byText } from '../testUtils';

let view;
afterEach(() => view && view.unmount());

test('submitting searches for the typed text', () => {
  const onSearch = jest.fn();
  view = mount(<SearchBar onSearch={onSearch} onClear={() => {}} hasActiveSearch={false} />);
  type(view.container.querySelector('input'), 'pasta');
  submit(view.container.querySelector('form'));
  expect(onSearch).toHaveBeenCalledWith('pasta');
});

test('Clear only appears for an active search, and resets the text', () => {
  const onClear = jest.fn();
  view = mount(<SearchBar onSearch={() => {}} onClear={() => {}} hasActiveSearch={false} />);
  expect(byText(view.container, 'button', 'Clear')).toBeUndefined();
  view.unmount();

  view = mount(<SearchBar onSearch={() => {}} onClear={onClear} hasActiveSearch />);
  const input = view.container.querySelector('input');
  type(input, 'pasta');
  click(byText(view.container, 'button', 'Clear'));
  expect(onClear).toHaveBeenCalled();
  expect(input.value).toBe('');
});
