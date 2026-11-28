import { describeError } from './errors';

const failure = (status, data) => ({ response: { status, data } });

test('uses the error message the server sent', () => {
  expect(describeError(failure(400, { error: "Couldn't read that file as an image" }), "Couldn't save photo"))
    .toBe("Couldn't save photo: Couldn't read that file as an image");
});

test('joins an errors array (import endpoints)', () => {
  expect(describeError(failure(500, { errors: ['bad one', 'bad two'] }), 'Import failed'))
    .toBe('Import failed: bad one; bad two');
});

test('explains a network failure when there was no response', () => {
  expect(describeError(new Error('Network Error'), 'Search failed')).toMatch(/^Search failed: couldn't reach the server/);
});

test('falls back to the status when the body is not JSON', () => {
  expect(describeError(failure(500, '<html>oops</html>'), 'Save failed')).toBe('Save failed: the server hit a problem (HTTP 500)');
  expect(describeError(failure(413, ''), 'Upload failed')).toBe('Upload failed: the file or request was too large');
  expect(describeError(failure(404, undefined), 'Load failed')).toBe('Load failed: unexpected response (HTTP 404)');
});
