import React from 'react';
import axios from 'axios';
import ImportRecipe from './ImportRecipe';
import { mount, flush } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

let view;
afterEach(() => { if (view) view.unmount(); vi.resetAllMocks(); window.history.replaceState(null, '', '/'); });

const RECIPE = { '@type': 'Recipe', name: 'Short Ribs' };

test('opened by the bookmarklet, it imports the recipe sent and clears it from the address', async () => {
  const sent = { url: 'https://cooking.example.com/recipes/1', recipe: RECIPE };
  window.history.replaceState(null, '', `/import#ld=${encodeURIComponent(JSON.stringify(sent))}`);
  axios.post.mockResolvedValue({ data: { ok: true, recipe: { title: 'Short Ribs', ingredients: ['ribs'], instructions: ['braise'] }, image: null, warnings: [], errors: [] } });
  view = mount(<ImportRecipe categories={[]} onSubmit={vi.fn()} onCancel={vi.fn()} onStartManualEntry={vi.fn()} />);
  await flush();
  expect(axios.post).toHaveBeenCalledWith('/api/import/browser', sent);
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toBe('/import');
  expect(view.container.querySelector('h2').textContent).toBe('Review Imported Recipe');
});

test('the Import screen offers the bookmark, pointing at this site', async () => {
  window.history.replaceState(null, '', '/import');
  view = mount(<ImportRecipe categories={[]} onSubmit={vi.fn()} onCancel={vi.fn()} onStartManualEntry={vi.fn()} />);
  await flush();
  const link = view.container.querySelector('.bookmarklet-link');
  expect(link.getAttribute('href')).toMatch(/^javascript:/);
  expect(decodeURIComponent(link.getAttribute('href'))).toContain(`${window.location.origin}/import`);
  expect(axios.post).not.toHaveBeenCalled();
});
