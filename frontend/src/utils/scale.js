// Scales the amount at the start of an ingredient line: "1 ½ cups flour" × 2 is
// "3 cups flour". Only the leading amount (or range, "2-3", "2 to 3") changes;
// anything it can't read, like "salt to taste", comes back exactly as written.
// It's a helper, not a promise: every line can still be edited by hand.

const UNICODE = { '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6 };
const U = Object.keys(UNICODE).join('');

// One amount: "1 1/2", "1 ½", "1½", "1/2", "½", "1.5", "2".
const AMOUNT = `(?:\\d+\\s+\\d+/\\d+|\\d+\\s*[${U}]|\\d+/\\d+|[${U}]|\\d*\\.\\d+|\\d+)`;
export const AMOUNT_AT_START = new RegExp(`^(\\s*)(${AMOUNT})(?:(\\s*(?:-|–|to)\\s*)(${AMOUNT}))?(?=$|[\\s,)]|[a-zA-Z])`);

export function parseAmount(s) {
  const t = s.trim();
  let m;
  if ((m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  if ((m = t.match(new RegExp(`^(\\d+)\\s*([${U}])$`)))) return Number(m[1]) + UNICODE[m[2]];
  if ((m = t.match(/^(\d+)\/(\d+)$/))) return Number(m[2]) === 0 ? NaN : Number(m[1]) / Number(m[2]);
  if (UNICODE[t] !== undefined) return UNICODE[t];
  return Number(t);
}

// Kitchen fractions (halves through sixteenths), written the way the line wrote
// its own amount: "½" if it used such characters, "1/2" if not.
const DENOMINATORS = [2, 3, 4, 6, 8, 12, 16];
const UNICODE_FOR = Object.fromEntries(Object.entries(UNICODE).map(([ch, v]) => [v.toFixed(4), ch]));
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export function formatAmount(value, { unicode = false, decimal = false } = {}) {
  if (decimal) return String(Math.round(value * 100) / 100); // "1.25 L" stays a decimal
  const whole = Math.floor(value + 1e-9);
  const rest = value - whole;
  if (rest < 0.01) return String(whole);
  if (rest > 0.99) return String(whole + 1);
  const d = DENOMINATORS.find((den) => Math.abs(rest * den - Math.round(rest * den)) < 0.02);
  if (!d) return String(Math.round(value * 100) / 100);
  const n = Math.round(rest * d);
  const g = gcd(n, d);
  const ascii = `${n / g}/${d / g}`;
  const frac = (unicode && UNICODE_FOR[(n / d).toFixed(4)]) || ascii;
  return whole === 0 ? frac : `${whole} ${frac}`;
}

// A weight or volume given again later in the line, in brackets or after a
// slash, is scaled too: "¾ cup (75 g) cheese", "½ cup/113 grams butter",
// "2 cups grated Gruyère (about 8 ½ ounces)". Something must come between it
// and the leading amount, so a package size such as "1 (14 ounce) can" is left
// alone; so is the "2" of a fraction like "1/2 oz", and a weight per piece,
// "(1 ½ pounds each)".
const METRIC_UNIT = /^(?:g|grams?|kg|kilograms?|ml|mL|milliliters?|millilitres?|l|L|liters?|litres?)$/;
const MEASURE_UNIT = '(?:g|grams?|kg|kilograms?|ml|mL|milliliters?|millilitres?|l|L|liters?|litres?|oz|ounces?|lbs?|pounds?|cups?|tablespoons?|tbsp|teaspoons?|tsp|sticks?|quarts?|pints?)';
const LATER = new RegExp(`(?<!\\d)([(/]\\s*(?:about\\s+|approx\\.?\\s+|approximately\\s+|roughly\\s+)?)(${AMOUNT})(?:(\\s*(?:-|–|to)\\s*)(${AMOUNT}))?(\\s*)(${MEASURE_UNIT})\\b(?!\\.?\\s+each\\b)`, 'g');

// Unit words that change with the amount: "1 cup", "2 cups". Abbreviations
// ("tbsp", "oz", "g") read the same either way and are left alone.
const UNIT_FORMS = [
  ['cup', 'cups'], ['tablespoon', 'tablespoons'], ['teaspoon', 'teaspoons'], ['pound', 'pounds'],
  ['ounce', 'ounces'], ['quart', 'quarts'], ['pint', 'pints'], ['gallon', 'gallons'],
  ['gram', 'grams'], ['kilogram', 'kilograms'], ['liter', 'liters'], ['litre', 'litres'],
  ['milliliter', 'milliliters'], ['millilitre', 'millilitres'], ['clove', 'cloves'], ['can', 'cans'],
  ['stick', 'sticks'], ['slice', 'slices'], ['sprig', 'sprigs'], ['bunch', 'bunches'], ['head', 'heads'],
  ['package', 'packages'], ['jar', 'jars'], ['bottle', 'bottles'], ['piece', 'pieces'], ['handful', 'handfuls'],
  ['stalk', 'stalks'], ['pinch', 'pinches'], ['dash', 'dashes'], ['drop', 'drops'], ['sheet', 'sheets'],
];
const SINGULAR = Object.fromEntries(UNIT_FORMS.map(([one, many]) => [many, one]));
const PLURAL = Object.fromEntries(UNIT_FORMS);
const UNIT_AFTER = /^(\s*)([a-zA-Z]+)(?![a-zA-Z-])/;

// "1 cup" or less is singular ("½ cup"); more is plural ("1 ½ cups").
export function matchUnit(rest, amount) {
  const m = rest.match(UNIT_AFTER);
  if (!m) return rest;
  const word = m[2];
  const lower = word.toLowerCase();
  const wanted = amount > 1 + 1e-9 ? PLURAL[lower] || (SINGULAR[lower] && lower) : SINGULAR[lower] || (PLURAL[lower] && lower);
  if (!wanted || wanted === lower) return rest;
  const cased = word === word.toUpperCase() && word.length > 1 ? wanted.toUpperCase() : word[0] === word[0].toUpperCase() ? wanted[0].toUpperCase() + wanted.slice(1) : wanted;
  return `${m[1]}${cased}${rest.slice(m[0].length)}`;
}

// Scales an amount or range, keeping how it was written: "½", "1/2" or "0.5".
// Answers with the text and the largest new value (which decides "cup" or "cups").
function scaleAmounts(first, joiner, second, factor, { metric = false } = {}) {
  const values = [first, second].filter(Boolean).map(parseAmount);
  if (values.some((v) => !Number.isFinite(v))) return null;
  const source = `${first}${second || ''}`;
  const fraction = source.includes('/') || new RegExp(`[${U}]`).test(source);
  // A gram or milliliter amount reads as a decimal ("62.5g"), never "62 1/2g".
  const style = { unicode: new RegExp(`[${U}]`).test(source), decimal: source.includes('.') || (metric && !fraction) };
  const [a, b] = values.map((v) => formatAmount(v * factor, style));
  return { text: `${a}${second ? `${joiner}${b}` : ''}`, largest: Math.max(...values) * factor };
}

export function scaleLine(text, factor) {
  if (factor === 1 || typeof text !== 'string') return text;
  const normal = text.replace(/(\d)\u2044(\d)/g, '$1/$2'); // "1⁄2", the fraction slash
  const m = normal.match(AMOUNT_AT_START);
  if (!m) return text;
  const [whole, space, first, joiner, second] = m;
  let rest = normal.slice(whole.length);
  // "15-ounce can": a size, not an amount.
  if (!second && /^-[a-zA-Z]/.test(rest)) return text;
  const amount = scaleAmounts(first, joiner, second, factor);
  if (amount === null) return text;
  // The unit may follow a package size: "2 (14-ounce) cans", "2 15-ounce cans".
  // A size is never scaled.
  const size = rest.match(/^\s*(?:\([^)]*\)|\d+(?:\.\d+)?-[a-zA-Z]+)/);
  const sizeText = size ? size[0] : '';
  rest = sizeText + matchUnit(rest.slice(sizeText.length), amount.largest);

  // Later amounts, only where some words separate them from the leading one.
  const words = rest.slice(sizeText.length).search(/[a-zA-Z]/);
  const start = words < 0 ? -1 : sizeText.length + words;
  if (start >= 0) {
    const later = rest.slice(start).replace(LATER, (all, lead, f2, j2, s2, gap, unit) => {
      const scaled = scaleAmounts(f2, j2, s2, factor, { metric: METRIC_UNIT.test(unit) });
      return scaled === null ? all : `${lead}${scaled.text}${matchUnit(`${gap}${unit}`, scaled.largest)}`;
    });
    rest = rest.slice(0, start) + later;
  }
  return `${space}${amount.text}${rest}`;
}

export const SCALES = [
  { factor: 0.5, label: '½×' },
  { factor: 1, label: '1×' },
  { factor: 2, label: '2×' },
  { factor: 3, label: '3×' },
];
