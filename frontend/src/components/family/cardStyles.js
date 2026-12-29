// How a family recipe's index card is written. The writer picks one when
// adding the recipe, so a card always looks the same; anyone reading it can
// switch to the plain modern layout instead. Keys match the server's list.
export const CARD_STYLES = [
  { key: 'typewriter', label: 'Typewriter', description: 'Typed on an old manual typewriter' },
  { key: 'courier', label: 'Courier', description: 'Clean typed letters' },
  { key: 'script', label: 'Cursive', description: 'Flowing handwriting' },
  { key: 'script-neat', label: 'Handwritten', description: 'Neat printed handwriting' },
];

export const DEFAULT_CARD_STYLE = 'typewriter';

export const cardStyleOf = (recipe) =>
  (CARD_STYLES.some((s) => s.key === recipe?.card_style) ? recipe.card_style : DEFAULT_CARD_STYLE);
