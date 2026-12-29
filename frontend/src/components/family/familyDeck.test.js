import { buildBox, buildDeck, locate, sectionOfRecipe, MISC_CATEGORY_ID } from './familyDeck';

const categories = [{ id: 1, name: 'Soups' }, { id: 2, name: 'desserts' }, { id: 3, name: 'Breads' }];
const r = (id, title, category_id, extra = {}) => ({ id, title, category_id, is_family: true, owner_id: 7, ...extra });
const recipes = [
  r(1, 'Tomato soup', 1),
  r(2, 'apple cake', 2),
  r(3, 'Brownies', 2),
  r(4, 'Mystery dish', null),
  r(5, 'Chicken soup', 1),
  r(6, 'Not family', 1, { is_family: false }),
  r(7, 'Someone else', 1, { owner_id: 8 }),
  r(8, 'Recipe 10', 3),
  r(9, 'Recipe 9', 3),
];

test('a box holds only the owner\'s family recipes, by category then title, Miscellaneous last', () => {
  const box = buildBox(recipes, categories, 7);
  expect(box.map((s) => s.name)).toEqual(['Breads', 'desserts', 'Soups', 'Miscellaneous']);
  expect(box[0].recipes.map((x) => x.title)).toEqual(['Recipe 9', 'Recipe 10']); // numbers in order
  expect(box[1].recipes.map((x) => x.title)).toEqual(['apple cake', 'Brownies']); // case ignored
  expect(box[2].recipes.map((x) => x.id)).toEqual([5, 1]);
  expect(box[3].id).toBe(MISC_CATEGORY_ID);
  expect(buildBox(recipes, categories, 99)).toEqual([]);
});

test('a recipe whose category no longer exists is filed under Miscellaneous', () => {
  const box = buildBox([r(1, 'Orphan', 42)], categories, 7);
  expect(box.map((s) => s.name)).toEqual(['Miscellaneous']);
});

test('the deck runs divider, its cards, next divider, and Previous / Next cross categories', () => {
  const deck = buildDeck(buildBox(recipes, categories, 7));
  expect(deck.map((e) => (e.kind === 'divider' ? `[${e.categoryId}]` : e.recipeId))).toEqual(['[3]', 9, 8, '[2]', 2, 3, '[1]', 5, 1, '[0]', 4]);

  const lastBread = locate(deck, { kind: 'card', recipeId: 8 });
  expect(lastBread.next).toEqual({ kind: 'divider', categoryId: 2 });
  const desserts = locate(deck, { kind: 'divider', categoryId: 2 });
  expect(desserts.prev).toEqual({ kind: 'card', categoryId: 3, recipeId: 8 });
  expect(desserts.next.recipeId).toBe(2);
});

test('the ends of the box do not wrap around', () => {
  const deck = buildDeck(buildBox(recipes, categories, 7));
  expect(locate(deck, { kind: 'divider', categoryId: 3 }).prev).toBeNull();
  expect(locate(deck, { kind: 'card', recipeId: 4 }).next).toBeNull();
  expect(locate(deck, { kind: 'card', recipeId: 6 })).toBeNull(); // not in this box
});

test('finds the divider a card is filed behind', () => {
  const box = buildBox(recipes, categories, 7);
  expect(sectionOfRecipe(box, 3).name).toBe('desserts');
  expect(sectionOfRecipe(box, 6)).toBeNull();
});
