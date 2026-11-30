// Links in emails are built from APP_URL, never from the request's Host
// header, which an attacker can set to hijack password-reset links.
function getConfig(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  const port = env.PORT || 5001;
  const fallback = isProduction ? `http://localhost:${port}` : 'http://localhost:3000';
  return { isProduction, appUrl: (env.APP_URL || fallback).replace(/\/+$/, ''), appUrlConfigured: Boolean(env.APP_URL) };
}

module.exports = { getConfig };
