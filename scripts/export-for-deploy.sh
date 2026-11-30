#!/bin/sh
# Packages your local data for moving to the server:
#   recipes.db   a consistent copy of the database (safe while the app is running),
#                with login sessions and pending invite/reset links removed
#   uploads.tgz  your recipe photos
# Writes into a new timestamped folder under deploy-export/ and deletes nothing.
set -e
cd "$(dirname "$0")/.."

[ -f backend/recipes.db ] || { echo "backend/recipes.db not found"; exit 1; }
command -v sqlite3 >/dev/null || { echo "sqlite3 is needed (it ships with macOS)"; exit 1; }

OUT="deploy-export/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"

sqlite3 backend/recipes.db ".backup '$OUT/recipes.db'"
# Sessions and invite/reset links belong to this machine; they must not travel.
sqlite3 "$OUT/recipes.db" "DELETE FROM sessions; DELETE FROM user_tokens;"
if [ -d backend/uploads ]; then
  tar czf "$OUT/uploads.tgz" -C backend uploads
else
  tar czf "$OUT/uploads.tgz" --files-from /dev/null
fi

echo "Exported to $OUT"
ls -l "$OUT" | awk 'NR>1 {printf "  %-12s %s bytes\n", $9, $5}'
echo
echo "Integrity check: $(sqlite3 "$OUT/recipes.db" 'PRAGMA integrity_check;')"
echo "Recipes: $(sqlite3 "$OUT/recipes.db" 'SELECT COUNT(*) FROM recipes;')   Photos: $(tar tzf "$OUT/uploads.tgz" | grep -c '\.' || true)"
echo
echo "Accounts that will be copied (disable any test accounts on the server afterwards):"
sqlite3 -header -column "$OUT/recipes.db" "SELECT email, username, role, status FROM users ORDER BY id;"
