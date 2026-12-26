# Recipe Database Web Application

A modern database-backed recipe management application built with Node.js/Express backend and React frontend.

## Project Structure

```
recipe-app/
├── backend/                 # Node.js + Express API server
│   ├── package.json        # Backend dependencies
│   ├── server.js           # Main Express server
│   └── database.js         # SQLite database setup
├── frontend/               # React application
│   ├── package.json        # Frontend dependencies
│   ├── public/
│   │   └── index.html
│   └── src/
│       ├── App.js          # Main app component
│       ├── App.css         # App styling
│       ├── index.js        # React entry point
│       ├── index.css       # Global styles
│       └── components/     # React components
│           ├── RecipeList.js
│           ├── RecipeDetail.js
│           ├── RecipeForm.js
│           └── SearchBar.js
└── README.md              # This file
```

## Tech Stack

- **Backend**: Node.js + Express
- **Database**: SQLite (file-based, zero setup)
- **Frontend**: React 18
- **API**: RESTful with CORS support
- **Styling**: CSS3

## Features

- ✅ Browse all recipes
- ✅ Add new recipes with ingredients, instructions, and metadata
- ✅ Edit existing recipes
- ✅ Delete recipes
- ✅ Search recipes by name or ingredient
- ✅ Filter by category
- ✅ Categorize recipes
- ✅ Track cooking times and servings
- ✅ Store recipe URLs and source information

## Installation

### Prerequisites

- Node.js 24 (see `.nvmrc`) and npm 12

### Setup

1. **Install backend dependencies**:
```bash
cd recipe-app/backend
npm install
```

2. **Install frontend dependencies**:
```bash
cd ../frontend
npm install
```

## Running the Application

### Development Mode (Two Terminals)

**Terminal 1 - Start Backend Server**:
```bash
cd recipe-app/backend
npm run dev
# Server will run on http://localhost:5000
```

**Terminal 2 - Start Frontend Server**:
```bash
cd recipe-app/frontend
npm start
# App will open on http://localhost:3000
```

### Or Using One Command (from root directory)

If you want to run both simultaneously:
```bash
# Terminal 1
cd backend && npm run dev

# Terminal 2 (in another terminal)
cd frontend && npm start
```

## API Endpoints

### Recipes
- `GET /api/recipes` - Get all recipes
- `GET /api/recipes/:id` - Get single recipe
- `POST /api/recipes` - Create new recipe
- `PUT /api/recipes/:id` - Update recipe
- `DELETE /api/recipes/:id` - Delete recipe

### Categories
- `GET /api/categories` - Get all categories
- `POST /api/categories` - Create new category

### Search
- `GET /api/search?q=term&category=id` - Search recipes

### Health
- `GET /api/health` - Health check

## Database

The application uses **SQLite** with the following schema:

### Tables

**categories**
- id (PK)
- name (TEXT, UNIQUE)
- created_at (DATETIME)

**recipes**
- id (PK)
- title (TEXT)
- source_file (TEXT)
- category_id (FK)
- servings (TEXT)
- prep_time (TEXT)
- cook_time (TEXT)
- total_time (TEXT)
- notes (TEXT)
- url (TEXT)
- created_at (DATETIME)
- updated_at (DATETIME)

**ingredients**
- id (PK)
- recipe_id (FK)
- text (TEXT)
- order_num (INTEGER)
- created_at (DATETIME)

**instructions**
- id (PK)
- recipe_id (FK)
- text (TEXT)
- order_num (INTEGER)
- created_at (DATETIME)

The database file (`recipes.db`) is automatically created in the backend directory on first run.

## Development

### Adding a New Component

1. Create file in `frontend/src/components/`
2. Import and use in `App.js`
3. Restart frontend server

### Modifying the API

1. Edit `backend/server.js`
2. Add route handlers as needed
3. The backend restarts by itself when a file changes (`npm run dev` uses `node --watch`)

### Database Schema Changes

1. Edit `backend/database.js` initialization
2. Delete `recipes.db` to reset
3. Restart server to recreate with new schema

