import { todayLocal, daysAgoLocal, formatDay, describeDay } from './dates';

afterEach(() => {
  vi.useRealTimers();
});

test('todayLocal formats the local date as YYYY-MM-DD', () => {
  expect(todayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('daysAgoLocal counts back in local days, across month ends', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 1, 21, 30)); // March 1, evening local time
  expect(todayLocal()).toBe('2026-03-01');
  expect(daysAgoLocal(1)).toBe('2026-02-28');
  expect(daysAgoLocal(2)).toBe('2026-02-27');
});

test('describeDay says today and yesterday, otherwise the full date', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 27, 12));
  expect(describeDay('2026-10-27')).toBe('today');
  expect(describeDay('2026-10-26')).toBe('yesterday');
  expect(describeDay('2026-10-20')).toBe(formatDay('2026-10-20'));
  expect(formatDay('2026-10-20')).toContain('2026');
});

test('a server timestamp is shown as the local day, not the UTC one', async () => {
  const { formatTimestampDay } = await import('./dates');
  const before = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    expect(formatTimestampDay('2026-06-15 02:00:00')).toMatch(/14/); // 10 pm on the 14th
    expect(formatTimestampDay('2026-06-15 12:00:00')).toMatch(/15/);
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});
