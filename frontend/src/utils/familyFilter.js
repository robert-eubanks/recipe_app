// "Family only" narrows À la carte lists to recipes marked as family recipes.
// Off by default, so nothing is hidden. The choice is remembered per browser.
export const FAMILY_ONLY_KEY = 'recipe-family-only';

export const isFamilyRecipe = (r) => Boolean(r.is_family);

export function readFamilyOnly() {
  try {
    return localStorage.getItem(FAMILY_ONLY_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveFamilyOnly(on) {
  try { localStorage.setItem(FAMILY_ONLY_KEY, on ? '1' : '0'); } catch { /* storage unavailable: just this visit */ }
}

export function hiddenByFamilyMessage(hiddenCount) {
  const them = hiddenCount === 1 ? 'it' : `all ${hiddenCount}`;
  return `Nothing here is marked as a family recipe. Turn off "Family only" to see ${them}.`;
}
