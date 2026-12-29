// The order of things in one person's recipe box, front to back: each category
// divider (alphabetical, with "Miscellaneous" last for recipes without one),
// followed by that category's cards in alphabetical order. Thumbing with
// Previous / Next walks this sequence, dividers included, across categories.

export const MISC_CATEGORY_ID = 0;
export const MISC_CATEGORY_NAME = 'Miscellaneous';

const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

// The family recipes owned by `ownerId`, grouped under their dividers.
export function buildBox(recipes, categories, ownerId) {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const groups = new Map();
  for (const r of recipes) {
    if (!r.is_family || r.owner_id !== ownerId) continue;
    const id = r.category_id != null && names.has(Number(r.category_id)) ? Number(r.category_id) : MISC_CATEGORY_ID;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  return [...groups.entries()]
    .map(([id, list]) => ({
      id,
      name: id === MISC_CATEGORY_ID ? MISC_CATEGORY_NAME : names.get(id),
      recipes: list.sort((a, b) => byName(a.title, b.title) || a.id - b.id),
    }))
    .sort((a, b) => (a.id === MISC_CATEGORY_ID) - (b.id === MISC_CATEGORY_ID) || byName(a.name, b.name));
}

// Every divider and card in order: { kind: 'divider' | 'card', categoryId, recipeId? }.
export function buildDeck(sections) {
  const deck = [];
  for (const s of sections) {
    deck.push({ kind: 'divider', categoryId: s.id });
    for (const r of s.recipes) deck.push({ kind: 'card', categoryId: s.id, recipeId: r.id });
  }
  return deck;
}

// Where an item sits in the deck, and what comes before and after it (null at either end).
export function locate(deck, { kind, categoryId, recipeId }) {
  const index = deck.findIndex((e) => e.kind === kind && (kind === 'card' ? e.recipeId === recipeId : e.categoryId === categoryId));
  if (index < 0) return null;
  return { index, prev: deck[index - 1] || null, next: deck[index + 1] || null, entry: deck[index] };
}

// The category a card is filed under in this box.
export function sectionOfRecipe(sections, recipeId) {
  return sections.find((s) => s.recipes.some((r) => r.id === recipeId)) || null;
}
