const svc = require('./service');

const link = (config, path, token) => `${config.appUrl}${path}?token=${encodeURIComponent(token)}`;

// Creates the very first admin as a pending invitation (so no password ever
// passes through an environment variable or a terminal) and adopts all
// pre-accounts recipes. Returns { link, delivered }, or null if accounts exist.
async function inviteFirstAdmin({ db, mailer, config }, rawEmail) {
  if ((await svc.countUsers(db)) > 0) return null;
  const email = svc.normalizeEmail(rawEmail);
  const emailError = svc.validateEmail(email);
  if (emailError) throw new Error(`${emailError}: "${rawEmail}"`);

  const id = await svc.createInvitedUser(db, { email, role: 'admin' });
  const adopted = await svc.adoptLegacyData(db, id);
  const token = await svc.issueToken(db, id, 'invite', svc.INVITE_MS);
  const url = link(config, '/accept-invite', token);
  const sent = await mailer.send({
    to: email,
    subject: 'Set up your Second Helpings administrator account',
    text: `Use this link to choose your username and password. It works once and expires in 7 days:\n\n${url}\n`,
  });
  return { link: url, delivered: sent.delivered, adopted };
}

// Recovery for a locked-out admin (or anyone): prints a one-time reset link for an active account.
async function resetLinkFor({ db, config }, rawEmail) {
  const user = await db.get('SELECT * FROM users WHERE email = ?', [svc.normalizeEmail(rawEmail)]);
  if (!user) throw new Error(`No account with email ${rawEmail}`);
  if (user.status !== 'active') throw new Error(`That account is ${user.status}; only active accounts can be reset`);
  const token = await svc.issueToken(db, user.id, 'reset', svc.RESET_MS);
  return link(config, '/reset-password', token);
}

module.exports = { inviteFirstAdmin, resetLinkFor };
