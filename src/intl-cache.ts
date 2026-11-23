import { DEFAULT_SOURCE_LOCALE, type LocalesArgument } from "./constants";

/**
 * Constructing Intl formatters is expensive, so every formatter used by the
 * library is memoised by (kind, locales, options).
 */
const cache = new Map<string, unknown>();
const MAX_ENTRIES = 500;

function cached<T>(kind: string, locales: LocalesArgument | undefined, options: object | undefined, make: (l: LocalesArgument) => T): T {
  const resolved = locales === undefined || locales === "" || (Array.isArray(locales) && locales.length === 0)
    ? DEFAULT_SOURCE_LOCALE
    : locales;
  const key = kind + "|" + (Array.isArray(resolved) ? resolved.join(",") : resolved) + "|" + (options ? JSON.stringify(options) : "");
  let hit = cache.get(key) as T | undefined;
  if (hit === undefined) {
    try {
      hit = make(resolved);
    } catch (err) {
      // Unknown or malformed locale: retry with the default rather than crash a render.
      if (err instanceof RangeError && resolved !== DEFAULT_SOURCE_LOCALE) {
        try {
          hit = make(DEFAULT_SOURCE_LOCALE);
        } catch {
          throw err;
        }
      } else {
        throw err;
      }
    }
    if (cache.size >= MAX_ENTRIES) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

export function numberFormatter(locales?: LocalesArgument, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached("n", locales, options, (l) => new Intl.NumberFormat(l, options));
}

export function dateTimeFormatter(locales?: LocalesArgument, options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return cached("d", locales, options, (l) => new Intl.DateTimeFormat(l, options));
}

export function pluralRules(locales?: LocalesArgument, options?: Intl.PluralRulesOptions): Intl.PluralRules {
  return cached("p", locales, options, (l) => new Intl.PluralRules(l, options));
}

export function relativeTimeFormatter(locales?: LocalesArgument, options?: Intl.RelativeTimeFormatOptions): Intl.RelativeTimeFormat {
  return cached("r", locales, options, (l) => new Intl.RelativeTimeFormat(l, options));
}

export function listFormatter(locales?: LocalesArgument, options?: Intl.ListFormatOptions): Intl.ListFormat {
  return cached("l", locales, options, (l) => new Intl.ListFormat(l, options));
}

export function displayNames(locales: LocalesArgument | undefined, options: Intl.DisplayNamesOptions): Intl.DisplayNames {
  return cached("dn", locales, options, (l) => new Intl.DisplayNames(l, options));
}

/** Drop every cached formatter (mainly useful in tests). */
export function clearFormatterCache(): void {
  cache.clear();
}
