// An error whose message is safe to show the person using the app.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.name = 'HttpError';
  }
}

// Lets route handlers be plain async functions: a thrown error reaches the
// error handler in server.js instead of needing a try/catch in every route.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { HttpError, asyncHandler };
