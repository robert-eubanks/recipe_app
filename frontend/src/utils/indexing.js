// Sorting for the Index page. Case and accents are ignored, numbers sort in
// numeric order ("2 Bean Soup" before "10 Layer Cake"), and ties fall back to
// the id so the order never shuffles. Recipes that share a title are all kept.
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export const byTitle = (a, b) => collator.compare(a.title, b.title) || a.id - b.id;

// Titles starting with a letter go under that letter; anything else (numbers,
// symbols) under "#".
export function letterOf(title) {
  const first = (title || '').trim().charAt(0).normalize('NFD').charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
}

// [{ letter, recipes }]: "#" (numbers and symbols) first, then A-Z.
export function groupByLetter(recipes) {
  const groups = new Map();
  for (const recipe of [...recipes].sort(byTitle)) {
    const letter = letterOf(recipe.title);
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(recipe);
  }
  return [...groups.entries()]
    .map(([letter, items]) => ({ letter, recipes: items }))
    .sort((a, b) => (b.letter === '#') - (a.letter === '#') || collator.compare(a.letter, b.letter));
}

// [{ id, name, recipes }]: categories A-Z (empty ones left out), then recipes
// with no category last. Each category's recipes are A-Z.
export function groupByCategory(recipes, categories) {
  const known = new Set(categories.map((c) => c.id));
  const groups = [...categories]
    .sort((a, b) => collator.compare(a.name, b.name))
    .map((c) => ({ id: c.id, name: c.name, recipes: recipes.filter((r) => r.category_id === c.id).sort(byTitle) }));
  const loose = recipes.filter((r) => r.category_id == null || !known.has(r.category_id)).sort(byTitle);
  if (loose.length) groups.push({ id: 'none', name: 'No category', recipes: loose });
  return groups.filter((g) => g.recipes.length > 0);
}
