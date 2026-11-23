import { describe, expect, it } from "vitest";
import {
  determineLocale,
  getLocaleDirection,
  getLocaleEmoji,
  getLocaleName,
  getLocaleProperties,
  isSameLanguage,
  isValidLocale,
  parseAcceptLanguage,
  requiresTranslation,
  standardizeLocale,
  SUPPORTED_LOCALES,
} from "../src";

describe("isValidLocale", () => {
  it.each(["en", "en-US", "zh-Hant-TW", "es-419", "fil", "sr-Latn", "pt-BR"])("accepts %s", (locale) => {
    expect(isValidLocale(locale)).toBe(true);
  });
  it.each(["", "en_US", "english", "zz", "xx-YY", "en-ZZZZZZZZZ9", "e", "en-", "-US", "en US", "und"])(
    "rejects %j",
    (locale) => {
      expect(isValidLocale(locale)).toBe(false);
    },
  );
  it("rejects non-strings", () => {
    expect(isValidLocale(undefined as unknown as string)).toBe(false);
    expect(isValidLocale(42 as unknown as string)).toBe(false);
  });
});

describe("standardizeLocale", () => {
  it("canonicalises case and separators", () => {
    expect(standardizeLocale("en_us")).toBe("en-US");
    expect(standardizeLocale("EN-us")).toBe("en-US");
    expect(standardizeLocale("zh-hant-tw")).toBe("zh-Hant-TW");
    expect(standardizeLocale(" fr ")).toBe("fr");
    expect(standardizeLocale("pt_br")).toBe("pt-BR");
  });
  it("returns unparsable input unchanged", () => {
    expect(standardizeLocale("not a locale")).toBe("not a locale");
    expect(standardizeLocale("")).toBe("");
  });
});

describe("locale names and properties", () => {
  it("names locales in English by default", () => {
    expect(getLocaleName("fr")).toBe("French");
    expect(getLocaleName("ja")).toBe("Japanese");
    expect(getLocaleName("pt-BR")).toBe("Brazilian Portuguese");
    expect(getLocaleName("en_us")).toBe("American English");
  });
  it("names locales in another display locale", () => {
    expect(getLocaleName("de", "fr")).toBe("allemand");
    expect(getLocaleName("en", "es")).toBe("inglés");
  });
  it("falls back to the code for junk", () => {
    expect(getLocaleName("not a locale")).toBe("not a locale");
  });

  it("returns full properties", () => {
    expect(getLocaleProperties("pt-BR")).toEqual({
      code: "pt-BR",
      name: "Brazilian Portuguese",
      nativeName: "Português (Brasil)",
      languageCode: "pt",
      languageName: "Portuguese",
      regionCode: "BR",
      regionName: "Brazil",
      emoji: "🇧🇷",
      direction: "ltr",
    });
    expect(getLocaleProperties("fr")).toEqual({
      code: "fr",
      name: "French",
      nativeName: "Français",
      languageCode: "fr",
      languageName: "French",
      emoji: "🇫🇷",
      direction: "ltr",
    });
  });

  it("includes script and honours displayLocale", () => {
    const props = getLocaleProperties("zh_hant_tw", "fr");
    expect(props.code).toBe("zh-Hant-TW");
    expect(props.scriptCode).toBe("Hant");
    expect(props.regionCode).toBe("TW");
    expect(props.regionName).toBe("Taïwan");
    expect(props.languageName).toBe("chinois");
    expect(props.emoji).toBe("🇹🇼");
  });

  it("gives native names in native scripts", () => {
    expect(getLocaleProperties("ja").nativeName).toBe("日本語");
    expect(getLocaleProperties("ar").nativeName).toBe("العربية");
    expect(getLocaleProperties("de").nativeName).toBe("Deutsch");
    expect(getLocaleProperties("es").nativeName).toBe("Español");
  });

  it("degrades gracefully for junk", () => {
    expect(getLocaleProperties("not a locale")).toEqual({
      code: "not a locale",
      name: "not a locale",
      nativeName: "not a locale",
      languageCode: "not a locale",
      languageName: "not a locale",
      emoji: "🌐",
      direction: "ltr",
    });
  });
});

