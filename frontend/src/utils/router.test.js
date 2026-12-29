import { parseRoute, paths } from './router';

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
  const [pathname, search] = paths.search('mac & cheese').split('?');
  expect(parseRoute(pathname, `?${search}`)).toEqual({ name: 'search', q: 'mac & cheese' });
});

test('the home page, trailing slashes and unknown paths all show the home view', () => {
  expect(parseRoute('/')).toEqual({ name: 'home' });
  expect(parseRoute('/recipe/42/')).toEqual({ name: 'recipe', recipeId: 42 });
  expect(parseRoute('/nope')).toEqual({ name: 'home' });
  expect(parseRoute('/recipe/abc')).toEqual({ name: 'home' });
});
