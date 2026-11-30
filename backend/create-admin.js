// Account setup and recovery from the command line.
//
//   node create-admin.js you@example.com
//       First-time setup: creates the administrator as a pending invitation,
//       adopts any recipes that existed before accounts, and prints (and
//       emails, if SMTP is set up) a one-time link where you choose your
//       username and password. Only works while no accounts exist.
//
//   node create-admin.js --reset-link you@example.com
//       Prints a one-time password-reset link (valid 1 hour) for an existing
//       account. Use it if you're locked out and email isn't working.
const db = require('./database');
const { createMailer } = require('./auth/mailer');
const { inviteFirstAdmin, resetLinkFor } = require('./auth/bootstrap');
const { getConfig } = require('./auth/config');

async function main() {
  const args = process.argv.slice(2);
  const resetMode = args[0] === '--reset-link';
  const email = resetMode ? args[1] : args[0];
  if (!email) {
    console.error('Usage:\n  node create-admin.js you@example.com\n  node create-admin.js --reset-link you@example.com');
    process.exit(1);
  }

  await db.ready;
  const ctx = { db, mailer: createMailer(), config: getConfig() };

  if (resetMode) {
    console.log(`\nOne-time reset link (valid for 1 hour):\n\n${await resetLinkFor(ctx, email)}\n`);
    return;
  }

  const result = await inviteFirstAdmin(ctx, email);
  if (!result) {
    console.error('Accounts already exist. Add people from the Admin page in the app, or use --reset-link to recover an account.');
    process.exit(1);
  }
  console.log(`\nAdministrator invitation created for ${email}.`);
  if (result.adopted) console.log(`${result.adopted} existing recipe(s) now belong to this account.`);
  console.log(`\nOpen this link to choose your username and password (valid 7 days):\n\n${result.link}\n`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
