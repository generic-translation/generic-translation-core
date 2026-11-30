import { DEFAULT_SOURCE_LOCALE } from "./constants";
import { displayNames } from "./intl-cache";

export interface LocaleProperties {
  /** Canonical BCP 47 code, e.g. `pt-BR`. */
  code: string;
  /** Name of the locale in `displayLocale` (default English), e.g. `Brazilian Portuguese`. */
  name: string;
  /** Name of the locale in its own language, e.g. `Português (Brasil)`. */
  nativeName: string;
  languageCode: string;
  languageName: string;
  regionCode?: string;
  regionName?: string;
  scriptCode?: string;
  emoji: string;
  direction: "ltr" | "rtl";
}

const DEFAULT_EMOJI = "\u{1F310}"; // globe with meridians

/** Regions for languages where CLDR's "likely region" is not the flag people expect. */
const LANGUAGE_REGION_OVERRIDES: Record<string, string> = {
  en: "US",
  ar: "SA",
  sw: "KE",
  ku: "IQ",
  la: "VA",
};

/** Emoji for regions that are not ISO 3166 alpha-2 countries (UN M.49 areas). */
const AREA_EMOJI: Record<string, string> = {
  "001": "\u{1F310}",
  "002": "\u{1F30D}",
  "019": "\u{1F30E}",
  "419": "\u{1F30E}",
  "142": "\u{1F30F}",
  "150": "\u{1F30D}",
  "009": "\u{1F30F}",
};

const RTL_SCRIPTS = /* @__PURE__ */ new Set([
  "Adlm", "Arab", "Aran", "Hebr", "Mand", "Mend", "Nkoo", "Rohg", "Samr", "Syrc", "Thaa", "Yezi",
]);

function parse(locale: string): Intl.Locale | undefined {
  if (typeof locale !== "string") return undefined;
  const cleaned = locale.trim().replace(/_/g, "-");
  if (!cleaned) return undefined;
  try {
    return new Intl.Locale(cleaned);
  } catch {
    return undefined;
  }
}

function maximize(loc: Intl.Locale): Intl.Locale {
  try {
    return loc.maximize();
  } catch {
    return loc;
  }
}

function knownSubtag(type: "language" | "region" | "script", code: string): boolean {
  try {
    return displayNames("en", { type, fallback: "none" }).of(code) !== undefined;
  } catch {
    return false;
  }
}

/**
 * True when `locale` is a well-formed BCP 47 tag whose language (and region /
 * script, when present) is known to the runtime's CLDR data.
 */
export function isValidLocale(locale: string): boolean {
  if (typeof locale !== "string" || !locale || /[_\s]/.test(locale)) return false;
  const loc = parse(locale);
  if (!loc || !loc.language || loc.language === "und") return false;
  if (!knownSubtag("language", loc.language)) return false;
  if (loc.region && !knownSubtag("region", loc.region)) return false;
  if (loc.script && !knownSubtag("script", loc.script)) return false;
  return true;
}

/**
 * Canonicalise a locale code: `en_us` -> `en-US`, `ZH-hans-cn` -> `zh-Hans-CN`.
 * Input that cannot be parsed is returned trimmed but otherwise untouched.
 */
export function standardizeLocale(locale: string): string {
  const loc = parse(locale);
  if (!loc) return typeof locale === "string" ? locale.trim() : "";
  return loc.toString();
}