## Importing Your Recipe Data

You can import your existing recipe collection from your `recipes_final_merged.json` file:

1. Create a script in `backend/` to migrate your JSON data
2. Use the API endpoints to create recipes programmatically
3. Or manually add recipes through the web interface

Example migration script coming soon.

## Production Build

### Build React App
```bash
cd frontend
npm run build
```

The built app will be in `frontend/build/` and the backend will serve it automatically.

### Build for Deployment
```bash
cd backend
npm install --production
NODE_ENV=production node server.js
```

## Configuration

### Change Port
Edit `backend/server.js`:
```javascript
const PORT = process.env.PORT || 5000; // Change 5000
```

### Database Location
The database is stored at `backend/recipes.db`. To change:
Edit `backend/database.js`:
```javascript
const DB_PATH = path.join(__dirname, 'recipes.db'); // Change path
```

## Troubleshooting

### Port Already in Use
If port 3000 or 5000 is already in use:
```bash
# Kill process on port 5000
lsof -ti:5000 | xargs kill -9

# Kill process on port 3000
lsof -ti:3000 | xargs kill -9
```

### Database Errors
If you get database errors, delete the database and let it recreate:
```bash
cd backend
rm recipes.db
npm run dev
```

### CORS Issues
Frontend is configured to proxy to `localhost:5000`. Make sure backend is running.

## Next Steps

1. ✅ Install dependencies
2. ✅ Run backend and frontend
3. 📝 Add your recipes through the UI
4. 🔍 Try searching and filtering
5. 📚 Build additional features

## Future Enhancements

- [ ] **Change the web address**: the app is now called Second Helpings, but it still lives at
  `eatme.fly.dev`. Point a domain at the Fly app, set `APP_URL` in `fly.toml` to it (email links
  use it), and check the sender name in the `MAIL_FROM` setting on Fly.
- [ ] **Groups or cookbooks**: share recipes beyond the family.
- [ ] **Export to PDF**: for now, print a recipe and choose "Save as PDF".

## License

MIT

---

Built with ❤️ for recipe management

## Accounts

Everyone has their own account. There is no public sign-up: an **administrator
invites people by email**, and each person chooses their own username and
password from the link they receive. Sign in with either your email or your
username.

### First-time setup

Create the administrator account (this is you). It prints a one-time link where
you choose your username and password, and adopts every recipe that existed
before accounts (along with their old rating and notes):

```sh
npm run create-admin -- you@example.com
```

On a server, you can set `ADMIN_EMAIL=you@example.com` instead and the invitation
is created on first start (check the server log for the link). No password ever
goes through an environment variable or a terminal.

Locked out and email isn't working? Print a one-time reset link (valid 1 hour):

```sh
npm run create-admin -- --reset-link you@example.com
```

### Who can do what

| | Regular user | Admin |
|---|---|---|
| View every recipe | yes | yes |
| Add recipes, rate, comment, log a cook, add categories | yes | yes |
| Edit or delete recipes | only their own | any |
| Edit a comment | only their own | only their own |
| Delete a comment | only their own | any |
| Invite people, promote/demote, disable accounts, send reset links | no | yes |

Ratings are one per person per recipe; everyone sees the average. Notes are a
shared, cumulative thread of comments rather than a single field. Admins manage
people from **account menu → Manage people**.

### Email

Invitations and password resets are emailed. Set these on the server (any SMTP
provider works: Gmail app password, Resend, SES, Mailgun, ...):

| Variable | Meaning |
|---|---|
| `APP_URL` | Your public address, e.g. `https://recipes.example.com`. Used for links in emails (never taken from the request). |
| `SMTP_URL` | e.g. `smtps://user:password@smtp.example.com:465`; or use the next four instead |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Individual SMTP settings (`SMTP_SECURE=true` for port 465) |
| `MAIL_FROM` | Sender, e.g. `Recipes <no-reply@example.com>` |

