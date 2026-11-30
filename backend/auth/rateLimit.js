// Small in-memory limiter: at most `max` recorded failures per key within
// `windowMs`. Resets when the server restarts, which is fine at this scale.
function createLimiter({ max, windowMs, now = Date.now }) {
  const entries = new Map(); // key -> { count, resetAt }

  function live(key) {
    const entry = entries.get(key);
    if (entry && entry.resetAt <= now()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    isBlocked: (key) => (live(key)?.count || 0) >= max,
    record(key) {
      const entry = live(key);
      if (entry) entry.count += 1;
      else entries.set(key, { count: 1, resetAt: now() + windowMs });
    },
    clear: (key) => entries.delete(key),
  };
}

module.exports = { createLimiter };
