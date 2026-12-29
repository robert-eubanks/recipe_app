import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RecipeFormFields from './RecipeFormFields';
import { useRecipeFormState } from '../hooks/useRecipeFormState';

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
let latestFormData;
let latestHasSections;

function Harness({ isNewRecipe = false, recipe }) {
  const form = useRecipeFormState(recipe);
  latestFormData = form.formData;
  latestHasSections = form.hasSections;
  return <RecipeFormFields form={form} categories={[]} onPhotoFileChange={() => {}} isNewRecipe={isNewRecipe} />;
}

const render = (props = {}) => act(() => { root.render(<Harness {...props} />); });
// The form takes its starting values once, so a different recipe needs a fresh mount.
const remount = (props) => {
  act(() => root.unmount());
  act(() => { root = createRoot(container); });
  render(props);
};
const byText = (text) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent.trim() === text);
const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const keyDown = (el, key) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const blur = (el) => act(() => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
const typeInto = (el, value) => act(() => {
  const tag = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  Object.getOwnPropertyDescriptor(tag.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

// Each ListFieldEditor is a .form-group whose first child is its label.
const editors = (labelText, scope = container) =>
  Array.from(scope.querySelectorAll('.form-group')).filter((el) => el.firstElementChild?.tagName === 'LABEL' && el.firstElementChild.textContent === labelText);
const sectionsCheckbox = () => container.querySelector('.checkbox-label input[type="checkbox"]');
const blocks = () => Array.from(container.querySelectorAll('.section-block'));
const blockNames = () => blocks().map((b) => b.querySelector('.section-name-input').value);
const legends = () => Array.from(container.querySelectorAll('legend, summary')).map((el) => el.textContent);

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  act(() => { root = createRoot(container); });
  render();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

// ---- order and labels ----

test('the form reads in the order a recipe is written: title, then ingredients and steps, then details', () => {
  const fields = Array.from(container.querySelectorAll('input[name], select[name], textarea[name]')).map((el) => el.name);
  expect(fields.slice(0, 2)).toEqual(['title', 'category_id']);
  expect(legends()).toEqual(['Ingredients & instructions', 'Tips', 'Time & servings', 'About this recipe', 'Photo', 'Source', 'Nutrition (optional)']);
  expect(fields.indexOf('servings')).toBeLessThan(fields.indexOf('description'));
});

test('every labelled field is linked to its label', () => {
  for (const name of ['title', 'category_id', 'servings', 'description', 'tags', 'url']) {
    const input = container.querySelector(`[name="${name}"]`);
    expect(container.querySelector(`label[for="${input.id}"]`), name).not.toBeNull();
  }
});

test('nutrition is tucked away unless the recipe already has some', () => {
  expect(container.querySelector('details.form-details').open).toBe(false);
  remount({ recipe: { title: 'X', nutrition_calories: '300' } });
  expect(container.querySelector('details.form-details').open).toBe(true);
});

test('the photo credit only appears once there is a photo or a credit', () => {
  expect(container.querySelector('[name="image_credit"]')).toBeNull();
  remount({ recipe: { title: 'X', image_credit: 'Jo' } });
  expect(container.querySelector('[name="image_credit"]').value).toBe('Jo');
});

// ---- ingredient and step rows ----

test('Enter in an ingredient starts a new line right below it, instead of submitting', () => {
  remount({ recipe: { title: 'X', ingredients: ['flour', 'salt'] } });
  const first = container.querySelector('input[aria-label="ingredient 1"]');
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  act(() => { first.dispatchEvent(event); });
  expect(event.defaultPrevented).toBe(true);
  expect(latestFormData.ingredients.map((i) => i.text)).toEqual(['flour', '', 'salt']);
  expect(document.activeElement).toBe(container.querySelector('input[aria-label="ingredient 2"]'));
});

test('rows move up and down, and the ends cannot move further', () => {
  remount({ recipe: { title: 'X', ingredients: ['a', 'b', 'c'] } });
  expect(container.querySelector('button[aria-label="Move ingredient 1 up"]').disabled).toBe(true);
  expect(container.querySelector('button[aria-label="Move ingredient 3 down"]').disabled).toBe(true);
  click(container.querySelector('button[aria-label="Move ingredient 3 up"]'));
  expect(latestFormData.ingredients.map((i) => i.text)).toEqual(['a', 'c', 'b']);
  click(container.querySelector('button[aria-label="Move ingredient 1 down"]'));
  expect(latestFormData.ingredients.map((i) => i.text)).toEqual(['c', 'a', 'b']);
});

test('a step can be added between two others', () => {
  remount({ recipe: { title: 'X', instructions: ['Mix.', 'Bake.'] } });
  click(container.querySelector('button[aria-label="Add a step after step 1"]'));
  expect(latestFormData.instructions.map((i) => i.text)).toEqual(['Mix.', '', 'Bake.']);
});

test('remove buttons say what they remove', () => {
  remount({ recipe: { title: 'X', ingredients: ['a', 'b'] } });
  click(container.querySelector('button[aria-label="Remove ingredient 1"]'));
  expect(latestFormData.ingredients.map((i) => i.text)).toEqual(['b']);
});

// ---- sub-recipe sections, shown together ----

test('without sections there is one Ingredients and one Instructions editor', () => {
  expect(blocks()).toHaveLength(0);
  expect(editors('Ingredients')).toHaveLength(1);
  expect(editors('Instructions')).toHaveLength(1);
});

test('turning sections on puts existing content in "Section 1"', () => {
  click(sectionsCheckbox());
  expect(latestHasSections).toBe(true);
  expect(blockNames()).toEqual(['Section 1']);
  expect(latestFormData.ingredients.every((i) => i.section === 'Section 1')).toBe(true);
  expect(latestFormData.instructions.every((i) => i.section === 'Section 1')).toBe(true);
});

test('every section is shown at once, each with its own ingredients and steps', () => {
  click(sectionsCheckbox());
  click(byText('+ Add Section'));
  const [cake, icing] = blocks();
  typeInto(editors('Ingredients', cake)[0].querySelector('input'), '2 cups flour');
  typeInto(editors('Ingredients', icing)[0].querySelector('input'), '1 cup sugar');
  expect(blockNames()).toEqual(['Section 1', 'Section 2']);
  expect(editors('Ingredients', cake)[0].querySelector('input').value).toBe('2 cups flour');
  expect(editors('Ingredients', icing)[0].querySelector('input').value).toBe('1 cup sugar');
  expect(editors('Instructions', icing)).toHaveLength(1);
});

test('adding an ingredient in one section leaves the others and the steps alone', () => {
  click(sectionsCheckbox());
  click(byText('+ Add Section'));
  const [, second] = blocks();
  click(Array.from(second.querySelectorAll('button')).find((b) => b.textContent === '+ Add Ingredient'));
  expect(latestFormData.ingredients.map((i) => i.section)).toEqual(['Section 1', 'Section 2', 'Section 2']);
  expect(latestFormData.instructions).toHaveLength(2);
});

test('a section is renamed when you finish typing its name', () => {
  click(sectionsCheckbox());
  const name = blocks()[0].querySelector('.section-name-input');
  for (const partial of ['C', 'Ca', 'Cak', 'Cake']) typeInto(name, partial);
  expect(latestFormData.ingredients[0].section).toBe('Section 1'); // not yet
  blur(name);
  expect(blockNames()).toEqual(['Cake']);
  expect(latestFormData.ingredients.every((i) => i.section === 'Cake')).toBe(true);
  expect(latestFormData.instructions.every((i) => i.section === 'Cake')).toBe(true);
});

test('a blank or duplicate section name is refused and the old name comes back', () => {
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  click(sectionsCheckbox());
  click(byText('+ Add Section'));
  const second = () => blocks()[1].querySelector('.section-name-input');
  typeInto(second(), '   ');
  keyDown(second(), 'Enter');
  expect(second().value).toBe('Section 2');
  typeInto(second(), 'Section 1');
  blur(second());
  expect(window.alert).toHaveBeenCalled();
  expect(blockNames()).toEqual(['Section 1', 'Section 2']);
});

test('removing a section asks first, and only removes on yes', () => {
  click(sectionsCheckbox());
  click(byText('+ Add Section'));
  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
  click(blocks()[1].querySelector('.btn-danger.btn-small:not([aria-label])'));
  expect(confirmSpy).toHaveBeenCalled();
  expect(blocks()).toHaveLength(2);
  confirmSpy.mockReturnValue(true);
  click(Array.from(blocks()[1].querySelectorAll('button')).find((b) => b.textContent === 'Remove section'));
  expect(blockNames()).toEqual(['Section 1']);
});

test('turning sections off again shows every item from every section', () => {
  click(sectionsCheckbox());
  click(byText('+ Add Section'));
  typeInto(editors('Ingredients', blocks()[0])[0].querySelector('input'), '2 cups flour');
  typeInto(editors('Ingredients', blocks()[1])[0].querySelector('input'), '1 cup powdered sugar');
  click(sectionsCheckbox());
  expect(latestHasSections).toBe(false);
  const texts = Array.from(editors('Ingredients')[0].querySelectorAll('input[type="text"]')).map((i) => i.value);
  expect(texts).toEqual(['2 cups flour', '1 cup powdered sugar']);
});

// ---- your own rating and notes (new recipes only) ----

test('editing an existing recipe does not show a rating or notes field', () => {
  expect(container.querySelector('textarea[name="notes"]')).toBeNull();
  expect(container.querySelector('.star-rating')).toBeNull();
});

test('adding a recipe asks for your rating and your notes', () => {
  render({ isNewRecipe: true });
  expect(container.querySelector('.star-rating')).not.toBeNull();
  expect(container.querySelector('textarea[name="notes"]')).not.toBeNull();
  expect(container.textContent).toMatch(/Posted as your first comment/);
});

function FamilyHarness({ recipe }) {
  const form = useRecipeFormState(recipe);
  latestFormData = form.formData;
  return <RecipeFormFields form={form} categories={[]} onPhotoFileChange={() => {}} showFamilyOptions />;
}

test('editing can mark a recipe as family and pick its card style', () => {
  act(() => { root.render(<FamilyHarness recipe={{ title: 'Stew', is_family: false }} />); });
  const familyBox = Array.from(container.querySelectorAll('.checkbox-label')).find((l) => l.textContent.includes('A family recipe'));
  expect(container.querySelector('.card-style-picker')).toBeNull();
  click(familyBox.querySelector('input'));
  expect(latestFormData.is_family).toBe(true);
  const options = container.querySelectorAll('.card-style-option input');
  expect(options).toHaveLength(4);
  click(options[1]);
  expect(latestFormData.card_style).toBe('courier');
});
