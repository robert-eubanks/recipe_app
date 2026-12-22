import { combineItems } from './combineItems';

const combined = (...texts) =>
  combineItems(texts.map((t, i) => (typeof t === 'string' ? { id: i + 1, text: t, checked: false } : { id: i + 1, ...t }))).map((r) => r.text);

test.each([
  [['2 cups flour', '1 cup flour'], '3 cups flour'],
  [['1/2 cup milk', '1/2 cup milk'], '1 cup milk'],
  [['½ cup milk', '¼ cup milk'], '¾ cup milk'],
  [['1 tablespoon butter', '2 tbsp butter'], '3 tablespoons butter'],
  [['2 Tbsp. butter', '1 tbsp butter'], '3 Tbsp. butter'],
  [['2 eggs', '3 eggs'], '5 eggs'],
  [['1 egg', '1 egg'], '2 eggs'],
  [['1 onion, diced', '1 onion, diced'], '2 onions, diced'],
  [['1 potato', '2 potatoes'], '3 potatoes'],
  [['1 bay leaf', '1 bay leaf'], '2 bay leaves'],
  [['200 g flour', '50 g flour'], '250 g flour'],
  [['2 cloves garlic', '1 clove garlic'], '3 cloves garlic'],
  [['1 can of beans', '1 can beans'], '2 cans beans'],
  [['2 cups Flour', '200 g flour', '1 cup flour'], '3 cups + 200 g Flour'], // never converted
  [['salt to taste', 'Salt to taste'], 'salt to taste'],
])('%j → %s', (lines, expected) => {
  const result = combined(...lines);
  expect(result).toHaveLength(1);
  expect(result[0].replace('of ', '')).toBe(expected);
});

test.each([
  [['1 onion, diced', '1 red onion']], // different things
  [['1 onion, diced', '1 onion, sliced']],
  [['1 (14 oz) can tomatoes', '1 (14 oz) can tomatoes']], // package sizes
  [['1 15-ounce can beans', '1 15-ounce can beans']],
  [['2-3 carrots', '2-3 carrots']], // ranges
  [['1 cup flour, plus 2 tbsp for dusting', '1 cup flour, plus 2 tbsp for dusting']],
  [['¾ cup (75 g) Parmesan', '¾ cup (75 g) Parmesan']],
  [['1 T oil', '1 t oil']], // tablespoon or teaspoon?
  [['one lemon', 'one lemon']], // would hide that two are needed
  [['black pepper', '1 tsp black pepper']],
])('%j stay as separate lines, exactly as written', (lines) => {
  expect(combined(...lines)).toEqual(lines);
});

test('what is ticked off is not added to what is still to get', () => {
  expect(combined({ text: '2 cups flour', checked: true }, { text: '1 cup flour', checked: false })).toEqual(['2 cups flour', '1 cup flour']);
});

test('every saved line is in exactly one row', () => {
  const items = ['2 eggs', 'milk', '1 egg', '2-3 carrots'].map((text, i) => ({ id: i, text, checked: false }));
  expect(combineItems(items).flatMap((r) => r.items).map((i) => i.id).sort()).toEqual([0, 1, 2, 3]);
});