describe("getLocaleEmoji", () => {
  it("uses the explicit region", () => {
    expect(getLocaleEmoji("en-GB")).toBe("🇬🇧");
    expect(getLocaleEmoji("fr-CA")).toBe("🇨🇦");
    expect(getLocaleEmoji("es_mx")).toBe("🇲🇽");
    expect(getLocaleEmoji("zh-Hans-SG")).toBe("🇸🇬");
  });
  it("picks a sensible default for region-less languages", () => {
    const expected: Record<string, string> = {
      en: "🇺🇸", es: "🇪🇸", fr: "🇫🇷", de: "🇩🇪", pt: "🇧🇷", ja: "🇯🇵", ko: "🇰🇷", zh: "🇨🇳",
      ar: "🇸🇦", hi: "🇮🇳", ru: "🇷🇺", it: "🇮🇹", nl: "🇳🇱", sv: "🇸🇪", he: "🇮🇱", uk: "🇺🇦",
      vi: "🇻🇳", th: "🇹🇭", tr: "🇹🇷", pl: "🇵🇱", el: "🇬🇷", da: "🇩🇰", fa: "🇮🇷", id: "🇮🇩",
    };
    for (const [locale, flag] of Object.entries(expected)) expect(getLocaleEmoji(locale), locale).toBe(flag);
  });
  it("uses the script to pick a region", () => {
    expect(getLocaleEmoji("zh-Hant")).toBe("🇹🇼");
    expect(getLocaleEmoji("zh-Hans")).toBe("🇨🇳");
  });
  it("uses globes for supranational regions and unknown input", () => {
    expect(getLocaleEmoji("es-419")).toBe("🌎");
    expect(getLocaleEmoji("en-001")).toBe("🌐");
    expect(getLocaleEmoji("")).toBe("🌐");
    expect(getLocaleEmoji("???")).toBe("🌐");
  });
  it("has an emoji for every supported locale", () => {
    for (const locale of SUPPORTED_LOCALES) expect(getLocaleEmoji(locale).length, locale).toBeGreaterThan(0);
  });
});

describe("getLocaleDirection", () => {
  it.each(["ar", "ar-EG", "he", "fa", "ur", "ps", "sd", "yi", "dv", "ckb", "ug", "pa-Arab", "az-Arab"])("%s is rtl", (l) => {
    expect(getLocaleDirection(l)).toBe("rtl");
  });
  it.each(["en", "fr", "ja", "zh-Hant", "hi", "ru", "pa", "az", "ku", "uz", "", "junk!"])("%j is ltr", (l) => {
    expect(getLocaleDirection(l)).toBe("ltr");
  });
});

describe("isSameLanguage", () => {
  it("compares language subtags", () => {
    expect(isSameLanguage("en", "en-GB")).toBe(true);
    expect(isSameLanguage("en_US", "EN-gb")).toBe(true);
    expect(isSameLanguage("zh-Hans", "zh-Hant")).toBe(true);
    expect(isSameLanguage("en", "fr")).toBe(false);
    expect(isSameLanguage("en", "")).toBe(false);
  });
});

describe("requiresTranslation", () => {
  it("is false for the same dialect", () => {
    expect(requiresTranslation("en", "en")).toBe(false);
    expect(requiresTranslation("en", "en-US")).toBe(false);
    expect(requiresTranslation("en_us", "en-US")).toBe(false);
    expect(requiresTranslation("zh-CN", "zh-Hans")).toBe(false);
  });
  it("is true for another language or dialect", () => {
    expect(requiresTranslation("en", "fr")).toBe(true);
    expect(requiresTranslation("en-US", "en-GB")).toBe(true);
    expect(requiresTranslation("zh-Hans", "zh-Hant")).toBe(true);
    expect(requiresTranslation("pt-BR", "pt-PT")).toBe(true);
  });
  it("respects the approved list", () => {
    expect(requiresTranslation("en", "fr", ["fr", "es"])).toBe(true);
    expect(requiresTranslation("en", "fr-CA", ["fr"])).toBe(true);
    expect(requiresTranslation("en", "de", ["fr", "es"])).toBe(false);
    expect(requiresTranslation("en", "de", [])).toBe(false);
  });
  it("is false for unusable locales", () => {
    expect(requiresTranslation("en", "")).toBe(false);
    expect(requiresTranslation("", "fr")).toBe(false);
  });
});

