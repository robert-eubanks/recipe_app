// Dates for the cook log are plain local calendar days ("2026-10-27"), so the
// day you cooked never shifts with time zones.

const pad = (n) => String(n).padStart(2, '0');
const toLocalDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Local-timezone YYYY-MM-DD (toISOString would give the UTC date, which can
// be tomorrow/yesterday in the evening).
export function todayLocal() {
  return toLocalDay(new Date());
}

export function daysAgoLocal(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toLocalDay(d);
}

// "2026-10-27" -> "October 27, 2026"; parsed by parts to avoid UTC shifting.
export function formatDay(value) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

// "today", "yesterday", or the full date.
export function describeDay(value) {
  if (value === todayLocal()) return 'today';
  if (value === daysAgoLocal(1)) return 'yesterday';
  return formatDay(value);
}

// The day of a server timestamp. SQLite writes them in UTC, as
// "2026-10-27 02:00:00", which can already be tomorrow in the evening here.
export function formatTimestampDay(value) {
  return new Date(`${value.replace(' ', 'T')}Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}
