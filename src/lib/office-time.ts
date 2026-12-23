export const OFFICE_TIME_ZONE = "Europe/Chisinau";

const DAY = 86_400_000;
const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: OFFICE_TIME_ZONE, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Office wall clock of an instant, expressed as if it were UTC. */
function wallClock(date: Date): number {
  const p = Object.fromEntries(parts.formatToParts(date).map(({ type, value }) => [type, value]));
  return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
}

/** Calendar date (YYYY-MM-DD) in the office. */
export const officeDate = (date: Date) => new Date(wallClock(date)).toISOString().slice(0, 10);

/** HH:MM in the office. */
export const officeTime = (date: Date) => new Date(wallClock(date)).toISOString().slice(11, 16);

/** Instant of an office date and HH:MM. A time skipped by the spring clock change moves one hour later. */
export function officeInstant(day: string, time: string): Date {
  const wall = Date.parse(`${day}T${time}:00Z`);
  const offsetAt = (instant: number) => wallClock(new Date(instant)) - instant;
  const before = offsetAt(wall - DAY);
  const candidate = wall - offsetAt(wall - before);
  return new Date(wallClock(new Date(candidate)) === wall ? candidate : wall - before);
}

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);

/** ISO weekday: 1 is Monday, 7 is Sunday. */
export const isoWeekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
