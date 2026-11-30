# Deviations from SPEC.md

Nothing in `@generic-translation/core` contradicts SPEC.md. Every name and signature in the
"`@generic-translation/core` public API" and "JSX serialization" sections is exported as
written. The points below are places where the spec was silent or ambiguous
and a choice had to be made, plus additive extras.

## Clarifications (behaviour the spec leaves open)

1. **`serializeJsx().variables` keeps duplicates.** It has one entry per
   `var` / `plural` / `branch` node, in emission order (so the i-th entry
   names the i-th such node emitted; plural branches are emitted in the fixed
   order `zero one two few many other`, not authoring order). Dedupe if you
   need a set.
2. **`#` escaping inside plurals.** `serializeJsx` escapes a literal `#` as
   `'#'` only where it would be read as the plural number: directly inside a
   plural branch, including inside elements in that branch, but not inside a
   `branch` (select) nested in the plural. This matches the parser, where `#`
   is special only when the nearest enclosing argument is `plural` /
   `selectordinal`.
3. **`escapeMessage` is minimal.** It quotes `{`, `}` and `<` and doubles an
   apostrophe only where it would be ambiguous (before a syntax character,
   before another apostrophe, or at the end of the text). `Don't` stays
   `Don't`. It takes an optional second argument `{ inPlural?: boolean }`
   which also quotes `#`.
4. **`serializeJsx` throws** on a `plural` node without `other`, and on a
   `branch` key that cannot be an ICU select key (empty, or containing
   whitespace or any of `{},'<>#`). A `branch` key literally named `other` is
   ignored in favour of `fallback`.
5. **Missing values.** `formatMessage` / `renderMessage` render an argument
   whose value is `undefined` as the literal placeholder (`{name}`), and
   `null` as nothing. They never throw for missing values.
6. **`renderMessage` tag `index`** counts tags in document order of the
   rendered branch, parents before their children, starting at 0 (the
   callback itself runs children-first because it receives rendered
   children).
7. **Lenient `<`.** A `<` that does not begin a syntactically complete tag
   (`<name>`, `</name>`, `<name/>` with an integer or identifier name) is
   literal text, so `a < b` parses. Unknown argument types
   (`{x, spellout}`) are syntax errors. `select` requires `other`, like
   `plural`.
8. **`messagesCompatible` compares names only** (variable names and tag
   names as sets). Argument types and plural branches may differ.
9. **`isValidLocale` is strict**: well-formed BCP 47 with hyphens (`en_US` is
   invalid until passed through `standardizeLocale`) and a language / region /
   script known to the runtime's CLDR data.
10. **`requiresTranslation`** is false when both locales resolve to the same
    dialect after adding likely subtags (`en` vs `en-US`), and true for
    different dialects of one language (`en-US` vs `en-GB`).
11. **Default formatting locale is `"en"`**, not the host's locale, whenever
    `locales` is omitted, so server and client output agree.
12. **Timestamps are typed `string`** (`createdAt`, `updatedAt`,
    `completedAt`, ...). The spec does not say whether the API returns ISO
    strings or epoch numbers; adjust `src/types.ts` if `services/api` chose
    numbers.
13. **Client behaviour not spelled out in the spec**
    - `translateMany` splits requests into sequential calls of 50 (the route's
      maximum). `submitEntries` does not split (max 2000 is the caller's
      responsibility, since each call creates its own job).
    - `waitForJob` resolves with the job for both `completed` and `failed`;
      it rejects with `GenericTranslationApiError { status: 0, code: "timeout" }` on
      timeout. Defaults: `timeoutMs` 600000, `intervalMs` 1500.
    - Network failures reject with `GenericTranslationApiError { status: 0, code:
      "network_error" }`; a 2xx with a non-JSON body rejects with code
      `invalid_response`.
    - `fetchCdn` rejects without a real `projectId` (the public CDN route has
      no `current` alias).
    - The constructor's `sourceLocale` is sent as `sourceLocale` on
      translate / entries / files requests only when explicitly provided;
      otherwise the field is omitted and the project default applies.
    - `publish()` returns `{ published, version? }` (the route also returns
      `version`).

## Additive exports (not in the spec)

`MessageSyntaxError`, `hashPayload`, `sha256Hex`, `clearFormatterCache`,
node types (`TextNode`, `PluralNode`, ...), `RenderOptions`, `SerializedJsx`,
`GenericTranslationOptions`, `WaitForJobOptions`, and API types beyond those named
(`ProjectStats`, `StringRecord`, `CdnManifest`, `WebhookEvent`, `GenericTranslationConfig`,
`FileFormat`, `ApiKeyPermission`, ...).

## Tooling note

`pnpm-workspace.yaml` exists only to carry `allowBuilds: { esbuild: false }`;
recent pnpm versions fail `pnpm install` on unreviewed dependency build
scripts. It does not define a workspace.