function nameOf(type: "language" | "region", code: string, displayLocale: string): string | undefined {
  try {
    return displayNames(displayLocale, { type }).of(code) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Human-readable name of a locale, in `displayLocale` (default English). */
export function getLocaleName(locale: string, displayLocale: string = DEFAULT_SOURCE_LOCALE): string {
  const code = standardizeLocale(locale);
  if (!parse(code)) return code;
  return nameOf("language", code, standardizeLocale(displayLocale)) ?? code;
}

function capitalize(text: string, locale: string): string {
  const first = text.codePointAt(0);
  if (first === undefined) return text;
  const head = String.fromCodePoint(first);
  let upper: string;
  try {
    upper = head.toLocaleUpperCase(locale);
  } catch {
    upper = head.toUpperCase();
  }
  return upper + text.slice(head.length);
}

function regionEmoji(region: string): string | undefined {
  if (/^[A-Z]{2}$/.test(region)) {
    return String.fromCodePoint(
      0x1f1e6 + region.charCodeAt(0) - 65,
      0x1f1e6 + region.charCodeAt(1) - 65,
    );
  }
  return AREA_EMOJI[region];
}

/**
 * Flag emoji for a locale. Uses the explicit region when present, otherwise
 * the most likely region for the language (`ja` -> Japan, `en` -> United States).
 * Falls back to a globe.
 */
export function getLocaleEmoji(locale: string): string {
  const loc = parse(locale);
  if (!loc) return DEFAULT_EMOJI;
  let region = loc.region;
  if (!region && !loc.script) region = LANGUAGE_REGION_OVERRIDES[loc.language];
  if (!region) region = maximize(loc).region;
  return (region && regionEmoji(region)) || DEFAULT_EMOJI;
}

/** Text direction of a locale, derived from its (likely) script. */
export function getLocaleDirection(locale: string): "ltr" | "rtl" {
  const loc = parse(locale);
  if (!loc) return "ltr";
  const script = loc.script ?? maximize(loc).script;
  return script && RTL_SCRIPTS.has(script) ? "rtl" : "ltr";
}

/** Everything worth knowing about a locale, for building language pickers. */
export function getLocaleProperties(locale: string, displayLocale: string = DEFAULT_SOURCE_LOCALE): LocaleProperties {
  const loc = parse(locale);
  if (!loc) {
    const code = typeof locale === "string" ? locale.trim() : "";
    return {
      code,
      name: code,
      nativeName: code,
      languageCode: code,
      languageName: code,
      emoji: DEFAULT_EMOJI,
      direction: "ltr",
    };
  }
  const code = loc.toString();
  const display = standardizeLocale(displayLocale);
  const props: LocaleProperties = {
    code,
    name: nameOf("language", code, display) ?? code,
    nativeName: capitalize(nameOf("language", code, code) ?? code, code),
    languageCode: loc.language,
    languageName: nameOf("language", loc.language, display) ?? loc.language,
    emoji: getLocaleEmoji(code),
    direction: getLocaleDirection(code),
  };
  if (loc.region) {
    props.regionCode = loc.region;
    props.regionName = nameOf("region", loc.region, display) ?? loc.region;
  }
  if (loc.script) props.scriptCode = loc.script;
  return props;
}

/** True when both locales share a language subtag (`en-US` and `en-GB`). */
export function isSameLanguage(a: string, b: string): boolean {
  const la = parse(a);
  const lb = parse(b);
  if (!la || !lb) return false;
  return la.language === lb.language;
}

function sameDialect(a: Intl.Locale, b: Intl.Locale): boolean {
  if (a.language !== b.language) return false;
  const ma = maximize(a);
  const mb = maximize(b);
  return ma.script === mb.script && ma.region === mb.region;
}

/**
 * Whether content written in `source` needs translating to be shown in `target`.
 * False when both resolve to the same dialect (`en` vs `en-US`, `zh-CN` vs
 * `zh-Hans`), when `target` is not a usable locale, or when `approved` is given
 * and `target` matches none of the approved locales.
 */
export function requiresTranslation(source: string, target: string, approved?: string[]): boolean {
  const s = parse(source);
  const t = parse(target);
  if (!s || !t) return false;
  if (sameDialect(s, t)) return false;
  if (approved && determineLocale(target, approved) === undefined) return false;
  return true;
}

/**
 * Pick the best supported locale for a list of requested locales (most
 * preferred first). For each requested locale, in order, the match quality is:
 * exact > same language + region (or same dialect once likely subtags are
 * added) > same language. Returns the entry from `supported` exactly as it was
 * given, or `fallback` when nothing matches.
 */
export function determineLocale(
  requested: string | string[],
  supported: string[],
  fallback?: string,
): string | undefined {
  const wanted = (Array.isArray(requested) ? requested : [requested]).filter((x) => typeof x === "string" && x);
  const candidates: { original: string; loc: Intl.Locale; max: Intl.Locale }[] = [];
  for (const original of supported ?? []) {
    const loc = parse(original);
    if (loc) candidates.push({ original, loc, max: maximize(loc) });
  }

  for (const want of wanted) {
    const loc = parse(want);
    if (!loc) continue;
    const code = loc.toString();
    const max = maximize(loc);
    const sameLanguage = candidates.filter((c) => c.loc.language === loc.language);
    if (!sameLanguage.length) continue;

    // 1. exact
    let hit = sameLanguage.find((c) => c.loc.toString() === code);
    // 2. identical once likely subtags are filled in ("en" ~ "en-US", "zh-TW" ~ "zh-Hant-TW")
    hit ??= sameLanguage.find((c) => c.max.script === max.script && c.max.region === max.region);
    // 3. same language + explicit region
    if (!hit && loc.region) hit = sameLanguage.find((c) => c.loc.region === loc.region);
    // 4. same language, compatible script: prefer the bare language, then list order
    if (!hit) {
      const sameScript = sameLanguage.filter((c) => c.max.script === max.script);
      hit = sameScript.find((c) => !c.loc.region && !c.loc.script) ?? sameScript.find((c) => !c.loc.region) ?? sameScript[0];
    }
    // 5. same language, any script
    hit ??= sameLanguage.find((c) => !c.loc.region && !c.loc.script) ?? sameLanguage[0];
    if (hit) return hit.original;
  }
  return fallback;
}

/**
 * Parse an `Accept-Language` header into canonical locale codes ordered by
 * preference (q-value, then position). Wildcards, `q=0` and junk are dropped.
 */
export function parseAcceptLanguage(header: string): string[] {
  if (typeof header !== "string" || !header.trim()) return [];
  const entries: { code: string; q: number; index: number }[] = [];
  header.split(",").forEach((part, index) => {
    const [rawTag, ...params] = part.trim().split(";");
    const tag = (rawTag ?? "").trim();
    if (!tag || tag === "*") return;
    let q = 1;
    for (const param of params) {
      const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param);
      if (match) {
        q = Number(match[1]);
        if (Number.isNaN(q)) q = 0;
      }
    }
    if (q <= 0) return;
    const loc = parse(tag);
    if (!loc) return;
    entries.push({ code: loc.toString(), q: Math.min(q, 1), index });
  });
  entries.sort((a, b) => b.q - a.q || a.index - b.index);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    if (!seen.has(entry.code)) {
      seen.add(entry.code);
      out.push(entry.code);
    }
  }
  return out;
}

