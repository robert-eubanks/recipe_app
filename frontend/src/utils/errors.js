// Turns a failed axios call into a message that says what failed and why,
// e.g. "Couldn't update recipe: That file is too large (the limit is 25 MB)".
// Prefers the server's own explanation, and falls back to something useful
// when the server sent none (offline, crashed, non-JSON response).
export function describeError(err, action) {
  const data = err?.response?.data;
  const status = err?.response?.status;
  let reason;

  if (typeof data?.error === 'string' && data.error) {
    reason = data.error;
  } else if (Array.isArray(data?.errors) && data.errors.length > 0) {
    reason = data.errors.join('; ');
  } else if (!err?.response) {
    reason = "couldn't reach the server. Check your connection and try again";
  } else if (status === 413) {
    reason = 'the file or request was too large';
  } else if (status >= 500) {
    reason = `the server hit a problem (HTTP ${status})`;
  } else {
    reason = `unexpected response (HTTP ${status})`;
  }
  return `${action}: ${reason}`;
}

// For forms where the server's message is already written for the user
// ("Incorrect email/username or password"), so no "Couldn't X:" prefix is wanted.
export function serverMessage(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data;
  if (typeof data?.error === 'string' && data.error) return data.error;
  if (!err?.response) return "Couldn't reach the server. Check your connection and try again.";
  return fallback;
}
