const crypto = require('crypto');

// Tokens (session cookies, invite and reset links) are 256 random bits. Only
// a SHA-256 hash is stored, so a leaked database can't be used to log in or
// take over an account.
const generateToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

module.exports = { generateToken, hashToken };
