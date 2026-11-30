const { test } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { safeGet, isPrivateOrLocalHost, isBlockedAddress, BlockedUrlError } = require('./safe-fetch');

test('URL text that points at this machine or a private network is refused', () => {
  const refused = [
    'http://localhost/', 'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0x7f.0.0.1/',
    'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[fd00::1]/', 'http://[fe80::1]/',
    'http://10.1.2.3/', 'http://172.16.0.1/', 'http://192.168.1.1/', 'http://100.64.0.1/', 'http://169.254.169.254/',
    'http://metadata.google.internal/', 'http://app.internal/', 'http://printer.local/', 'http://intranet/',
    'file:///etc/passwd', 'ftp://example.com/', 'http://user:pw@example.com/', 'http://example.com:8080/', 'not a url',
  ];
  for (const url of refused) assert.strictEqual(isPrivateOrLocalHost(url), true, `${url} should be refused`);
});

test('ordinary public sites are allowed, including names that merely start with fc or fd', () => {
  for (const url of ['https://example.com/recipe', 'http://example.com:80/', 'https://fcbarcelona.com/', 'https://fdic.gov/', 'https://8.8.8.8/']) {
    assert.strictEqual(isPrivateOrLocalHost(url), false, `${url} should be allowed`);
  }
});

test('isBlockedAddress covers IPv4, IPv6 and IPv4-mapped IPv6', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '::1', '::ffff:10.0.0.1', 'fd12::1', '169.254.169.254']) assert.strictEqual(isBlockedAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.strictEqual(isBlockedAddress(ip), false, ip);
});

test('safeGet refuses a name that resolves to loopback, without making a request', async () => {
  let hit = false;
  const server = http.createServer((req, res) => { hit = true; res.end('secret'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    // "localtest.me" style names resolve to 127.0.0.1; use a literal here because tests can't rely on DNS.
    await assert.rejects(safeGet(`http://127.0.0.1:${port}/`), BlockedUrlError);
    await assert.rejects(safeGet(`http://localhost:${port}/`), BlockedUrlError);
    assert.strictEqual(hit, false);
  } finally {
    server.close();
  }
});
