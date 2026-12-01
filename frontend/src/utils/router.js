import { useEffect, useMemo, useState } from 'react';

// A very small router built on the History API, so every screen has its own
// address: the browser's back button works, and a recipe can be bookmarked or
// sent to someone as a link. (The server answers any such path with the app.)

export const paths = {
  home: () => '/',
  newUncooked: () => '/new-uncooked',
  index: () => '/index',
  category: (id) => `/category/${id}`,
  recipe: (id) => `/recipe/${id}`,
  search: (q) => `/search?q=${encodeURIComponent(q)}`,
  add: () => '/add',
  import: () => '/import',
  password: () => '/account/password',
  people: () => '/people',
};

export function parseRoute(pathname, search = '') {
  const path = pathname.replace(/\/+$/, '') || '/';
  let m;
  if ((m = path.match(/^\/recipe\/(\d+)$/))) return { name: 'recipe', recipeId: Number(m[1]) };
  if ((m = path.match(/^\/category\/(\d+)$/))) return { name: 'category', categoryId: Number(m[1]) };
  if (path === '/new-uncooked') return { name: 'new-uncooked' };
  if (path === '/index') return { name: 'index' };
  if (path === '/search') return { name: 'search', q: new URLSearchParams(search).get('q') || '' };
  if (path === '/add') return { name: 'add' };
  if (path === '/import') return { name: 'import' };
  if (path === '/account/password') return { name: 'password' };
  if (path === '/people') return { name: 'people' };
  return { name: 'home' };
}

// Routes that show a list of recipes. "Back" and "Cancel" return to the last one.
export const isBrowseRoute = (route) => ['home', 'category', 'new-uncooked', 'index', 'search'].includes(route.name);

const listeners = new Set();

export function navigate(path, { replace = false } = {}) {
  if (path === window.location.pathname + window.location.search) return;
  if (replace) window.history.replaceState(window.history.state, '', path);
  else window.history.pushState(null, '', path);
  listeners.forEach((notify) => notify());
}

const read = () => window.location.pathname + window.location.search;

// Returns the current route, and re-renders when it changes (links or back/forward).
export function useRoute() {
  const [location, setLocation] = useState(read);
  useEffect(() => {
    const update = () => setLocation(read());
    window.addEventListener('popstate', update);
    listeners.add(update);
    update(); // the address may have changed between the first render and now
    return () => {
      window.removeEventListener('popstate', update);
      listeners.delete(update);
    };
  }, []);
  return useMemo(() => {
    const [pathname, search = ''] = location.split('?');
    return { ...parseRoute(pathname, search ? `?${search}` : ''), url: location };
  }, [location]);
}
