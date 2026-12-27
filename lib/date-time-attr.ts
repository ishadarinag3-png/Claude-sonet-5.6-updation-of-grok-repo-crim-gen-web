/**
 * Derives a machine-readable `dateTime` attribute value for a
 * displayed date/datetime string, or undefined when the string is
 * not a real calendar date/datetime (labels such as "Just now" or
 * localised placeholders must never get a fabricated dateTime).
 *
 * Accepted display formats (the ones this codebase renders):
 * - ISO date:            2025-01-15
 * - Indian date:         15-01-2025 / 15/01/2025  -> 2025-01-15
 * - ISO datetime:        2026-12-27T06:55:29.000Z (passed through)
 * - Admin timestamp:     2026-12-27 06:55 UTC     -> 2026-12-27T06:55Z
 * Impossible calendar dates (2024-02-30) are rejected.
 */

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isoDateTimeAttr(value: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40) return undefined;

  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDate) {
    return isRealCalendarDate(Number(isoDate[1]), Number(isoDate[2]), Number(isoDate[3]))
      ? trimmed
      : undefined;
  }

  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  if (dmy) {
    const [, day, month, year] = dmy;
    return isRealCalendarDate(Number(year), Number(month), Number(day))
      ? `${year}-${month}-${day}`
      : undefined;
  }

  const adminUtc = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC$/.exec(trimmed);
  if (adminUtc) {
    const [, year, month, day, hour, minute] = adminUtc;
    if (!isRealCalendarDate(Number(year), Number(month), Number(day))) return undefined;
    if (Number(hour) > 23 || Number(minute) > 59) return undefined;
    return `${year}-${month}-${day}T${hour}:${minute}Z`;
  }

  const isoDateTime =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
      trimmed,
    );
  if (isoDateTime) {
    const [, year, month, day, hour, minute, second] = isoDateTime;
    if (!isRealCalendarDate(Number(year), Number(month), Number(day))) return undefined;
    if (Number(hour) > 23 || Number(minute) > 59 || (second && Number(second) > 60)) {
      return undefined;
    }
    return trimmed.replace(' ', 'T');
  }

  return undefined;
}
