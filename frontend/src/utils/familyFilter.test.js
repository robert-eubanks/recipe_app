import { readFamilyOnly, saveFamilyOnly, isFamilyRecipe, hiddenByFamilyMessage, FAMILY_ONLY_KEY } from './familyFilter';

afterEach(() => localStorage.clear());

test('is off until turned on, and remembers the choice', () => {
  expect(readFamilyOnly()).toBe(false);
  saveFamilyOnly(true);
  expect(localStorage.getItem(FAMILY_ONLY_KEY)).toBe('1');
  expect(readFamilyOnly()).toBe(true);
  saveFamilyOnly(false);
  expect(readFamilyOnly()).toBe(false);
});

test('a recipe is a family recipe only when marked', () => {
  expect(isFamilyRecipe({ is_family: true })).toBe(true);
  expect(isFamilyRecipe({ is_family: false })).toBe(false);
  expect(isFamilyRecipe({})).toBe(false);
});

test('says how to see recipes the filter hides', () => {
  expect(hiddenByFamilyMessage(1)).toMatch(/see it\.$/);
  expect(hiddenByFamilyMessage(4)).toMatch(/see all 4\.$/);
});
