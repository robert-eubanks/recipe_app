import React from 'react';
import axios from 'axios';
import RecipeDetail from './RecipeDetail';
import { mount, click, type, submit, flush, byText } from '../testUtils';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() }));

const baseRecipe = {
  id: 7,
  title: 'Osso Buco',
  category_id: 1,
  rating: null,
  notes: null,
  tags: [],
  ingredients: [{ id: 1, text: 'veal shanks', section: null }],
  instructions: [{ id: 1, text: 'Braise.', section: null }],
};

let view;
async function render(props = {}, recipe = baseRecipe) {
  axios.get.mockResolvedValue({ data: { entries: [], total: 0, page: 1, limit: 5, pages: 0 } });
  view = mount(
    <RecipeDetail
      recipe={recipe}
      categories={[{ id: 1, name: 'Meat' }]}
      onUpdate={jest.fn()}
      onDelete={jest.fn()}
      onRate={jest.fn()}
      onSaveNotes={jest.fn().mockResolvedValue('saved')}
      onCooksChanged={jest.fn()}
      {...props}
    />
  );
  await flush(); // let the cook-history panel finish loading
}

afterEach(() => {
  if (view) view.unmount();
  jest.resetAllMocks();
});

const stars = () => view.container.querySelectorAll('.star');
const notesTextarea = () => view.container.querySelector('textarea[aria-label="Notes"]');
const notesSection = () => view.container.querySelector('.recipe-notes');

// ---- rating, without entering edit mode ----

test('clicking a star in view mode saves the rating right away', async () => {
  const onRate = jest.fn();
  await render({ onRate });
  click(stars()[3]);
  expect(onRate).toHaveBeenCalledWith(7, 4);
  expect(view.container.querySelector('form')).toBeNull(); // still in view mode
});

test('clicking the current rating clears it', async () => {
  const onRate = jest.fn();
  await render({ onRate }, { ...baseRecipe, rating: 4 });
  click(stars()[3]);
  expect(onRate).toHaveBeenCalledWith(7, 0);
});

// ---- notes, without entering edit mode ----

test('a recipe with no notes offers "+ Add note"', async () => {
  await render();
  expect(byText(notesSection(), 'button', '+ Add note')).toBeDefined();
  expect(notesTextarea()).toBeNull();
});

test('existing notes are shown with an Edit link', async () => {
  await render({}, { ...baseRecipe, notes: 'Use less salt.' });
  expect(notesSection().textContent).toContain('Use less salt.');
  expect(byText(notesSection(), 'button', 'Edit')).toBeDefined();
});

test('adding a note saves it without entering edit mode', async () => {
  const onSaveNotes = jest.fn().mockResolvedValue('Serve with gremolata');
  await render({ onSaveNotes });
  click(byText(notesSection(), 'button', '+ Add note'));
  type(notesTextarea(), 'Serve with gremolata');
  submit(notesSection().querySelector('form'));
  await flush();
  expect(onSaveNotes).toHaveBeenCalledWith(7, 'Serve with gremolata');
  expect(notesTextarea()).toBeNull(); // editor closed
  expect(view.container.querySelector('.recipe-detail')).toBeNull(); // never entered edit mode
});

test('editing starts from the current note', async () => {
  await render({}, { ...baseRecipe, notes: 'Original' });
  click(byText(notesSection(), 'button', 'Edit'));
  expect(notesTextarea().value).toBe('Original');
});

test('Cancel discards the draft and leaves the note unchanged', async () => {
  const onSaveNotes = jest.fn();
  await render({ onSaveNotes }, { ...baseRecipe, notes: 'Original' });
  click(byText(notesSection(), 'button', 'Edit'));
  type(notesTextarea(), 'Changed my mind');
  click(byText(notesSection(), 'button', 'Cancel'));
  expect(onSaveNotes).not.toHaveBeenCalled();
  expect(notesSection().textContent).toContain('Original');
});

test('a failed save shows the reason and keeps what was typed', async () => {
  const onSaveNotes = jest.fn().mockRejectedValue({ response: { status: 400, data: { error: 'Notes must be 10,000 characters or fewer' } } });
  await render({ onSaveNotes });
  click(byText(notesSection(), 'button', '+ Add note'));
  type(notesTextarea(), 'important tip');
  submit(notesSection().querySelector('form'));
  await flush();
  expect(notesSection().querySelector('[role="alert"]').textContent)
    .toBe("Couldn't save note: Notes must be 10,000 characters or fewer");
  expect(notesTextarea().value).toBe('important tip');
});

test("a saved note shows up in the edit form so a later Save doesn't revert it", async () => {
  const onSaveNotes = jest.fn().mockResolvedValue('Fresh note');
  await render({ onSaveNotes });
  click(byText(notesSection(), 'button', '+ Add note'));
  type(notesTextarea(), 'Fresh note');
  submit(notesSection().querySelector('form'));
  await flush();
  click(byText(view.container, 'button', 'Edit')); // the recipe-level Edit button
  expect(view.container.querySelector('textarea[name="notes"]').value).toBe('Fresh note');
});
