// Who may see whose activity: who favorited a recipe, who cooked it, and the
// names on cook-history entries. This is the one place that rule lives.
//
// Today everyone signed in to the app is one family, so everyone sees everyone.
// When groups or cookbooks arrive, change `activityFilter` to look up the
// viewer's groups (it is async for that reason) and return false for people the
// viewer doesn't share a group with. Every caller already respects the answer:
// hidden people still count toward totals, but their names are not shown.

const HIDDEN_NAME = 'Someone';
const EVERYONE_IS_FAMILY = true; // flip to group-based rules when groups exist

// Returns a predicate: (actorUserId) => may `viewer` see this person's name?
// You can always see yourself, and entries from before accounts (no user id)
// are shown to everyone. For now everyone else is visible too.
async function activityFilter(db, viewer) { // eslint-disable-line no-unused-vars
  return (actorUserId) => actorUserId == null || actorUserId === viewer.id || EVERYONE_IS_FAMILY;
}

module.exports = { activityFilter, HIDDEN_NAME };