With no SMTP settings, emails are printed to the server console, and the Manage
people page shows each invite or reset link so you can send it yourself. That
makes local development work with no email setup.

### Security notes

- Passwords are hashed with scrypt; 10-128 characters, common passwords refused.
- Sessions are revocable server-side. Resetting or changing a password signs out
  other devices; disabling someone signs them out immediately.
- Invite links last 7 days and reset links 1 hour; both are single-use, and only
  a hash of each is stored.
- Sign-in, forgot-password and link checks are rate limited. Messages never reveal
  whether an email or username has an account.
- Run it behind HTTPS in production (Fly provides this); the session cookie is
  marked `Secure` automatically.
- Before accounts were first enabled, the database was copied to
  `recipes.db.bak-pre-accounts` next to it.
- Importing from a web address (and attaching a photo from one) only reaches public
  sites: addresses on this machine or a private network are refused, every redirect
  is re-checked, and the connection goes to the address that was checked. Pages and
  images are size-limited.
- Saving a recipe is all-or-nothing (a failure never leaves half a recipe), and
  input is validated with plain-language errors. Unexpected server errors are logged
  on the server and shown to people only as a generic message.
- The server sends a Content-Security-Policy, HSTS (in production) and other
  security headers. The Docker container runs as an unprivileged user.
- The database runs in WAL mode and carries a schema version. Changes to the
  database structure are numbered steps in `backend/migrations.js`; add a new step
  rather than editing an old one. Before applying a step to an existing database
  the server copies it to `recipes.db.bak-pre-migration-vN`.

## iPhone and iPad app

`ios/SecondHelpings.xcodeproj` is a SwiftUI app (iOS 18 or later) for reading recipes: sign in, browse, search, filter and Start cooking. It uses the same API and accounts as the website, and keeps the last download on the device so it works offline. Adding and editing stay on the website.

- **Run it:** open the project in Xcode, choose a simulator or your device, and press Run. It connects to the live site.
- **Use a local server instead:** in Product > Scheme > Edit Scheme > Run > Arguments, tick `-serverURL http://localhost:5000` (simulator, debug builds only).
- **Test it:** press Command-U in Xcode. CI does not build the app.
- **New files** added to the `ios/SecondHelpings` folder appear in the project automatically.

## Development notes

- The frontend uses Vite (not Create React App). `npm start` in `frontend/` runs the
  dev server on port 3000 and proxies `/api` and `/uploads` to the backend.
  `npm test` runs the tests once (`npm run test:watch` to keep them running).
- Every screen has its own address (`/recipe/12`, `/category/3`, `/search?q=soup`,
  `/people` ...), so the browser's Back button works and a recipe link can be shared.
  The server answers any of these with the app.
- Backend code is split into `routes/` (recipes, comments, cooks, categories,
  import), `recipe-service.js` (queries and validation) and `permissions.js`.
  Writes that touch several tables use `db.transaction(...)`.
- Continuous integration (`.github/workflows/ci.yml`) runs both test suites and the
  production build on every push and pull request.
- `backend/package.json` overrides `tar` to 8.x, because `sqlite3` still asks for 7.x,
  which has unpatched security advisories. This is safe as long as `sqlite3` installs
  from its prebuilt binary, which it does on macOS and on Linux (Intel and ARM). If
  it ever has to build from source (offline, or an unusual platform), its build
  script expects tar 7 and can fail on macOS; remove the override for that install.
  Drop the override once a `sqlite3` release accepts tar 8.

## Docker

The `Dockerfile` builds the frontend and serves everything from one container
on port 8080. The SQLite database and uploaded photos live in `/data`, so mount
a persistent volume there:

```sh
docker build -t recipe-app .
docker run -p 8080:8080 -v recipe-data:/data \
  -e APP_URL=http://localhost:8080 -e ADMIN_EMAIL=you@example.com recipe-app
```

## Deploying

See [docs/DEPLOY-FLY.md](docs/DEPLOY-FLY.md) for a step-by-step Fly.io checklist, including moving your
existing data to the server and taking backups.
