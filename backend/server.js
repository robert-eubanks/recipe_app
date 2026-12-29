const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { createMailer } = require('./auth/mailer');
const { getConfig } = require('./auth/config');
const { loadUser, requireUser } = require('./auth/middleware');
const { createAuthRouter, createAdminRouter } = require('./auth/routes');
const { inviteFirstAdmin } = require('./auth/bootstrap');
const authService = require('./auth/service');
const db = require('./database');
const { HttpError } = require('./errors');
const { createRecipesRouter, MAX_PHOTO_MB } = require('./routes/recipes');
const { createCommentsRouter } = require('./routes/comments');
const { createCooksRouter } = require('./routes/cooks');
const { createShoppingRouter } = require('./routes/shopping');
const { createMenusRouter } = require('./routes/menus');
const { createCategoriesRouter } = require('./routes/categories');
const { createImportRouter, MAX_IMPORT_FILE_MB } = require('./routes/import');
const { createFamilyRouter } = require('./routes/family');

const app = express();
const PORT = process.env.PORT || 5001;
const config = getConfig();
const IS_PRODUCTION = config.isProduction;
const mailer = createMailer();
// Behind Fly's proxy: trust it so req.ip is the real client and req.secure reflects HTTPS.
if (IS_PRODUCTION) app.set('trust proxy', 1);

const UPLOADS_DIR = path.join(process.env.DATA_DIR || __dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
const FRONTEND_BUILD = path.join(__dirname, '../frontend/build');

// ---- Middleware ----
// In production the frontend is served from this same server, so CORS is only needed in dev.
if (!IS_PRODUCTION) app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// Baseline security headers. no-referrer keeps invite/reset tokens in link
// URLs from leaking to other sites; API responses are per-user, so never cached.
// The Content-Security-Policy lets the page load only its own scripts, styles
// and images, which limits what an injected script could do.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', CSP);
  if (IS_PRODUCTION) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// Health check (public). Touches the database so "healthy" means it can serve.
app.get('/api/health', async (req, res) => {
  try {
    await db.get('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

// ---- Accounts ----
// Sign-in, invitations and password reset are public; everything else under
// /api and /uploads requires a signed-in user.
app.use(['/api', '/uploads'], loadUser(db));
app.use('/api/auth', createAuthRouter({ db, mailer, config }));
app.use(['/api', '/uploads'], requireUser);
app.use('/api/admin', createAdminRouter({ db, mailer, config }));

// Photo filenames change whenever the photo does, so browsers can keep them.
// "private" because they are only for signed-in people.
app.use('/uploads', express.static(UPLOADS_DIR, {
  maxAge: '30d',
  immutable: true,
  setHeaders: (res) => res.setHeader('Cache-Control', 'private, max-age=2592000, immutable'),
}));

// Serve static files from frontend build (for production)
app.use(express.static(FRONTEND_BUILD));

// ---- API ----
const routerDeps = { db, uploadsDir: UPLOADS_DIR };
app.use('/api', createRecipesRouter(routerDeps));
app.use('/api', createCommentsRouter(routerDeps));
app.use('/api', createCooksRouter(routerDeps));
app.use('/api', createShoppingRouter(routerDeps));
app.use('/api', createMenusRouter(routerDeps));
app.use('/api', createCategoriesRouter(routerDeps));
app.use('/api', createImportRouter(routerDeps));
app.use('/api', createFamilyRouter(routerDeps));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Pages like /accept-invite, /reset-password and /recipe/12 are handled by the
// React app, so any other non-API GET gets index.html (production build only).
const FRONTEND_INDEX = path.join(FRONTEND_BUILD, 'index.html');
app.get(/^\/(?!api\/|uploads\/).*/, (req, res, next) => {
  res.sendFile(FRONTEND_INDEX, (err) => { if (err) next(); });
});

// Last-resort error handler: always answer with JSON (never an HTML stack
// trace). Messages written for people (HttpError and the upload limits) are
// passed on; anything unexpected is logged here and answered generically, so
// internals such as SQL errors never reach the browser.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const mb = req.path.startsWith('/api/import') ? MAX_IMPORT_FILE_MB : MAX_PHOTO_MB;
      const message = `That file is too large (the limit is ${mb} MB)`;
      return res.status(413).json({ error: message, errors: [message] });
    }
    return res.status(400).json({ error: `Upload problem: ${err.message}` });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request was too large' });
  console.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

// Expired sessions and used/expired invite and reset tokens are only dead
// weight; sweep them hourly.
function startCleanup() {
  const sweep = () => {
    const now = Date.now();
    db.run('DELETE FROM sessions WHERE expires_at < ?', [now]).catch(() => {});
    db.run('DELETE FROM user_tokens WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)', [now, now - 24 * 3600 * 1000]).catch(() => {});
  };
  sweep();
  setInterval(sweep, 3600 * 1000).unref();
}

function listen() {
  const server = app.listen(PORT, () => {
    console.log(`\n🍳 Recipe API server running on http://localhost:${PORT}`);
    console.log(`📁 Database: ${process.env.DATA_DIR || __dirname}/recipes.db`);
    console.log(`📧 Email: ${mailer.mode === 'smtp' ? 'SMTP' : 'not configured (printed to this console)'}\n`);
  });

  // Fly (and Ctrl+C) ask politely first: stop taking requests, let the ones in
  // flight finish, then close the database so nothing is cut off mid-write.
  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n${signal} received, shutting down...`);
    const force = setTimeout(() => process.exit(1), 10000);
    force.unref();
    server.close(async () => {
      try {
        await db.close();
      } catch (err) {
        console.error('Error closing database', err);
      }
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function startServer() {
  await db.ready;
  startCleanup();

  if ((await authService.countUsers(db)) === 0) {
    if (process.env.ADMIN_EMAIL) {
      const result = await inviteFirstAdmin({ db, mailer, config }, process.env.ADMIN_EMAIL);
      console.log(`\n👤 Created administrator invitation for ${process.env.ADMIN_EMAIL}${result.adopted ? ` (${result.adopted} existing recipes adopted)` : ''}`);
      console.log(`   Set up the account here: ${result.link}\n`);
    } else {
      console.log('\n👤 No accounts exist yet. Create the administrator with:\n     npm run create-admin -- you@example.com\n   (or set ADMIN_EMAIL and restart)\n');
    }
  }
  if (IS_PRODUCTION && !config.appUrlConfigured) {
    console.warn('⚠️  APP_URL is not set. Links in emails will point to ' + config.appUrl + '. Set APP_URL to your public address.');
  }
  if (IS_PRODUCTION && mailer.mode !== 'smtp') {
    console.warn('⚠️  SMTP is not configured: emails are not being sent. Admins are shown invite/reset links to pass along by hand.');
  }

  listen();
}

startServer().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
