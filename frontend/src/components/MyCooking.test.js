import React from 'react';
import axios from 'axios';
import MyCooking from './MyCooking';
import { mount, click, flush, byText } from '../testUtils';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));

let view;
afterEach(() => {
  if (view) view.unmount();
  vi.resetAllMocks();
});

const stats = {
  total_cooks: 5,
  recipes_cooked: 3,
  last_30_days: 2,
  not_lately_days: 90,
  most_cooked: [
    { id: 10, title: 'Chili', count: 3, last_cooked_on: '2026-11-02' },
    { id: 11, title: 'Pie', count: 1, last_cooked_on: '2026-10-05' },
  ],
  favorites_not_lately: [
    { id: 12, title: 'Gumbo', last_cooked_on: null },
    { id: 13, title: 'Paella', last_cooked_on: '2026-03-01' },
  ],
};

const journal = (entries, extra = {}) => ({ entries, total: entries.length, page: 1, limit: 20, pages: 1, ...extra });
const entry = (id, recipeId, title, day, review = null) => ({ id, recipe_id: recipeId, title, cooked_on: day, review });

function serve(statsData, journalFor) {
  axios.get.mockImplementation((url, opts) => {
    if (url === '/api/me/cooking') return Promise.resolve({ data: statsData });
    if (url === '/api/me/cooks') return Promise.resolve({ data: journalFor(opts.params.page) });
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

test('shows totals, most cooked, favorites not made lately, and the journal by month', async () => {
  serve(stats, () => journal([
    entry(101, 10, 'Chili', '2026-11-02', 'Extra beans'),
    entry(100, 11, 'Pie', '2026-10-05'),
  ]));
  view = mount(<MyCooking onSelectRecipe={vi.fn()} />);
  await flush();
  const text = view.container.textContent;
  expect(text).toContain('5 cooks of 3 recipes · 2 in the last 30 days');
  expect(text).toContain('3 times · last');
  expect(text).toContain('never cooked');
  expect(text).toContain('Extra beans');
  const months = [...view.container.querySelectorAll('.my-cooking-month h4')].map((h) => h.textContent);
  expect(months).toHaveLength(2);
  expect(months[0]).toContain('2026');
});

test('clicking a journal entry opens its recipe, not the cook entry id', async () => {
  serve(stats, () => journal([entry(555, 10, 'Chili', '2026-11-02')]));
  const onSelectRecipe = vi.fn();
  view = mount(<MyCooking onSelectRecipe={onSelectRecipe} />);
  await flush();
  const links = [...view.container.querySelectorAll('.my-cooking-journal .my-cooking-recipe')];
  click(links[0]);
  expect(onSelectRecipe).toHaveBeenCalledWith({ id: 10 });
  click(byText(view.container.querySelector('.my-cooking-panels'), 'button', 'Gumbo'));
  expect(onSelectRecipe).toHaveBeenLastCalledWith({ id: 12 });
});

test('pages through a long journal', async () => {
  serve(stats, (page) => (page === 1
    ? journal([entry(2, 10, 'Chili', '2026-11-02')], { total: 21, pages: 2 })
    : journal([entry(1, 11, 'Pie', '2026-01-01')], { total: 21, page: 2, pages: 2 })));
  view = mount(<MyCooking onSelectRecipe={vi.fn()} />);
  await flush();
  click(byText(view.container, 'button', 'Older ›'));
  await flush();
  expect(axios.get).toHaveBeenLastCalledWith('/api/me/cooks', { params: { page: 2, limit: 20 } });
  expect(view.container.textContent).toContain('Page 2 of 2');
});

test('someone who has never logged a cook gets a pointer to Cooked today', async () => {
  serve({ ...stats, total_cooks: 0, recipes_cooked: 0, last_30_days: 0, most_cooked: [], favorites_not_lately: [] }, () => journal([]));
  view = mount(<MyCooking onSelectRecipe={vi.fn()} />);
  await flush();
  expect(view.container.textContent).toContain('Nothing logged yet');
});

test('a failed load says so', async () => {
  axios.get.mockRejectedValue({ response: { status: 500, data: { error: 'Database is busy' } } });
  view = mount(<MyCooking onSelectRecipe={vi.fn()} />);
  await flush();
  expect(view.container.querySelector('.error-message').textContent).toContain('Database is busy');
});
