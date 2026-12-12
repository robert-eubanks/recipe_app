import { COOKED_FILTERS, hasBeenCooked, readCookedFilter, saveCookedFilter, hiddenByFilterMessage } from './cookedFilter';

afterEach(() => localStorage.clear());

test('a dated cook or a "We\'ve made this" mark both count as cooked', () => {
  expect(hasBeenCooked({ cook_count: 1, made_before_count: 0 })).toBe(true);
  expect(hasBeenCooked({ cook_count: 0, made_before_count: 1 })).toBe(true);
  expect(hasBeenCooked({ cook_count: 0, made_before_count: 0 })).toBe(false);
  expect(hasBeenCooked({})).toBe(false);
  expect(COOKED_FILTERS.uncooked.matches({ made_before_count: 1 })).toBe(false);
});

test('defaults to Cooked, remembers a choice, and ignores junk', () => {
  expect(readCookedFilter()).toBe('cooked');
  saveCookedFilter('uncooked');
  expect(readCookedFilter()).toBe('uncooked');
  localStorage.setItem('recipe-cooked-filter', 'bogus');
  expect(readCookedFilter()).toBe('cooked');
});

test('says how to see recipes the filter hid', () => {
  expect(hiddenByFilterMessage('cooked', 1)).toBe('Nothing here has been cooked yet. Choose "All" or "Not cooked yet" to see it.');
  expect(hiddenByFilterMessage('uncooked', 3)).toBe('Everything here has been cooked. Choose "All" or "Cooked" to see all 3.');
});
