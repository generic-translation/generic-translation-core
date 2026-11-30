/** Base URL of the hosted Generic Translation API. */
export const DEFAULT_BASE_URL = "https://generic-translation-api.jacobfv123.workers.dev";

/** Locale assumed for source content when nothing else is configured. */
export const DEFAULT_SOURCE_LOCALE = "en";

/**
 * How a translatable string is interpreted.
 * - `ICU`: ICU MessageFormat with tags (the default).
 * - `STRING`: opaque plain text, never parsed.
 */
export type DataFormat = "ICU" | "STRING";

export type LocalesArgument = string | string[];
