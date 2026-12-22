const fs = require('fs');
const nodemailer = require('nodemailer');

// Sends email through SMTP when configured (SMTP_URL, or SMTP_HOST/PORT/USER/PASS).
// With no SMTP settings, emails are printed to the server console instead, so
// every flow can be tested locally. MAIL_OUTBOX_FILE appends each email as a
// JSON line (used by the automated tests).
function createMailer(env = process.env) {
  const from = env.MAIL_FROM || 'Second Helpings <no-reply@localhost>';
  const smtpConfigured = Boolean(env.SMTP_URL || env.SMTP_HOST);

  let transport = null;
  if (smtpConfigured) {
    transport = env.SMTP_URL
      ? nodemailer.createTransport(env.SMTP_URL)
      : nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: Number(env.SMTP_PORT) || 587,
          secure: env.SMTP_SECURE === 'true',
          auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        });
  }

  return {
    mode: smtpConfigured ? 'smtp' : env.MAIL_OUTBOX_FILE ? 'file' : 'console',
    // True only when a real mail server accepted the message.
    async send({ to, subject, text }) {
      if (env.MAIL_OUTBOX_FILE) {
        fs.appendFileSync(env.MAIL_OUTBOX_FILE, `${JSON.stringify({ to, subject, text })}\n`);
        return { delivered: false };
      }
      if (!transport) {
        console.log(`\n📧 (email not configured — printing instead)\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`);
        return { delivered: false };
      }
      try {
        await transport.sendMail({ from, to, subject, text });
        return { delivered: true };
      } catch (err) {
        console.error('Failed to send email:', err.message);
        return { delivered: false, error: err.message };
      }
    },
  };
}

module.exports = { createMailer };
