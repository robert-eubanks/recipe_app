const express = require('express');
const { asyncHandler } = require('../errors');

// Family Style: one recipe box per person, holding the family recipes they added.
function createFamilyRouter({ db }) {
  const router = express.Router();

  // Everyone with an active account, your own box first, then by the name shown.
  router.get('/family/boxes', asyncHandler(async (req, res) => {
    const rows = await db.all(
      `SELECT u.id, u.username, u.display_name, COALESCE(u.display_name, u.username) AS name,
              (SELECT COUNT(*) FROM recipes r WHERE r.owner_id = u.id AND r.is_family = 1) AS recipe_count
       FROM users u
       WHERE u.status = 'active' AND u.username IS NOT NULL
       ORDER BY (u.id = ?) DESC, LOWER(COALESCE(u.display_name, u.username)), u.id`,
      [req.user.id]
    );
    res.json(rows.map((r) => ({ ...r, is_me: r.id === req.user.id })));
  }));

  return router;
}

module.exports = { createFamilyRouter };
