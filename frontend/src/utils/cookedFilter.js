// Which recipes the lists show, by whether anyone in the family has cooked them:
// a dated cook ("Cooked today"), or a "We've made this" mark with no date.
// "Cooked" is the default: those are the family recipes. "Not cooked yet" is the
// want-to-cook-someday pile. The choice is remembered per browser.
export const COOKED_FILTER_KEY = 'recipe-cooked-filter';
export const DEFAULT_COOKED_FILTER = 'cooked';

export const hasBeenCooked = (r) => (r.cook_count || 0) > 0 || (r.made_before_count || 0) > 0;

export const COOKED_FILTERS = {
  cooked: { label: 'Cooked', matches: hasBeenCooked },
  uncooked: { label: 'Not cooked yet', matches: (r) => !hasBeenCooked(r) },
  all: { label: 'All', matches: () => true },
};

export function readCookedFilter() {
  try {
    const saved = localStorage.getItem(COOKED_FILTER_KEY);
    return COOKED_FILTERS[saved] ? saved : DEFAULT_COOKED_FILTER;
  } catch {
    return DEFAULT_COOKED_FILTER;
  }
}

export function saveCookedFilter(value) {
  try { localStorage.setItem(COOKED_FILTER_KEY, value); } catch { /* storage unavailable: just this visit */ }
}

// What to say when the filter hides every recipe in a list that has some.
export function hiddenByFilterMessage(filter, hiddenCount) {
  const them = hiddenCount === 1 ? 'it' : `all ${hiddenCount}`;
  if (filter === 'cooked') {
    return `Nothing here has been cooked yet. Choose "All" or "Not cooked yet" to see ${them}.`;
  }
  return `Everything here has been cooked. Choose "All" or "Cooked" to see ${them}.`;
}
