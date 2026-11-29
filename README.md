# @loqua/core

> **Not on npm yet.** The `@loqua/*` packages are built and verified for publishing but have not been published to the npm registry yet, so the `npm install` / `npx @loqua/cli` commands below will not work until they are. The command-line tool is the `@loqua/cli` package (the unscoped name `loqua` is taken on npm by an unrelated project); once installed it provides a `loqua` binary. Until release, clone [JacobFV/loqua](https://github.com/JacobFV/loqua) with `--recurse-submodules`, run `pnpm run bootstrap`, and link the packages (for example `pnpm add link:/path/to/loqua/packages/react`) or run the CLI with `node /path/to/loqua/packages/cli/dist/cli.js`.

The zero-dependency foundation of [Loqua](https://loqua-web.jacobfv123.workers.dev), an AI-powered
internationalization platform. Everything the other Loqua packages share lives here:

- an ICU MessageFormat parser and formatter that understands tags (`<0>…</0>`, `<b>…</b>`)
- content hashing (the key of every translation map)
- BCP 47 locale utilities built on `Intl`
- cached number / currency / date / relative-time / list formatters
- the JSX-to-ICU serializer used by `@loqua/react` at runtime and the `@loqua/cli` package at build time
- a typed client for the Loqua HTTP API

It runs unchanged in browsers, Node 20+, and edge runtimes such as Cloudflare Workers. It ships
ESM, CommonJS and type declarations, and is fully tree-shakeable.

```sh
npm install @loqua/core
```

## Messages

A Loqua message is an ICU MessageFormat string with tags:

```
Hello <0>{name}</0>, you have {count, plural, one {# message} other {# messages}}.
```

| Syntax | Meaning |
| --- | --- |
| `{name}` | plain argument |
| `{n, number}` · `{n, number, integer}` · `{n, number, percent}` | number |
| `{n, number, ::currency/USD}` | number skeleton (`currency/XXX`, `percent`, `compact-short`, `compact-long`, `.00`, `group-off`, `sign-always`, `unit/kilometer`, …) |
| `{d, date, short\|medium\|long\|full}` · `{d, time, short\|…}` | date / time (also `::yMMMd` skeletons) |
| `{n, plural, offset:1 =0 {…} one {…} other {…}}` | plural; `#` is the number minus the offset |
| `{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}` | ordinal plural |
| `{x, select, a {…} other {…}}` | select |
| `<0>…</0>` · `<1/>` · `<b>…</b>` | tags: non-negative integers or identifiers |
| `'{'` · `''` | ICU apostrophe escaping; a lone `'` is literal |

`plural`, `selectordinal` and `select` require an `other` branch. A `<` that does not start a
complete tag is ordinary text, so `a < b` is fine.

### `formatMessage(message, values?, opts?)`

```ts
import { formatMessage } from "@loqua/core";

formatMessage("Hello {name}!", { name: "Ada" });
// "Hello Ada!"

formatMessage("{count, plural, =0 {No files} one {# file} other {# files}}", { count: 1200 }, { locales: "de" });
// "1.200 files"

formatMessage("Total: {total, number, ::currency/EUR}", { total: 9.5 }, { locales: "fr" });
// "Total: 9,50 €"

// Tags are reduced to their inner text unless you pass a function for them.
formatMessage("Read the <0>docs</0>", {});                               // "Read the docs"
formatMessage("Read the <0>docs</0>", { 0: (chunks) => `[${chunks}]` }); // "Read the [docs]"
```

`opts.locales` is a locale or list of locales (default `"en"`). With `opts.dataFormat: "STRING"`
the message is returned untouched. An argument with no value renders as its placeholder
(`{name}`); `null` renders as nothing. Invalid syntax throws `MessageSyntaxError`.

### `renderMessage(message, values, { locales?, tag })`

The generic renderer behind `formatMessage` and `@loqua/react`. It returns a list of strings and
whatever your `tag` callback returns; adjacent strings are merged.

```ts
import { renderMessage } from "@loqua/core";

const parts = renderMessage("Hello <0>{name}</0>!", { name: "Ada" }, {
  tag: (name, children, index) => ({ el: name, children, key: index }),
});
// ["Hello ", { el: "0", children: ["Ada"], key: 0 }, "!"]
```

`tag(name, children, index)` receives the tag name, its rendered children, and a running index
(document order, parents before children) that is handy as a React key. Argument values that are
not primitives or `Date`s pass through untouched, so rich values can be interpolated. `message`
may be a string or an AST from `parseMessage`.

### Parsing and inspection

```ts
import {
  parseMessage, validateMessage, extractVariables, extractTags,
  messagesCompatible, escapeMessage, MessageSyntaxError,
} from "@loqua/core";

parseMessage("Hi {name}");
// [{ type: "text", value: "Hi " }, { type: "argument", name: "name" }]

try { parseMessage("Hi {name"); } catch (err) {
  (err as MessageSyntaxError).position; // 3
}

validateMessage("Hi {name");            // { valid: false, error: "Unclosed argument: expected '}' (at position 3)" }
extractVariables("{a} {n, plural, other {#}}"); // [{ name: "a", type: "argument" }, { name: "n", type: "plural" }]
extractTags("<0>a</0> <b>c</b>");       // ["0", "b"]

// Does a translation use the same variables and tags as its source?
messagesCompatible("Hi <0>{name}</0>", "Salut {name}");
// { ok: false, problems: ["Missing tag <0>"] }

escapeMessage("Use {braces}");          // "Use '{'braces'}'"
```

Node types: `text`, `argument`, `number`, `date`, `time`, `plural`, `selectordinal`, `select`,
`tag`, `pound` (exported as `MessageNode` and one interface per node).

## Hashing

```ts
import { hashSource, hashSourceSync } from "@loqua/core";

await hashSource({ source: "Hello, world!" });               // "b1395fddbbacadda17814498697c69f1"
hashSourceSync({ source: "Hello, world!", context: "nav" }); // same algorithm, synchronous
```

The hash is the first 32 hex characters of
`SHA-256(JSON.stringify([dataFormat, source, context ?? ""]))`, with `dataFormat` defaulting to
`"ICU"`. `hashSource` uses WebCrypto; `hashSourceSync` uses a built-in pure-JS SHA-256. Both always
agree. An entry's `id` is not part of the hash.

## Locales

```ts
import {
  isValidLocale, standardizeLocale, getLocaleProperties, getLocaleName, getLocaleEmoji,
  getLocaleDirection, isSameLanguage, requiresTranslation, determineLocale,
  parseAcceptLanguage, SUPPORTED_LOCALES,
} from "@loqua/core";

standardizeLocale("en_us");            // "en-US"
isValidLocale("pt-BR");                // true
getLocaleName("pt-BR");                // "Brazilian Portuguese"
getLocaleName("de", "fr");             // "allemand"
getLocaleEmoji("ja");                  // "🇯🇵"  (region-less languages get their most likely region)
getLocaleDirection("ar");              // "rtl"
getLocaleProperties("pt-BR");
// { code: "pt-BR", name: "Brazilian Portuguese", nativeName: "Português (Brasil)",
//   languageCode: "pt", languageName: "Portuguese", regionCode: "BR", regionName: "Brazil",
//   emoji: "🇧🇷", direction: "ltr" }

isSameLanguage("en-US", "en-GB");      // true
requiresTranslation("en", "en-US");    // false (same dialect)
requiresTranslation("en", "fr", ["es"]); // false ("fr" is not an approved locale)

// Negotiation: exact > same language + region > same language
determineLocale(["fr-CA", "en"], ["en", "fr"]);            // "fr"
determineLocale("zh-TW", ["zh-Hans", "zh-Hant"]);          // "zh-Hant"
determineLocale("ja", ["en", "fr"], "en");                 // "en" (fallback)

parseAcceptLanguage("fr-CH, fr;q=0.9, en;q=0.8, *;q=0.5"); // ["fr-CH", "fr", "en"]
```

`determineLocale` considers the requested locales in order of preference and returns the matching
entry of `supported` exactly as you spelled it. `SUPPORTED_LOCALES` is a list of 120+ common
locales for pickers; any valid BCP 47 locale works with the rest of the API.

## Formatting

Thin wrappers over `Intl` that cache their formatters. Every function accepts `locales`
(a string or array, default `"en"`) alongside the usual `Intl` options.

```ts
import {
  formatNum, formatCurrency, formatDateTime, formatRelativeTime,
  formatRelativeTimeFromDate, formatList,
} from "@loqua/core";

formatNum(1234.5, { locales: "de" });                       // "1.234,5"
formatCurrency(9.99, "USD");                                // "$9.99"
formatDateTime(new Date(), { dateStyle: "long", locales: "fr" });
formatRelativeTime(-3, "day");                              // "3 days ago"
formatRelativeTimeFromDate(new Date(Date.now() - 86_400_000)); // "yesterday"
formatList(["a", "b", "c"], { type: "disjunction" });       // "a, b, or c"
```

## JSX serialization

`@loqua/react` and the CLI must derive the exact same message from `<T>` children, so the
algorithm lives here.

```ts
import { serializeJsx, cleanJsxText, type JsxNode } from "@loqua/core";

const nodes: JsxNode[] = [
  { type: "text", value: "Hello " },
  { type: "element", children: [{ type: "var", kind: "var", name: "name" }] },
  { type: "text", value: ", you have " },
  { type: "plural", name: "count", branches: {
      one:   [{ type: "text", value: "one message" }],
      other: [{ type: "var", kind: "num" }, { type: "text", value: " messages" }],
  } },
];

serializeJsx(nodes);
// {
//   message: "Hello <0>{name}</0>, you have {count, plural, one {one message} other {{v0, number} messages}}",
//   variables: ["name", "count", "v0"],
//   tagCount: 1,
// }
```

Rules:

- Adjacent text nodes merge, then are escaped with `escapeMessage` (a literal `#` is also escaped
  where it sits directly in a plural branch).
- `element` becomes `<N>…</N>`, or `<N/>` with no children. `N` counts up from 0, depth-first in
  document order.
- `var` becomes `{name}`, `{name, number}`, `{name, number, ::currency/USD}` or
  `{name, date, medium}` by `kind`. Unnamed variables are called `v0`, `v1`, … from one counter.
- `plural` becomes `{name, plural, …}` (name defaults to `n`). Branches are emitted in the order
  `zero` (written `=0`), `one`, `two`, `few`, `many`, `other`; `other` is required.
- `branch` becomes `{name, select, key {…} … other {fallback}}` (name defaults to `branch`), keys
  in the order given.
- Tag numbers and auto-names keep counting through branch contents in emission order.
- `variables` lists one name per `var` / `plural` / `branch` node in emission order.

`cleanJsxText(raw)` applies the standard JSX whitespace rules to raw JSX text: lines are trimmed,
whitespace-only lines disappear, and the remaining lines are joined with single spaces.

## API client

```ts
import { Loqua, LoquaApiError } from "@loqua/core";

const loqua = new Loqua({ projectId: "prj_…", apiKey: process.env.LOQUA_API_KEY });

// Runtime translation (synchronous, cached by hash + locale)
const { translation } = await loqua.translate("Hello {name}", "es", { context: "greeting" });
const results = await loqua.translateMany([{ source: "Save" }, { source: "Cancel" }], "ja");

// Batch translation
const { jobId } = await loqua.submitEntries({ locales: ["es", "fr"], entries: [{ source: "Hello" }] });
const job = await loqua.waitForJob(jobId, { onProgress: (j) => console.log(j.completed, "/", j.total) });
const es = await loqua.getTranslations("es");     // { "<hash>": "<translation>" }

// Publish, then read from the public CDN (no credentials sent)
await loqua.publish({ locales: ["es"] });
const live = await loqua.fetchCdn("es");

// Files
const { fileId } = await loqua.uploadFile({ fileName: "guide.md", fileFormat: "md", content: "# Hi" });
const files = await loqua.listFiles();
const file = await loqua.downloadFile(fileId, "es"); // { status: "ready" | "pending", content?, fileName }

const project = await loqua.getProject();
```

| Option | Default |
| --- | --- |
| `projectId` | `LOQUA_PROJECT_ID`; if unset, requests use `/v1/projects/current/…`, which resolves from the API key |
| `apiKey` | `LOQUA_API_KEY` (sent as `Authorization: Bearer …`) |
| `baseUrl` | `LOQUA_API_URL`, then `DEFAULT_BASE_URL` |
| `sourceLocale` | not sent; the project's default locale applies |
| `fetch` | `globalThis.fetch` |

Environment variables are only read where `process.env` exists. Keep API keys on the server:
they must never end up in a browser bundle.

Any non-2xx response rejects with a `LoquaApiError` carrying the HTTP `status` and the API's
`code` (`invalid_request`, `unauthenticated`, `permission_missing`, `not_found`, `conflict`,
`rate_limited`, `internal`). Network failures use `status: 0` and `code: "network_error"`;
`waitForJob` timeouts use `code: "timeout"`. `waitForJob` resolves for both `completed` and
`failed` jobs, so check `job.status`.

```ts
try {
  await loqua.getProject();
} catch (err) {
  if (err instanceof LoquaApiError && err.code === "unauthenticated") { /* … */ }
}
```

Request and response types are exported: `Project`, `Job`, `FileRecord`, `FileContent`,
`SubmitEntriesBody`, `UploadFileBody`, `TranslateRequest`, `TranslationResult`, `TranslationMap`,
`FileFormat`, `ProjectStats`, `StringRecord`, `CdnManifest`, `WebhookEvent`, `LoquaConfig`, and more.

## Constants

```ts
import { DEFAULT_BASE_URL, DEFAULT_SOURCE_LOCALE } from "@loqua/core";
// "https://loqua-api.jacobfv123.workers.dev", "en"
```

## Development

```sh
pnpm install
pnpm build      # tsup -> dist/ (ESM, CJS, .d.ts)
pnpm test       # vitest
pnpm typecheck
```

## License

MIT