describe("determineLocale", () => {
  it("prefers an exact match", () => {
    expect(determineLocale("fr-CA", ["fr", "fr-CA", "en"])).toBe("fr-CA");
    expect(determineLocale("en", ["en-US", "en"])).toBe("en");
  });
  it("matches case- and separator-insensitively, returning the supported spelling", () => {
    expect(determineLocale("EN_us", ["en-US"])).toBe("en-US");
    expect(determineLocale("pt-br", ["pt_BR", "pt"])).toBe("pt_BR");
  });
  it("matches language + region across scripts", () => {
    expect(determineLocale("zh-TW", ["zh-Hans-CN", "zh-Hant-TW"])).toBe("zh-Hant-TW");
    expect(determineLocale("zh-Hant-HK", ["zh-CN", "zh-HK"])).toBe("zh-HK");
    expect(determineLocale("sr-Cyrl-RS", ["sr-Latn-ME", "sr-RS"])).toBe("sr-RS");
  });
  it("falls back to the same language, preferring the bare language", () => {
    expect(determineLocale("fr-CA", ["en", "fr-FR", "fr"])).toBe("fr");
    expect(determineLocale("fr-CA", ["en", "fr-FR", "fr-BE"])).toBe("fr-FR");
    expect(determineLocale("es-MX", ["es-ES"])).toBe("es-ES");
    expect(determineLocale("de", ["de-AT"])).toBe("de-AT");
  });
  it("resolves a bare language to its likely dialect", () => {
    expect(determineLocale("en", ["en-GB", "en-US"])).toBe("en-US");
    expect(determineLocale("pt", ["pt-PT", "pt-BR"])).toBe("pt-BR");
    expect(determineLocale("zh", ["zh-TW", "zh-CN"])).toBe("zh-CN");
  });
  it("keeps scripts apart when it can", () => {
    expect(determineLocale("zh-TW", ["zh-Hans", "zh-Hant"])).toBe("zh-Hant");
    expect(determineLocale("zh-HK", ["zh-CN", "zh-TW"])).toBe("zh-TW");
    expect(determineLocale("zh-Hant", ["zh-Hans"])).toBe("zh-Hans");
  });
  it("walks the requested list in priority order", () => {
    expect(determineLocale(["de", "fr-CA", "en"], ["en", "fr"])).toBe("fr");
    expect(determineLocale(["ja", "ko"], ["ko", "ja"])).toBe("ja");
    // a weaker match for an earlier preference beats an exact match for a later one
    expect(determineLocale(["fr-CA", "en"], ["en", "fr-FR"])).toBe("fr-FR");
  });
  it("returns the fallback (or undefined) when nothing matches", () => {
    expect(determineLocale("ja", ["en", "fr"])).toBeUndefined();
    expect(determineLocale("ja", ["en", "fr"], "en")).toBe("en");
    expect(determineLocale([], ["en"], "en")).toBe("en");
    expect(determineLocale("en", [])).toBeUndefined();
  });
  it("ignores junk on either side", () => {
    expect(determineLocale(["!!", "fr"], ["??", "fr"])).toBe("fr");
  });
  it("does not match different languages that share a region", () => {
    expect(determineLocale("fr-CA", ["en-CA"])).toBeUndefined();
  });
});

describe("parseAcceptLanguage", () => {
  it("sorts by q, keeping header order for ties", () => {
    expect(parseAcceptLanguage("fr-CH, fr;q=0.9, en;q=0.8, de;q=0.7, *;q=0.5")).toEqual(["fr-CH", "fr", "en", "de"]);
    expect(parseAcceptLanguage("en;q=0.5, ja, de;q=0.5, fr;q=0.9")).toEqual(["ja", "fr", "en", "de"]);
  });
  it("standardizes and deduplicates", () => {
    expect(parseAcceptLanguage("EN-us,en-US;q=0.9,  zh-hant-tw ; q=0.8")).toEqual(["en-US", "zh-Hant-TW"]);
  });
  it("drops q=0, wildcards and junk; a malformed q counts as 1", () => {
    expect(parseAcceptLanguage("en;q=0, fr, *, !!, de;q=abc, , es;q=0.0")).toEqual(["fr", "de"]);
  });
  it("handles empty input", () => {
    expect(parseAcceptLanguage("")).toEqual([]);
    expect(parseAcceptLanguage("  ")).toEqual([]);
    expect(parseAcceptLanguage(undefined as unknown as string)).toEqual([]);
  });
  it("feeds determineLocale", () => {
    expect(determineLocale(parseAcceptLanguage("da, en-GB;q=0.8, en;q=0.7"), ["en", "en-GB", "fr"], "en")).toBe("en-GB");
  });
});

describe("SUPPORTED_LOCALES", () => {
  it("has 100+ unique, valid, canonical locales", () => {
    expect(SUPPORTED_LOCALES.length).toBeGreaterThanOrEqual(100);
    expect(new Set(SUPPORTED_LOCALES).size).toBe(SUPPORTED_LOCALES.length);
    for (const locale of SUPPORTED_LOCALES) {
      expect(isValidLocale(locale), locale).toBe(true);
      expect(standardizeLocale(locale), locale).toBe(locale);
      expect(getLocaleName(locale), locale).not.toBe(locale);
    }
  });
});
