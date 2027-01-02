import { parseRoute, paths, isBrowseRoute } from './router';

test('every path we build is understood when it comes back in', () => {
  expect(parseRoute('/recipe/42')).toEqual({ name: 'recipe', recipeId: 42 });
  expect(parseRoute('/category/3')).toEqual({ name: 'category', categoryId: 3 });
  expect(parseRoute('/new-uncooked')).toEqual({ name: 'new-uncooked' });
  expect(parseRoute('/add')).toEqual({ name: 'add' });
  expect(parseRoute('/box')).toEqual({ name: 'box' });
  expect(parseRoute('/favorites')).toEqual({ name: 'favorites' });
  expect(parseRoute('/cooking')).toEqual({ name: 'cooking' });
  expect(parseRoute(paths.menu())).toEqual({ name: 'menu' });
  expect(parseRoute(paths.menus())).toEqual({ name: 'menus' });
  expect(parseRoute(paths.namedMenu(7))).toEqual({ name: 'named-menu', menuId: 7 });
  expect(parseRoute(paths.shopping())).toEqual({ name: 'shopping' });
  expect(parseRoute('/import')).toEqual({ name: 'import' });
  expect(parseRoute('/account/profile')).toEqual({ name: 'profile' });
  expect(parseRoute('/account/password')).toEqual({ name: 'profile' });
  expect(parseRoute('/people')).toEqual({ name: 'people' });
  expect(parseRoute('/help')).toEqual({ name: 'help' });
  const [pathname, search] = paths.search('mac & cheese').split('?');
  expect(parseRoute(pathname, `?${search}`)).toEqual({ name: 'search', q: 'mac & cheese' });
});

test('the home page, trailing slashes and unknown paths all show the home view', () => {
  expect(parseRoute('/')).toEqual({ name: 'home' });
  expect(parseRoute('/recipe/42/')).toEqual({ name: 'recipe', recipeId: 42 });
  expect(parseRoute('/nope')).toEqual({ name: 'home' });
  expect(parseRoute('/recipe/abc')).toEqual({ name: 'home' });
});

test('Family Style addresses', () => {
  expect(parseRoute('/family')).toEqual({ name: 'family-shelf' });
  expect(parseRoute('/family/ann')).toEqual({ name: 'family-box', username: 'ann' });
  expect(parseRoute('/family/ann.b/c/3')).toEqual({ name: 'family-category', username: 'ann.b', categoryId: 3 });
  expect(parseRoute('/family/ann/c/0')).toEqual({ name: 'family-category', username: 'ann', categoryId: 0 });
  expect(parseRoute('/family/ann/r/42')).toEqual({ name: 'family-card', username: 'ann', recipeId: 42 });
  expect(parseRoute('/family/ann/x/42')).toEqual({ name: 'home' });
  expect(parseRoute('/family/%E0%A4%A')).toEqual({ name: 'family-shelf' }); // a broken address
  expect(paths.familyCard('ann b', 5)).toBe('/family/ann%20b/r/5');
  expect(isBrowseRoute(parseRoute('/family/ann/r/1'))).toBe(true);
});
