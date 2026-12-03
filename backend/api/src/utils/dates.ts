import { BadRequestError } from '../common/errors';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses a YYYY-MM-DD calendar date string into a UTC midnight Date object
 * suitable for PostgreSQL @db.Date columns.
 */
export function parseCalendarDate(dateStr: string): Date {
  if (!ISO_DATE_RE.test(dateStr)) {
    throw new BadRequestError(`Invalid date format '${dateStr}'. Expected YYYY-MM-DD.`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new BadRequestError(`Invalid calendar date '${dateStr}'.`);
  }
  return dt;
}

export function formatCalendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns an array of UTC midnight Dates for every stay night in [checkIn, checkOut).
 */
export function enumerateStayNights(checkInStr: string, checkOutStr: string): Date[] {
  const checkIn = parseCalendarDate(checkInStr);
  const checkOut = parseCalendarDate(checkOutStr);
  if (checkOut <= checkIn) {
    throw new BadRequestError('checkOutDate must be strictly after checkInDate.');
  }
  const nights: Date[] = [];
  const cursor = new Date(checkIn.getTime());
  while (cursor < checkOut) {
    nights.push(new Date(cursor.getTime()));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (nights.length > 30) {
    throw new BadRequestError('Maximum stay length is 30 nights per reservation.');
  }
  return nights;
}

/**
 * Computes current calendar date (YYYY-MM-DD) in the given IANA timezone.
 */
export function todayInTimezone(timezone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Computes hours remaining from `now` until property local check-in timestamp.
 */
export function hoursUntilCheckIn(
  checkInDate: Date,
  checkInTime: string,
  timezone: string,
  now = new Date()
): number {
  const datePart = formatCalendarDate(checkInDate);
  const timePart = /^\d{2}:\d{2}$/.test(checkInTime) ? checkInTime : '15:00';
  // Compute timezone offset approximation via Intl for accurate local-to-UTC boundary
  const utcGuess = new Date(`${datePart}T${timePart}:00Z`);
  try {
    const tzDate = new Date(utcGuess.toLocaleString('en-US', { timeZone: timezone }));
    const utcDate = new Date(utcGuess.toLocaleString('en-US', { timeZone: 'UTC' }));
    const offsetMs = utcDate.getTime() - tzDate.getTime();
    const actualCheckInUtc = new Date(utcGuess.getTime() + offsetMs);
    return (actualCheckInUtc.getTime() - now.getTime()) / (1000 * 60 * 60);
  } catch {
    return (utcGuess.getTime() - now.getTime()) / (1000 * 60 * 60);
  }
}
