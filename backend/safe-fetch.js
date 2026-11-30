const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');

// Fetching a user-supplied URL from the server is an SSRF risk: without care it
// can be pointed at this machine, the cloud metadata service or the private
// network. Defenses here:
//   * every address a hostname resolves to is checked, and the connection is
//     made to exactly that checked address (no second lookup to race against);
//   * redirects are followed by hand so each hop is checked again;
//   * only ports 80 and 443, only http(s);
//   * the response size is capped after decompression, and the total time too.

const BLOCKED = new net.BlockList();
for (const [net4, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) BLOCKED.addSubnet(net4, prefix, 'ipv4');
for (const [net6, prefix] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) BLOCKED.addSubnet(net6, prefix, 'ipv6');

// Expands an IPv6 text address to its 16 bytes (null if malformed).
function ipv6Bytes(address) {
  let text = address.split('%')[0].toLowerCase();
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const o = dotted[2].split('.').map(Number);
    if (o.some((n) => n > 255)) return null;
    text = dotted[1] + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  const bytes = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 255);
  }
  return bytes;
}

function isBlockedAddress(address) {
  const family = net.isIP(address);
  if (!family) return true;
  if (family === 4) return BLOCKED.check(address, 'ipv4');
  const bytes = ipv6Bytes(address);
  if (!bytes) return true;
  // IPv4-mapped (::ffff:a.b.c.d) and the old IPv4-compatible form (::a.b.c.d):
  // judge them by the IPv4 address they carry.
  const leadingZeros = bytes.slice(0, 10).every((b) => b === 0);
  if (leadingZeros && bytes[10] === 0xff && bytes[11] === 0xff) return BLOCKED.check(bytes.slice(12).join('.'), 'ipv4');
  if (leadingZeros && bytes[10] === 0 && bytes[11] === 0) return true;
  return BLOCKED.check(address, 'ipv6');
}

const stripBrackets = (host) => host.replace(/^\[|\]$/g, '');
const INTERNAL_NAME = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;

// Quick, synchronous screening of the URL text itself. This is not sufficient on
// its own (a public-looking name can resolve to a private address), which is why
// safeGet also checks the resolved addresses.
function isPrivateOrLocalHost(urlString) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return true;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
  if (parsed.username || parsed.password) return true;
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  if (port !== '80' && port !== '443') return true;

  const host = stripBrackets(parsed.hostname.toLowerCase());
  if (net.isIP(host)) return isBlockedAddress(host);
  if (!host.includes('.') || INTERNAL_NAME.test(host)) return true; // "intranet", "localhost", "x.internal"
  return false;
}

class BlockedUrlError extends Error {
  constructor(message = 'That URL is not allowed') {
    super(message);
    this.name = 'BlockedUrlError';
  }
}

// Used as the socket's DNS lookup, so the address that was checked is the
// address that gets connected to.
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(new BlockedUrlError());
    }
    if (options && options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function requestOnce(url, { headers, deadline, maxBytes }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new Error('The request timed out'));

    const req = lib.request(url, { method: 'GET', headers, lookup: safeLookup, timeout: remaining }, (res) => {
      let stream = res;
      const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
      if (encoding === 'gzip' || encoding === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());

      const chunks = [];
      let size = 0;
      const fail = (err) => { req.destroy(); res.destroy(); reject(err); };
      stream.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) return fail(new Error(`The response was too large (the limit is ${Math.round(maxBytes / 1048576)} MB)`));
        chunks.push(chunk);
      });
      stream.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      stream.on('error', fail);
    });
    req.on('timeout', () => req.destroy(new Error('The request timed out')));
    req.on('error', reject);
    req.end();
  });
}

// GETs a URL safely. Resolves with { ok, status, headers, body (Buffer), url }.
// Throws BlockedUrlError for disallowed destinations, or an Error for network
// problems, timeouts and oversized responses.
async function safeGet(urlString, { headers = {}, timeoutMs = 10000, maxBytes = 5 * 1024 * 1024, maxRedirects = 5 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let current = urlString;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (isPrivateOrLocalHost(current)) throw new BlockedUrlError();
    const url = new URL(current);
    const res = await requestOnce(url, {
      headers: { 'Accept-Encoding': 'gzip, deflate, br', ...headers },
      deadline,
      maxBytes,
    });
    if (REDIRECT_STATUSES.has(res.status) && res.headers.location) {
      current = new URL(res.headers.location, url).toString();
      continue;
    }
    return { ok: res.status >= 200 && res.status < 300, status: res.status, headers: res.headers, body: res.body, url: current };
  }
  throw new Error('Too many redirects');
}

module.exports = { safeGet, isPrivateOrLocalHost, isBlockedAddress, BlockedUrlError };
