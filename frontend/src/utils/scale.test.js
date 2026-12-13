import { scaleLine, formatAmount } from './scale';

test('1× leaves every line exactly as written', () => {
  expect(scaleLine('¼ cup plus 2 tablespoons olive oil', 1)).toBe('¼ cup plus 2 tablespoons olive oil');
});

test.each([
  ['2 cups flour', 2, '4 cups flour'],
  ['1 teaspoon salt', 3, '3 teaspoons salt'],
  ['1/2 tsp cayenne pepper', 2, '1 tsp cayenne pepper'],
  ['1/4 tsp cinnamon', 3, '3/4 tsp cinnamon'],
  ['1 1/2 cups milk', 2, '3 cups milk'],
  ['¼ cup lemon juice', 2, '½ cup lemon juice'],
  ['2 ½ pounds squash', 2, '5 pounds squash'],
  ['1½ cups stock', 0.5, '¾ cup stock'],
  ['3 eggs', 0.5, '1 1/2 eggs'], // a plain number gets a plain fraction
  ['1 tsp. vanilla', 0.5, '1/2 tsp. vanilla'],
  ['1.5 lb beef', 2, '3 lb beef'],
  ['0.75 oz lime juice', 0.5, '0.38 oz lime juice'], // decimals stay decimals
  ['2-3 cloves garlic', 2, '4-6 cloves garlic'],
  ['2 to 3 cups water', 3, '6 to 9 cups water'],
  ['1 15-ounce container ricotta cheese', 2, '2 15-ounce container ricotta cheese'],
  ['2 large onions, chopped', 0.5, '1 large onions, chopped'],
  ['1 cup sugar', 3, '3 cups sugar'],
  ['5 sprigs thyme', 0.5, '2 1/2 sprigs thyme'],
  ['2tbsp butter', 2, '4tbsp butter'],
  ['1/3 cup oil', 0.5, '1/6 cup oil'],
  ['⅛ teaspoon nutmeg', 0.5, '1/16 teaspoon nutmeg'], // no single character for 1/16
  ['1⁄2 cup milk', 2, '1 cup milk'], // the fraction slash
  ['¾ cup (75 g) Parmesan', 2, '1 ½ cups (150 g) Parmesan'],
  ['½ cup/113 grams unsalted butter', 2, '1 cup/226 grams unsalted butter'],
  ['2 tablespoons (28g) ghee', 0.5, '1 tablespoon (14g) ghee'],
  ['.5 cup (125g) sugar', 0.5, '0.25 cup (62.5g) sugar'],
  ['5 to 6 cups (1.25 to 1.5L) broth', 2, '10 to 12 cups (2.5 to 3L) broth'],
  ['2 cups (about 3 apples) diced', 2, '4 cups (about 3 apples) diced'], // not a measure, left alone
])('%s × %s → %s', (line, factor, expected) => {
  expect(scaleLine(line, factor)).toBe(expected);
});

test.each([
  'salt to taste',
  'tbsp unsalted butter, divided',
  'plus more for serving',
  'Cheesecloth',
  '15-ounce can tomatoes',
  '',
])('a line with no amount up front stays as it is: %j', (line) => {
  expect(scaleLine(line, 2)).toBe(line);
});

test('formatAmount writes kitchen fractions, or a short decimal when none fits', () => {
  expect(formatAmount(0.5)).toBe('1/2');
  expect(formatAmount(0.5, { unicode: true })).toBe('½');
  expect(formatAmount(2.666666)).toBe('2 2/3');
  expect(formatAmount(1.999)).toBe('2');
  expect(formatAmount(0.4)).toBe('0.4');
  expect(formatAmount(1 / 6, { unicode: true })).toBe('⅙');
  expect(formatAmount(1 / 16, { unicode: true })).toBe('1/16');
});

test('unit words follow the new amount: more than 1 is plural, 1 or less singular', () => {
  expect(scaleLine('1 cup flour', 2)).toBe('2 cups flour');
  expect(scaleLine('2 cups flour', 0.5)).toBe('1 cup flour');
  expect(scaleLine('½ cup sugar', 3)).toBe('1 ½ cups sugar');
  expect(scaleLine('1 ½ cups milk', 0.5)).toBe('¾ cup milk');
  expect(scaleLine('1 to 2 cups stock', 0.5)).toBe('1/2 to 1 cup stock');
  expect(scaleLine('1 Tablespoon oil', 2)).toBe('2 Tablespoons oil');
  expect(scaleLine('1 clove garlic', 3)).toBe('3 cloves garlic');
  expect(scaleLine('1 pinch salt', 2)).toBe('2 pinches salt');
  expect(scaleLine('⅓ cup oil', 3)).toBe('1 cup oil');
  // Abbreviations and other words are left alone.
  expect(scaleLine('1 TBSP oil', 2)).toBe('2 TBSP oil');
  expect(scaleLine('1 tsp salt', 2)).toBe('2 tsp salt');
  expect(scaleLine('1 can-size thing', 2)).toBe('2 can-size thing');
});

test('the unit after a package size follows the amount, and the size stays', () => {
  expect(scaleLine('1 (14-ounce) can tomatoes', 2)).toBe('2 (14-ounce) cans tomatoes');
  expect(scaleLine('1 (14 ounce) can tomatoes', 2)).toBe('2 (14 ounce) cans tomatoes');
  expect(scaleLine('1 (14-ounce/398 mL) can diced tomatoes', 2)).toBe('2 (14-ounce/398 mL) cans diced tomatoes');
  expect(scaleLine('1 15-ounce can beans', 2)).toBe('2 15-ounce cans beans');
  expect(scaleLine('2 (14-ounce) cans tomatoes', 0.5)).toBe('1 (14-ounce) can tomatoes');
});

test('weights and measures later in the line are scaled too', () => {
  expect(scaleLine('2 ¼ cups grated Gruyère (8 ½ ounces)', 2)).toBe('4 ½ cups grated Gruyère (17 ounces)');
  expect(scaleLine('6 medium russet potatoes (about 3 pounds), scrubbed', 0.5)).toBe('3 medium russet potatoes (about 1 1/2 pounds), scrubbed');
  expect(scaleLine('2 eggs (about 100 g)', 1.5)).toBe('3 eggs (about 150 g)');
  expect(scaleLine('1 cup (1 ounce) parsley', 2)).toBe('2 cups (2 ounces) parsley');
  expect(scaleLine('16 Tbs. (2 sticks/250g) unsalted butter', 2)).toBe('32 Tbs. (4 sticks/500g) unsalted butter');
  expect(scaleLine('1 tin (395g / 14 oz) condensed milk', 0.5)).toBe('1/2 tin (197.5g / 7 oz) condensed milk');
  expect(scaleLine('5 celery stalks, diced (about 2 cups)', 2)).toBe('10 celery stalks, diced (about 4 cups)');
});

test('a weight per piece and the end of a fraction are not scaled', () => {
  expect(scaleLine('2 whole branzino (1 ¼ to 1 ½ pounds each)', 2)).toBe('4 whole branzino (1 ¼ to 1 ½ pounds each)');
  expect(scaleLine('2 chicken breasts (about 8 oz. each)', 2)).toBe('4 chicken breasts (about 8 oz. each)');
  expect(scaleLine('1 cup nuts plus 1/2 oz chocolate', 2)).toBe('2 cups nuts plus 1/2 oz chocolate');
});
