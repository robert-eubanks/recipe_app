const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const sqlite3 = require('sqlite3');

const BACKEND_DIR = path.join(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

// Starts the real server in a subprocess with its own temp data directory.
// Emails are written to an outbox file instead of being sent.
async function startServer({ env = {}, dataDir } = {}) {
  dataDir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'recipe-test-'));
  const port = await freePort();
  const outbox = path.join(dataDir, 'outbox.jsonl');
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      DATA_DIR: dataDir,
      MAIL_OUTBOX_FILE: outbox,
      APP_URL: 'http://app.test',
      SMTP_URL: '',
      SMTP_HOST: '',
      ADMIN_EMAIL: '',
      ...env,
    },
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${log}`)), 20000);
    const poll = setInterval(() => {
      if (log.includes('Recipe API server running')) { clearInterval(poll); clearTimeout(timer); resolve(); }
    }, 50);
    proc.on('exit', (code) => { clearInterval(poll); clearTimeout(timer); reject(new Error(`server exited (${code}):\n${log}`)); });
  });

  const mails = () => (fs.existsSync(outbox) ? fs.readFileSync(outbox, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    base: `http://127.0.0.1:${port}`,
    dataDir,
    proc,
    log: () => log,
    mails,
    mailsTo: (email) => mails().filter((m) => m.to === email),
    // Pulls the token out of the newest email to this address.
    tokenFor(email) {
      const mail = mails().filter((m) => m.to === email).pop();
      const match = mail && mail.text.match(/token=([A-Za-z0-9_-]+)/);
      return match ? match[1] : null;
    },
    // Reset emails are sent after the response, so wait for the Nth one to arrive.
    async waitForMails(email, count = 1, timeoutMs = 5000) {
      const start = Date.now();
      while (mails().filter((m) => m.to === email).length < count) {
        if (Date.now() - start > timeoutMs) throw new Error(`no email #${count} to ${email}`);
        await new Promise((r) => setTimeout(r, 25));
      }
    },
    // Direct access to the server's database, for setting up or inspecting state.
    sql(query, params = []) {
      return new Promise((resolve, reject) => {
        const conn = new sqlite3.Database(path.join(dataDir, 'recipes.db'));
        conn.all(query, params, (err, rows) => {
          conn.close();
          if (err) reject(err); else resolve(rows);
        });
      });
    },
    close: () => new Promise((resolve) => { proc.once('exit', resolve); proc.kill(); }),
  };
}

// A tiny HTTP client that keeps its own cookie, like one browser.
function createClient(base) {
  let cookie = '';
  async function request(method, url, body) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) {
      const pair = set.split(';')[0];
      cookie = pair.endsWith('=') ? '' : pair;
    }
    let data = null;
    try { data = await res.json(); } catch { /* not json */ }
    return { status: res.status, body: data, headers: res.headers };
  }
  return {
    get: (u) => request('GET', u),
    post: (u, b = {}) => request('POST', u, b),
    put: (u, b = {}) => request('PUT', u, b),
    patch: (u, b = {}) => request('PATCH', u, b),
    delete: (u) => request('DELETE', u),
    // A raw multipart upload with the same cookie.
    async upload(url, field, filePath, mime) {
      const fd = new FormData();
      fd.append(field, new Blob([fs.readFileSync(filePath)], { type: mime }), path.basename(filePath));
      const res = await fetch(base + url, { method: 'POST', headers: cookie ? { Cookie: cookie } : {}, body: fd });
      let data = null;
      try { data = await res.json(); } catch { /* not json */ }
      return { status: res.status, body: data };
    },
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
  };
}

module.exports = { startServer, createClient, BACKEND_DIR };
