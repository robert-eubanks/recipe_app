import { scaleLine, formatAmount } from './scale';

test('1× leaves every line exactly as written', () => {
  expect(scaleLine('¼ cup plus 2 tablespoons olive oil', 1)).toBe('¼ cup plus 2 tablespoons olive oil');
});

test.each([
  ['2 cups flour', 2, '4 cups flour'],
  ['1 teaspoon salt', 3, '3 teaspoon salt'],
  ['1/2 tsp cayenne pepper', 2, '1 tsp cayenne pepper'],
  ['1/4 tsp cinnamon', 3, '3/4 tsp cinnamon'],
  ['1 1/2 cups milk', 2, '3 cups milk'],
  ['¼ cup lemon juice', 2, '½ cup lemon juice'],
  ['2 ½ pounds squash', 2, '5 pounds squash'],
  ['1½ cups stock', 0.5, '¾ cups stock'],
  ['3 eggs', 0.5, '1 1/2 eggs'], // a plain number gets a plain fraction
  ['1 tsp. vanilla', 0.5, '1/2 tsp. vanilla'],
  ['1.5 lb beef', 2, '3 lb beef'],
  ['0.75 oz lime juice', 0.5, '0.38 oz lime juice'], // decimals stay decimals
  ['2-3 cloves garlic', 2, '4-6 cloves garlic'],
  ['2 to 3 cups water', 3, '6 to 9 cups water'],
  ['1 15-ounce container ricotta cheese', 2, '2 15-ounce container ricotta cheese'],
  ['2 large onions, chopped', 0.5, '1 large onions, chopped'],
  ['1 cup sugar', 3, '3 cup sugar'],
  ['5 sprigs thyme', 0.5, '2 1/2 sprigs thyme'],
  ['2tbsp butter', 2, '4tbsp butter'],
  ['1/3 cup oil', 0.5, '1/6 cup oil'],
  ['⅛ teaspoon nutmeg', 0.5, '1/16 teaspoon nutmeg'], // no single character for 1/16
  ['1⁄2 cup milk', 2, '1 cup milk'], // the fraction slash
  ['¾ cup (75 g) Parmesan', 2, '1 ½ cup (150 g) Parmesan'],
  ['½ cup/113 grams unsalted butter', 2, '1 cup/226 grams unsalted butter'],
  ['2 tablespoons (28g) ghee', 0.5, '1 tablespoons (14g) ghee'],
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
