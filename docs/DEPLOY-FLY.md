# Deploying to Fly.io: checklist

Work through this top to bottom. Each step says what to check before moving on.
Commands marked **you** involve your accounts, card or passwords, so you run
them yourself. If a command's flags have changed, `fly <command> --help` is the
authority; the Fly docs live at <https://fly.io/docs/>.

**What you're building:** one small always-on machine running the app in a
container, with a volume mounted at `/data` that holds the database and photos.
SQLite means **exactly one machine, one region, one volume**. Do not scale it out.

---

## 0. Decide first

- [ ] **App name** (globally unique, lowercase, dashes ok), e.g. `robert-recipes`. Your address will be `https://<name>.fly.dev`.
- [ ] **Region** near you (`fly platform regions` lists codes; `iad` = Virginia).
- [ ] **How invitation emails get sent.** Pick one:
  - **Gmail app password** (quickest for a family app; needs 2-Step Verification on the Google account, then an app password from <https://myaccount.google.com/apppasswords>).
  - A transactional provider (Resend, Brevo, Mailgun, SES): better deliverability, more setup.
  - **Nothing yet**: it works; the Manage people page then shows each link for you to send by hand.
- [ ] **Cost** is acceptable. At the time of writing, Fly lists a shared-cpu-1x 256 MB machine at about $2.19/month, a new account gets $1 of credit without a card, and an extra $5/month of usage is free once a card is added ([Fly pricing](https://fly.io/docs/about/pricing/)). This app uses 512 MB (see `fly.toml`) plus a small volume, so check the current price for that size. Confirm on the pricing page before you start; I didn't verify the volume price.

## 1. Before you touch Fly (on your laptop)

- [ ] On `main` with a clean tree: `git status` shows nothing, and `git pull` is up to date.
- [ ] Tests pass: `(cd backend && npm test)` and `(cd frontend && npm test)`.
- [ ] The container builds and runs locally: `docker build -t recipe-app .`
- [ ] Docker/Colima is running (only needed for the local check; Fly builds remotely).

## 2. Create the Fly account and install the tool (you)

- [ ] `brew install flyctl`
- [ ] `fly auth signup` (or `fly auth login` if you have an account). Enter your password and card **in the browser**, not to me.
- [ ] `fly version` prints a version.

## 3. Create the app and the volume

- [ ] Edit `fly.toml`: set `app = "<your-name>"`, `primary_region`, and `APP_URL = "https://<your-name>.fly.dev"`.
- [ ] `fly apps create <your-name>`
- [ ] `fly volumes create recipe_data --region <region> --size 3`
  - The region **must match** `primary_region`. 3 GB holds a very large collection (your 252 recipes with photos use about 16 MB). Volumes can grow later but not shrink.
  - Fly warns that a single volume has no redundancy; that's expected. Backups are step 9.
- [ ] `fly volumes list` shows `recipe_data` in the right region.

## 4. Set secrets

Secrets are encrypted and never committed. (`APP_URL` is not secret and lives in `fly.toml`.)

- [ ] `fly secrets set MAIL_FROM="Recipes <you@gmail.com>"`. For Gmail the address must be the account you're sending from.
- [ ] Email, **Gmail**: `fly secrets set SMTP_URL="smtps://you%40gmail.com:YOUR_APP_PASSWORD@smtp.gmail.com:465"`
  - `@` in the username must be written `%40`. Use the 16-character app password with no spaces. Other providers give you an SMTP URL or host/user/password; see the README's Email table for `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`.
  - Skipping email for now is fine; skip these two lines.
- [ ] `fly secrets list` shows the names (never the values).

## 5. First deploy

- [ ] `fly deploy --ha=false`  (`--ha=false` = a single machine, which SQLite requires)
- [ ] `fly status` shows **one** machine, state `started`, with the check passing.
- [ ] `fly logs` shows `Recipe API server running` and the line `📧 Email: SMTP` (or "not configured" if you skipped email). No errors.
- [ ] `https://<your-name>.fly.dev` loads and shows the sign-in page. `http://` redirects to `https://`.

If it fails, see Troubleshooting at the end.

## 6. Move your data onto the server

The server has an empty database right now. You'll replace it with your real one,
which already contains your admin account, recipes, ratings, comments and photos.

On your laptop:

- [ ] `./scripts/export-for-deploy.sh`. It makes a consistent copy of your database (safe while the app is running) and a photo archive in a new `deploy-export/<timestamp>/` folder, and deletes nothing. Check its summary: integrity check says `ok`, the recipe and photo counts look right, and the account list is what you expect. **Any test accounts you created while trying things will be copied too**; you can disable them later in Manage people.

Upload (replace `<timestamp>`):

- [ ] `fly ssh sftp shell`, then at the `>>` prompt:
  ```
  put deploy-export/<timestamp>/recipes.db /data/recipes.db.import
  put deploy-export/<timestamp>/uploads.tgz /data/uploads.tgz
  ```
  then `exit`.
- [ ] Put the files in place and restart so the app opens the new database:
  ```
  fly ssh console -C "sh -c 'cd /data && mv recipes.db.import recipes.db && rm -f recipes.db-wal recipes.db-shm recipes.db-journal && tar xzf uploads.tgz && rm uploads.tgz && ls /data'"
  fly apps restart <your-name>
  ```
- [ ] `fly logs`: the app started again and did **not** print "No accounts exist yet".

## 7. Check it works

- [ ] Open `https://<your-name>.fly.dev` and **sign in with the username/email and password you already use locally**.
- [ ] Your 252 recipes are there, photos load, your ratings and comments show.
- [ ] Account menu → **Manage people** → invite a second email address (yours or a family member's). It should say **"Invitation emailed to …"**. If it instead shows a link, email isn't working; see Troubleshooting.
- [ ] Open that email's link in a private window, choose a username and password, and confirm: they can see everything, cannot edit or delete your recipes, can add a recipe, rate and comment.
- [ ] "Forgot password?" from the sign-in page delivers a reset email, and the link works.
- [ ] Add a recipe with a photo (try an iPhone HEIC if you have one), restart with `fly apps restart <your-name>`, and confirm the recipe and photo are still there. This proves the volume is persisting.

## 8. Tidy up

- [ ] In Manage people, disable or remove any test accounts that came across in step 6.
- [ ] `fly secrets list` should **not** contain `ADMIN_EMAIL` (you don't need it; your account came with the database).
- [ ] Delete the local export: it contains password hashes and all your data. `deploy-export/` is git-ignored, but delete it when done.
- [ ] Invite your family from Manage people.

## 9. Backups (do this before you rely on it)

Fly takes automatic daily snapshots of volumes, kept for a few days. Confirm what you have with `fly volumes snapshots list recipe_data`. That's a safety net, not a plan: they expire, and they live on Fly. Keep your own copy too.

**Database** (small, takes seconds), from your laptop:

- [ ] `fly ssh console -C "sh -c 'cd /app/backend && node backup.js'"`: makes a consistent copy in `/data/backups/` (keeps the newest 7).
- [ ] `fly ssh sftp shell`, then `get /data/backups/<file>.db backup-<date>.db` to bring it home. Store it somewhere that isn't just this laptop.

**Photos**, occasionally:

- [ ] `fly ssh console -C "tar czf /data/photos-backup.tgz -C /data uploads"`, then in `fly ssh sftp shell`: `get /data/photos-backup.tgz`, then `fly ssh console -C "rm /data/photos-backup.tgz"`.

Suggested rhythm: database weekly, photos monthly, and **always** before deploying an update that changes the schema.

**Restoring** is step 6 in reverse: upload the backup as `/data/recipes.db.import`, move it into place, restart.

## 10. Updating the app later

- [ ] Run the tests, merge to `main`.
- [ ] Take a database backup first (step 9).
- [ ] `fly deploy --ha=false`
- [ ] Check `fly logs`, then sign in and click around.
- Database changes are applied automatically at startup. They add things and don't remove them, but they can't be undone by redeploying an older version. That's why you back up first.
- To go back to a previous version of the *code*: `fly releases`, then `fly deploy --image <earlier image>`.

## 11. Everyday commands

| Task | Command |
|---|---|
| Is it up? | `fly status` |
| Watch logs | `fly logs` |
| Restart | `fly apps restart <name>` |
| Shell on the server | `fly ssh console` |
| See / change secrets | `fly secrets list` / `fly secrets set NAME=value` (setting one restarts the app) |
| More memory | `fly scale memory 1024` |
| Locked out (no email) | `fly ssh console -C "sh -c 'cd /app/backend && node create-admin.js --reset-link you@example.com'"` prints a one-time reset link, valid 1 hour |

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Deploy succeeds but the site returns 502 or the check fails | The app must listen on 8080: `internal_port = 8080` in `fly.toml`. Read `fly logs`. |
| `fly status` shows **two** machines | SQLite needs one. `fly machines list`, destroy the extra, and always deploy with `--ha=false`. |
| Recipes vanish after a restart | The volume isn't mounted at `/data`. Check `[[mounts]]` in `fly.toml` and that the volume is in `primary_region`. |
| Manage people shows a link instead of "emailed" | SMTP is missing or failing. `fly logs` shows `Failed to send email: …`. Check `SMTP_URL` (encode `@` as `%40`), the app password, and that `MAIL_FROM` matches the sending account. |
| Links in emails say `localhost` | `APP_URL` in `fly.toml` is wrong or unset, then `fly deploy`. |
| Emails land in spam | Normal for Gmail-to-Gmail first contact; ask recipients to mark "not spam". A transactional provider with your own domain (SPF/DKIM) fixes it properly. |
| Photo upload fails or the app restarts when uploading a big photo | Out of memory. Check `fly logs`; `fly scale memory 1024`. |
| "Too many attempts" on sign-in | A rate limit (10 wrong tries per account / 20 per address, 15 minutes). Wait, or restart the app to clear it. |
| Signed out unexpectedly | Changing your password, or an admin disabling your account, ends sessions by design. |
| Can't sign in at all | Use the `--reset-link` command in the table above. |

## Tearing it down (only if you mean it)

`fly apps destroy <name>` removes the app. **The volume and all data go with it.** Take a backup (step 9) first.