/** Common locales Generic Translation can translate into. Not exhaustive: any valid BCP 47 locale works. */
export const SUPPORTED_LOCALES: string[] = [
  "af", "am", "ar", "ar-AE", "ar-EG", "ar-SA", "as", "az", "be", "bg", "bn", "bn-IN", "bs", "ca",
  "cs", "cy", "da", "de", "de-AT", "de-CH", "de-DE", "el", "en", "en-AU", "en-CA", "en-GB", "en-IE",
  "en-IN", "en-NZ", "en-US", "en-ZA", "es", "es-419", "es-AR", "es-CL", "es-CO", "es-ES", "es-MX",
  "es-US", "et", "eu", "fa", "fi", "fil", "fr", "fr-BE", "fr-CA", "fr-CH", "fr-FR", "ga", "gl", "gu",
  "ha", "he", "hi", "hr", "hu", "hy", "id", "ig", "is", "it", "it-CH", "it-IT", "ja", "jv", "ka",
  "kk", "km", "kn", "ko", "ku", "ky", "lo", "lt", "lv", "mk", "ml", "mn", "mr", "ms", "mt", "my",
  "nb", "ne", "nl", "nl-BE", "nl-NL", "nn", "or", "pa", "pl", "ps", "pt", "pt-BR", "pt-PT", "ro",
  "ru", "rw", "sd", "si", "sk", "sl", "so", "sq", "sr", "sr-Latn", "sv", "sv-SE", "sw", "ta", "te",
  "tg", "th", "tk", "tr", "uk", "ur", "uz", "vi", "xh", "yo", "zh", "zh-CN", "zh-HK", "zh-TW",
  "zh-Hans", "zh-Hant", "zu",
];
