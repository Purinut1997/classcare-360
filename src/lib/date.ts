const bangkokDateFormatter = new Intl.DateTimeFormat('en-CA', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
});

const thaiDateLongFormatter = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  day: 'numeric',
  month: 'long',
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
});

const thaiDateShortFormatter = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
});

const thaiMonthYearFormatter = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  month: 'long',
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
});

const thaiDateTimeFormatter = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  month: 'short',
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
});

/** Returns a calendar date for records that follow the school's Bangkok timezone. */
export function getBangkokDate(date = new Date()) {
  const parts = bangkokDateFormatter.formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

type ParsedThaiInput =
  | { kind: 'date'; date: Date }
  | { kind: 'passthrough'; text: string }
  | null;

function parseThaiFormatInput(value: string | Date | null | undefined): ParsedThaiInput {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : { kind: 'date', date: value };
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T12:00:00+07:00`);
    return Number.isNaN(parsed.getTime()) ? null : { kind: 'date', date: parsed };
  }
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}-15T12:00:00+07:00`);
    return Number.isNaN(parsed.getTime()) ? null : { kind: 'date', date: parsed };
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : { kind: 'date', date: parsed };
  }
  return { kind: 'passthrough', text: trimmed };
}

/** Formats a date as full Thai Buddhist Era (e.g. 26 ตุลาคม 2569). */
export function formatThaiDate(value: string | Date | null | undefined, fallback = '-'): string {
  const parsed = parseThaiFormatInput(value);
  if (!parsed) return fallback;
  if (parsed.kind === 'passthrough') return parsed.text;
  return thaiDateLongFormatter.format(parsed.date);
}

/** Formats a date as short Thai Buddhist Era (e.g. 26 ต.ค. 2569). */
export function formatThaiShortDate(value: string | Date | null | undefined, fallback = '-'): string {
  const parsed = parseThaiFormatInput(value);
  if (!parsed) return fallback;
  if (parsed.kind === 'passthrough') return parsed.text;
  return thaiDateShortFormatter.format(parsed.date);
}

/** Formats YYYY-MM or Date as Thai Buddhist Month & Year (e.g. ธันวาคม 2569). */
export function formatThaiMonthYear(value: string | Date | null | undefined, fallback = '-'): string {
  const parsed = parseThaiFormatInput(value);
  if (!parsed) return fallback;
  if (parsed.kind === 'passthrough') return parsed.text;
  return thaiMonthYearFormatter.format(parsed.date);
}

/** Formats timestamp as short Thai Buddhist date & time (e.g. 10 ธ.ค. 2569 22:57). */
export function formatThaiDateTime(value: string | Date | null | undefined, fallback = '-'): string {
  const parsed = parseThaiFormatInput(value);
  if (!parsed) return fallback;
  if (parsed.kind === 'passthrough') return parsed.text;
  return thaiDateTimeFormatter.format(parsed.date);
}

/** Formats a start–end date range in Thai Buddhist Era. */
export function formatThaiDateRange(
  start: string | Date | null | undefined,
  end: string | Date | null | undefined,
  style: 'short' | 'long' = 'short',
): string {
  const fn = style === 'long' ? formatThaiDate : formatThaiShortDate;
  return `${fn(start)} ถึง ${fn(end)}`;
}
