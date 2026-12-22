const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

// scrypt parameters at OWASP's recommended minimum (N=2^15, r=8, p=3).
// Costs ~32 MB and ~100 ms per hash. Parameters are stored with each hash,
// so they can be raised later without invalidating existing passwords.
const PARAMS = { N: 32768, r: 8, p: 3, keyLength: 64 };
const MAX_MEM = 128 * 1024 * 1024;

const MIN_LENGTH = 10;
const MAX_LENGTH = 128; // bounds hashing cost; still allows long passphrases

async function derive(password, salt, { N, r, p, keyLength }) {
  return scrypt(password.normalize('NFKC'), salt, keyLength, { N, r, p, maxmem: MAX_MEM });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await derive(password, salt, PARAMS);
  const { N, r, p } = PARAMS;
  return ['scrypt', N, r, p, salt.toString('base64'), hash.toString('base64')].join('$');
}

async function verifyPassword(stored, password) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), {
    N: Number(N), r: Number(r), p: Number(p), keyLength: expected.length,
  });
  return crypto.timingSafeEqual(actual, expected);
}

// Unknown accounts still pay the full hashing cost, so response time doesn't
// reveal whether an email or username exists.
let dummyHash;
async function burnVerifyTime(password) {
  if (!dummyHash) dummyHash = await hashPassword('not-a-real-password-just-timing');
  await verifyPassword(dummyHash, password);
}

// The most common passwords that also satisfy a length-10 rule.
const COMMON = new Set([
  'password12', 'password123', 'password1234', 'password12345', '1234567890', '12345678910', '123456789012',
  'qwertyuiop', 'qwertyuiop1', 'qwerty12345', 'qwerty123456', 'iloveyou12', 'iloveyou123', 'letmein1234',
  'welcome123', 'welcome1234', 'admin12345', 'admin123456', 'administrator', 'changeme123', 'passw0rd123',
  'abc1234567', 'abcdefghij', 'abcd123456', 'monkey1234', 'dragon1234', 'football123', 'baseball123',
  'superman123', 'trustno1234', 'sunshine123', 'princess123', 'letmein12345', 'password!23', 'password1!',
  'p@ssword123', 'p@ssw0rd123', 'welcome12345', 'master12345', 'shadow12345', 'michael1234', 'jennifer123',
  'recipe1234', 'recipes1234', 'cooking1234', 'family1234', 'familyrecipes', 'myrecipes123', 'eatmeeatme', 'secondhelpings',
  'eatme12345', 'asdfghjkl1', 'asdfghjkl12', 'zxcvbnm123', '1q2w3e4r5t', '1qaz2wsx3e', 'qazwsxedc1',
  '0123456789', '9876543210', '1111111111', '0000000000', 'aaaaaaaaaa', 'passwordpassword',
]);

// Returns an error message, or null if the password is acceptable.
function validatePassword(password, { email, username } = {}) {
  if (typeof password !== 'string') return 'Password is required';
  if (password.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`;
  if (password.length > MAX_LENGTH) return `Password must be ${MAX_LENGTH} characters or fewer`;
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || new Set(lower).size <= 2) return 'That password is too common. Try a few unrelated words instead';
  const local = (email || '').split('@')[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'Password must not contain your email address';
  if (username && username.length >= 4 && lower.includes(username.toLowerCase())) return 'Password must not contain your username';
  return null;
}

module.exports = { hashPassword, verifyPassword, burnVerifyTime, validatePassword, MIN_LENGTH, MAX_LENGTH };
