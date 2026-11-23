import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearFormatterCache,
  formatCurrency,
  formatDateTime,
  formatList,
  formatNum,
  formatRelativeTime,
  formatRelativeTimeFromDate,
} from "../src";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("formatNum", () => {
  it("formats with the default and given locales", () => {
    expect(formatNum(1234567.891)).toBe("1,234,567.891");
    expect(formatNum(1234.5, { locales: "de" })).toBe("1.234,5");
    expect(formatNum(1234.5, { locales: ["fr-CH", "en"] })).toMatch(/^1.234,5$/);
  });
  it("passes Intl options through", () => {
    expect(formatNum(0.256, { style: "percent", maximumFractionDigits: 1 })).toBe("25.6%");
    expect(formatNum(1500, { notation: "compact" })).toBe("1.5K");
    expect(formatNum(3, { minimumFractionDigits: 2 })).toBe("3.00");
  });
  it("falls back to the default locale for a malformed one", () => {
    expect(formatNum(1234.5, { locales: "not a locale" })).toBe("1,234.5");
  });
});

describe("formatCurrency", () => {
  it("formats currencies", () => {
    expect(formatCurrency(9.99, "USD")).toBe("$9.99");
    expect(formatCurrency(1234.5, "EUR", { locales: "de" })).toMatch(/^1\.234,50\s€$/);
    expect(formatCurrency(1200, "JPY", { locales: "ja" })).toMatch(/^[¥￥]1,200$/);
    expect(formatCurrency(5, "USD", { maximumFractionDigits: 0 })).toBe("$5");
  });
});

describe("formatDateTime", () => {
  const date = new Date(2024, 0, 15, 13, 5, 9);
  it("formats dates, timestamps and strings", () => {
    expect(formatDateTime(date)).toBe("1/15/2024");
    expect(formatDateTime(date.getTime(), { dateStyle: "long" })).toBe("January 15, 2024");
    expect(formatDateTime(date.toISOString(), { dateStyle: "medium", locales: "fr" })).toBe("15 janv. 2024");
    expect(formatDateTime(date, { year: "numeric", month: "long", locales: "es" })).toBe("enero de 2024");
  });
  it("honours timeZone", () => {
    const utc = new Date(Date.UTC(2024, 0, 15, 23, 30));
    expect(formatDateTime(utc, { dateStyle: "short", timeZone: "Asia/Tokyo" })).toBe("1/16/24");
    expect(formatDateTime(utc, { dateStyle: "short", timeZone: "UTC" })).toBe("1/15/24");
  });
  it("returns the input for invalid dates", () => {
    expect(formatDateTime("nope")).toBe("nope");
  });
});

describe("formatRelativeTime", () => {
  it("formats explicit amounts", () => {
    expect(formatRelativeTime(-3, "day")).toBe("3 days ago");
    expect(formatRelativeTime(2, "hour")).toBe("in 2 hours");
    expect(formatRelativeTime(-1, "day", { numeric: "auto" })).toBe("yesterday");
    expect(formatRelativeTime(-1, "day", { locales: "es", numeric: "auto" })).toBe("ayer");
    expect(formatRelativeTime(3, "month", { locales: "fr" })).toBe("dans 3 mois");
  });
});

describe("formatRelativeTimeFromDate", () => {
  const now = new Date(2024, 5, 15, 12, 0, 0);
  const at = (ms: number) => new Date(now.getTime() + ms);
  const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;

  it.each([
    [0, "now"],
    [-30 * S, "30 seconds ago"],
    [45 * S, "in 45 seconds"],
    [-5 * M, "5 minutes ago"],
    [-1 * M, "1 minute ago"],
    [3 * H, "in 3 hours"],
    [-1 * D, "yesterday"],
    [1 * D, "tomorrow"],
    [-3 * D, "3 days ago"],
    [-7 * D, "last week"],
    [-14 * D, "2 weeks ago"],
    [-45 * D, "last month"],
    [-61 * D, "2 months ago"],
    [60 * D, "in 2 months"],
    [-365 * D, "last year"],
    [-800 * D, "2 years ago"],
  ])("%i ms -> %s", (offset, expected) => {
    expect(formatRelativeTimeFromDate(at(offset), { now })).toBe(expected);
  });

  it("localises", () => {
    expect(formatRelativeTimeFromDate(at(-1 * D), { now, locales: "de" })).toBe("gestern");
    expect(formatRelativeTimeFromDate(at(-3 * D), { now, locales: "es" })).toBe("hace 3 días");
  });

  it("accepts Intl options", () => {
    expect(formatRelativeTimeFromDate(at(-1 * D), { now, numeric: "always" })).toBe("1 day ago");
  });

  it("defaults now to the current time", () => {
    expect(formatRelativeTimeFromDate(new Date(Date.now() - 2 * H - 1000))).toBe("2 hours ago");
  });
});

describe("formatList", () => {
  it("formats conjunctions, disjunctions and locales", () => {
    expect(formatList(["a", "b", "c"])).toBe("a, b, and c");
    expect(formatList(["a", "b"])).toBe("a and b");
    expect(formatList(["a"])).toBe("a");
    expect(formatList([])).toBe("");
    expect(formatList(["a", "b", "c"], { type: "disjunction" })).toBe("a, b, or c");
    expect(formatList(["a", "b", "c"], { locales: "es" })).toBe("a, b y c");
    expect(formatList(["a", "b", "c"], { style: "narrow", type: "unit" })).toBe("a b c");
  });
});

describe("formatter cache", () => {
  it("reuses formatters for the same locale + options", () => {
    clearFormatterCache();
    const spy = vi.spyOn(Intl, "NumberFormat");
    formatNum(1, { locales: "it", maximumFractionDigits: 1 });
    formatNum(2, { locales: "it", maximumFractionDigits: 1 });
    formatNum(3, { locales: "it", maximumFractionDigits: 1 });
    expect(spy).toHaveBeenCalledTimes(1);
    formatNum(3, { locales: "it", maximumFractionDigits: 2 });
    formatNum(3, { locales: "nl", maximumFractionDigits: 1 });
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
