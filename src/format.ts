import type { LocalesArgument } from "./constants";
import { dateTimeFormatter, listFormatter, numberFormatter, relativeTimeFormatter } from "./intl-cache";

type WithLocales<T> = { locales?: LocalesArgument } & T;

function split<T extends object>(opts: WithLocales<T> | undefined): [LocalesArgument | undefined, T | undefined] {
  if (!opts) return [undefined, undefined];
  const { locales, ...rest } = opts;
  return [locales, Object.keys(rest).length ? (rest as unknown as T) : undefined];
}

/** Format a number. `formatNum(1234.5, { locales: "de" })` -> `"1.234,5"`. */
export function formatNum(value: number, opts?: WithLocales<Intl.NumberFormatOptions>): string {
  const [locales, options] = split(opts);
  return numberFormatter(locales, options).format(value);
}

/** Format a monetary amount. `formatCurrency(9.99, "USD")` -> `"$9.99"`. */
export function formatCurrency(value: number, currency: string, opts?: WithLocales<Intl.NumberFormatOptions>): string {
  const [locales, options] = split(opts);
  return numberFormatter(locales, { ...options, style: "currency", currency }).format(value);
}

/** Format a date and/or time. Accepts a Date, epoch milliseconds or anything `new Date()` parses. */
export function formatDateTime(value: Date | number | string, opts?: WithLocales<Intl.DateTimeFormatOptions>): string {
  const [locales, options] = split(opts);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return dateTimeFormatter(locales, options).format(date);
}

/** Format a relative amount of time. `formatRelativeTime(-3, "day")` -> `"3 days ago"`. */
export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  opts?: WithLocales<Intl.RelativeTimeFormatOptions>,
): string {
  const [locales, options] = split(opts);
  return relativeTimeFormatter(locales, options).format(value, unit);
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Describe `date` relative to now (or `opts.now`), choosing the largest unit
 * that fits: "in 5 minutes", "yesterday", "3 months ago".
 */
export function formatRelativeTimeFromDate(
  date: Date,
  opts?: WithLocales<Intl.RelativeTimeFormatOptions> & { now?: Date },
): string {
  const { now, ...rest } = opts ?? {};
  const [locales, options] = split(rest as WithLocales<Intl.RelativeTimeFormatOptions>);
  const diff = date.getTime() - (now ?? new Date()).getTime();
  const abs = Math.abs(diff);
  let unit: Intl.RelativeTimeFormatUnit;
  let size: number;
  if (abs < MINUTE) [unit, size] = ["second", SECOND];
  else if (abs < HOUR) [unit, size] = ["minute", MINUTE];
  else if (abs < DAY) [unit, size] = ["hour", HOUR];
  else if (abs < 7 * DAY) [unit, size] = ["day", DAY];
  else if (abs < 30 * DAY) [unit, size] = ["week", 7 * DAY];
  else if (abs < 365 * DAY) [unit, size] = ["month", 30 * DAY];
  else [unit, size] = ["year", 365 * DAY];
  const amount = Math.round(diff / size);
  return relativeTimeFormatter(locales, { numeric: "auto", ...options }).format(amount === 0 ? 0 : amount, unit);
}

/** Join items as a natural-language list. `formatList(["a", "b", "c"])` -> `"a, b, and c"`. */
export function formatList(items: string[], opts?: WithLocales<Intl.ListFormatOptions>): string {
  const [locales, options] = split(opts);
  return listFormatter(locales, options).format(items);
}
