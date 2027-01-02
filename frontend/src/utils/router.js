import { useEffect, useMemo, useState } from 'react';

// A very small router built on the History API, so every screen has its own
// address: the browser's back button works, and a recipe can be bookmarked or
// sent to someone as a link. (The server answers any such path with the app.)

export const paths = {
  home: () => '/',
  all: () => '/all',
  uncategorized: () => '/uncategorized',
  newUncooked: () => '/new-uncooked',
  box: () => '/box',
  favorites: () => '/favorites',
  cooking: () => '/cooking',
  menu: () => '/menu',
  menus: () => '/menus',
  namedMenu: (id) => `/menus/${id}`,
  shopping: () => '/shopping',
  index: () => '/index',
  category: (id) => `/category/${id}`,
  recipe: (id) => `/recipe/${id}`,
  search: (q) => `/search?q=${encodeURIComponent(q)}`,
  add: () => '/add',
  import: () => '/import',
  profile: () => '/account/profile',
  help: () => '/help',
  people: () => '/people',
  // Family Style: the shelf of boxes, one person's open box, a divider pulled
  // out, and a card. Category 0 is "Miscellaneous" (recipes without one).
  familyShelf: () => '/family',
  familyBox: (username) => `/family/${encodeURIComponent(username)}`,
  familyCategory: (username, categoryId) => `/family/${encodeURIComponent(username)}/c/${categoryId}`,
  familyCard: (username, recipeId) => `/family/${encodeURIComponent(username)}/r/${recipeId}`,
};

export function parseRoute(pathname, search = '') {
  const path = pathname.replace(/\/+$/, '') || '/';
  let m;
  if ((m = path.match(/^\/recipe\/(\d+)$/))) return { name: 'recipe', recipeId: Number(m[1]) };
  if ((m = path.match(/^\/category\/(\d+)$/))) return { name: 'category', categoryId: Number(m[1]) };
  if ((m = path.match(/^\/menus\/(\d+)$/))) return { name: 'named-menu', menuId: Number(m[1]) };
  if (path === '/family') return { name: 'family-shelf' };
  if ((m = path.match(/^\/family\/([^/]+)(?:\/(c|r)\/(\d+))?$/))) {
    let username;
    try { username = decodeURIComponent(m[1]); } catch { return { name: 'family-shelf' }; }
    if (!m[2]) return { name: 'family-box', username };
    if (m[2] === 'c') return { name: 'family-category', username, categoryId: Number(m[3]) };
    return { name: 'family-card', username, recipeId: Number(m[3]) };
  }
  if (path === '/all') return { name: 'all' };
  if (path === '/uncategorized') return { name: 'uncategorized' };
  if (path === '/new-uncooked') return { name: 'new-uncooked' };
  if (path === '/box') return { name: 'box' };
  if (path === '/favorites') return { name: 'favorites' };
  if (path === '/cooking') return { name: 'cooking' };
  if (path === '/menu') return { name: 'menu' };
  if (path === '/menus') return { name: 'menus' };
  if (path === '/shopping') return { name: 'shopping' };
  if (path === '/index') return { name: 'index' };
  if (path === '/search') return { name: 'search', q: new URLSearchParams(search).get('q') || '' };
  if (path === '/add') return { name: 'add' };
  if (path === '/import') return { name: 'import' };
  // The old Change password address still works; it is part of Profile now.
  if (path === '/account/profile' || path === '/account/password') return { name: 'profile' };
  if (path === '/people') return { name: 'people' };
  if (path === '/help') return { name: 'help' };
  return { name: 'home' };
}

// Routes that show a list of recipes. "Back" and "Cancel" return to the last one.
export const isFamilyRoute = (route) => route.name.startsWith('family-');
export const isBrowseRoute = (route) => isFamilyRoute(route) || ['home', 'all', 'category', 'uncategorized', 'new-uncooked', 'box', 'favorites', 'cooking', 'menu', 'menus', 'named-menu', 'shopping', 'index', 'search'].includes(route.name);

const listeners = new Set();
const read = () => window.location.pathname + window.location.search;

// ---- Unsaved changes ----
// A form with unsaved changes registers itself (see useLeaveGuard). Leaving the
// screen, whether by a link, the back button, or closing or reloading the tab,
// then asks first.
export const LEAVE_MESSAGE = 'You have unsaved changes. Leave without saving?';
const guards = new Set();
const hasUnsavedChanges = () => guards.size > 0;
export const confirmLeave = () => !hasUnsavedChanges() || window.confirm(LEAVE_MESSAGE);

export function useLeaveGuard(active) {
  useEffect(() => {
    if (!active) return undefined;
    const token = {};
    guards.add(token);
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = ''; // older browsers need this to show their prompt
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      guards.delete(token);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [active]);
}

let current = null; // the address on screen, to restore when leaving is cancelled

// `force` skips the unsaved-changes question, for moving on after a successful save.
export function navigate(path, { replace = false, force = false } = {}) {
  if (path === read()) return;
  if (!force && !confirmLeave()) return;
  if (replace) window.history.replaceState(window.history.state, '', path);
  else window.history.pushState(null, '', path);
  current = path;
  listeners.forEach((notify) => notify());
}

// Back/forward has already changed the address by the time we hear about it,
// so cancelling puts the old address back.
let popInstalled = false;
function installPopHandler() {
  if (popInstalled) return;
  popInstalled = true;
  current = read();
  window.addEventListener('popstate', () => {
    if (!confirmLeave()) {
      window.history.pushState(null, '', current);
      return;
    }
    current = read();
    listeners.forEach((notify) => notify());
  });
}

// Returns the current route, and re-renders when it changes (links or back/forward).
export function useRoute() {
  const [location, setLocation] = useState(read);
  useEffect(() => {
    installPopHandler();
    const update = () => setLocation(read());
    listeners.add(update);
    update(); // the address may have changed between the first render and now
    return () => {
      listeners.delete(update);
    };
  }, []);
  return useMemo(() => {
    const [pathname, search = ''] = location.split('?');
    return { ...parseRoute(pathname, search ? `?${search}` : ''), url: location };
  }, [location]);
}
