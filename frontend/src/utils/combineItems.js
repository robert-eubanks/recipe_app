import { AMOUNT_AT_START, parseAmount, formatAmount, matchUnit } from './scale';

// Combines shopping list lines for the same thing: "2 cups flour" and "1 cup
// flour" become "3 cups flour". Only the display is combined; every saved line
// stays as it was. It is deliberately cautious: a line it can't read with
// confidence stays on its own, because an extra line is better than a wrong
// amount.

// Spellings of one unit. Different units are never converted, only listed side
// by side ("2 cups + 200 g flour").
const UNITS = {};
for (const [unit, ...spellings] of [
  ['cup', 'cups'], ['tbsp', 'tbsps', 'tablespoon', 'tablespoons'], ['tsp', 'tsps', 'teaspoon', 'teaspoons'],
  ['oz', 'ounce', 'ounces'], ['lb', 'lbs', 'pound', 'pounds'], ['g', 'gram', 'grams'], ['kg', 'kilogram', 'kilograms'],
  ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'], ['l', 'liter', 'liters', 'litre', 'litres'],
  ['quart', 'quarts'], ['pint', 'pints'], ['gallon', 'gallons'], ['clove', 'cloves'], ['can', 'cans'], ['stick', 'sticks'],
  ['slice', 'slices'], ['sprig', 'sprigs'], ['bunch', 'bunches'], ['head', 'heads'], ['package', 'packages'], ['jar', 'jars'],
  ['bottle', 'bottles'], ['piece', 'pieces'], ['handful', 'handfuls'], ['stalk', 'stalks'], ['pinch', 'pinches'], ['dash', 'dashes'],
]) for (const s of [unit, ...spellings]) UNITS[s] = unit;
const METRIC = new Set(['g', 'kg', 'ml', 'l']);

const ANY_NUMBER = /[\d¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚]/;
const NUMBER_WORD = /^(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|dozen|couple|few|several)\b/i;

// The words naming the thing, before any ", diced" or "(peeled)".
const HEAD = /^[^,(]+/;

function singular(word) {
  if (/ies$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/oes$/.test(word)) return word.slice(0, -2);
  if (/s$/.test(word) && !/(ss|us)$/.test(word)) return word.slice(0, -1);
  return word;
}

function plural(word) {
  if (singular(word) !== word) return word;
  if (/(lea|loa)f$/.test(word)) return `${word.slice(0, -1)}ves`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return /(o|s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`;
}

const changeLastWord = (name, change) =>
  name.replace(HEAD, (head) => head.replace(/([a-z]+)(\s*)$/i, (all, word, space) => change(word) + space));

const nameKey = (name) => changeLastWord(name.toLowerCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, ''), singular);

// Reads "2 cups flour" as { amount: 2, unit: 'cup', name: 'flour', … }.
// Answers null for anything uncertain: ranges, package sizes, second amounts.
export function readItem(text) {
  const line = text.trim().replace(/(\d)\u2044(\d)/g, '$1/$2');
  const m = line.match(AMOUNT_AT_START);
  if (!m) {
    if (ANY_NUMBER.test(line) || NUMBER_WORD.test(line)) return null;
    return { amount: null, unit: null, name: line, key: nameKey(line) }; // "salt to taste"
  }
  const [whole, , first, , second] = m;
  const amount = parseAmount(first);
  const rest = line.slice(whole.length);
  if (second || !Number.isFinite(amount) || !/^\s*[a-z]/i.test(rest) || ANY_NUMBER.test(rest)) return null;

  const word = rest.match(/^\s*([a-z]+)(\.?)(?=\s)/i);
  // "T" is a tablespoon and "t" a teaspoon, but people mix them up.
  if (word && /^[tc]$/i.test(word[1])) return null;
  const unit = (word && UNITS[word[1].toLowerCase()]) || null;
  const name = (unit ? rest.slice(word[0].length) : rest).trim().replace(/^of\s+/i, '');
  if (!name) return null;
  return { amount, unit, unitText: unit ? `${word[1]}${word[2]}` : '', name, key: nameKey(name), source: first };
}

function describe(entries) {
  const name = entries[0].read.name;
  if (entries[0].read.amount === null) return name;
  const byUnit = new Map();
  for (const { read } of entries) {
    if (!byUnit.has(read.unit)) byUnit.set(read.unit, []);
    byUnit.get(read.unit).push(read);
  }
  const amounts = [...byUnit].map(([unit, reads]) => {
    const total = reads.reduce((sum, r) => sum + r.amount, 0);
    const written = reads.map((r) => r.source).join(' ');
    const text = formatAmount(total, {
      unicode: /[^\d\s./]/.test(written),
      decimal: written.includes('.') || (METRIC.has(unit) && !/[^\d\s]/.test(written)),
    });
    return { unit, total, text: unit ? `${text}${matchUnit(` ${reads[0].unitText}`, total)}` : text };
  });
  const counted = amounts.length === 1 && amounts[0].unit === null && amounts[0].total > 1;
  const shortName = name.match(HEAD)[0].trim().split(/\s+/).length <= 3;
  return `${amounts.map((a) => a.text).join(' + ')} ${counted && shortName ? changeLastWord(name, plural) : name}`;
}

// Answers with rows of { key, text, checked, items }, in the order first added.
// What's ticked off is never added to what is still to get.
export function combineItems(items) {
  const rows = new Map();
  for (const item of items) {
    const read = readItem(item.text);
    const kind = read && (read.amount === null ? 'plain' : 'amount');
    const key = read ? `${item.checked}|${kind}|${read.key}` : `item|${item.id}`;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push({ item, read });
  }
  return [...rows.values()].map((entries) => ({
    key: entries.map((e) => e.item.id).join('-'),
    text: entries.length === 1 ? entries[0].item.text : describe(entries),
    checked: entries[0].item.checked,
    items: entries.map((e) => e.item),
  }));
}
