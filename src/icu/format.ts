import type { DataFormat, LocalesArgument } from "../constants";
import { dateTimeFormatter, numberFormatter, pluralRules } from "../intl-cache";
import { parseMessage, type MessageNode } from "./parser";

const astCache = new Map<string, MessageNode[]>();
const AST_CACHE_LIMIT = 2000;

function parseCached(message: string): MessageNode[] {
  let ast = astCache.get(message);
  if (!ast) {
    ast = parseMessage(message);
    if (astCache.size >= AST_CACHE_LIMIT) astCache.clear();
    astCache.set(message, ast);
  }
  return ast;
}

// ---------------------------------------------------------------------------
// styles
// ---------------------------------------------------------------------------

/** Translate an ICU number style or `::skeleton` into Intl.NumberFormat options. */
export function numberStyleToOptions(style: string | undefined): Intl.NumberFormatOptions {
  if (!style) return {};
  if (!style.startsWith("::")) {
    switch (style) {
      case "integer":
        return { maximumFractionDigits: 0 };
      case "percent":
        return { style: "percent" };
      case "compact":
        return { notation: "compact" };
      default:
        return {};
    }
  }
  const options: Intl.NumberFormatOptions = {};
  for (const token of style.slice(2).trim().split(/\s+/)) {
    if (!token) continue;
    const slash = token.indexOf("/");
    const stem = slash === -1 ? token : token.slice(0, slash);
    const arg = slash === -1 ? "" : token.slice(slash + 1);
    switch (stem) {
      case "currency":
        if (arg) {
          options.style = "currency";
          options.currency = arg.toUpperCase();
        }
        break;
      case "percent":
      case "%":
        options.style = "percent";
        break;
      case "unit":
      case "measure-unit":
        if (arg) {
          options.style = "unit";
          // "measure-unit/length-meter" -> "meter"
          options.unit = stem === "measure-unit" ? arg.replace(/^[a-z]+-/, "") : arg;
        }
        break;
      case "compact-short":
      case "K":
        options.notation = "compact";
        options.compactDisplay = "short";
        break;
      case "compact-long":
      case "KK":
        options.notation = "compact";
        options.compactDisplay = "long";
        break;
      case "scientific":
        options.notation = "scientific";
        break;
      case "engineering":
        options.notation = "engineering";
        break;
      case "integer":
      case "precision-integer":
        options.maximumFractionDigits = 0;
        break;
      case "group-off":
      case ",_":
        options.useGrouping = false;
        break;
      case "sign-always":
      case "+!":
        options.signDisplay = "always";
        break;
      case "sign-never":
      case "+_":
        options.signDisplay = "never";
        break;
      case "sign-except-zero":
      case "+?":
        options.signDisplay = "exceptZero";
        break;
      case "unit-width-narrow":
        options.unitDisplay = "narrow";
        options.currencyDisplay = "narrowSymbol";
        break;
      case "unit-width-short":
        options.unitDisplay = "short";
        options.currencyDisplay = "symbol";
        break;
      case "unit-width-full-name":
        options.unitDisplay = "long";
        options.currencyDisplay = "name";
        break;
      case "unit-width-iso-code":
        options.currencyDisplay = "code";
        break;
      default: {
        // Fraction precision: ".00", ".0#", ".##"
        const precision = /^\.(0*)(#*)$/.exec(token);
        if (precision) {
          options.minimumFractionDigits = precision[1]!.length;
          options.maximumFractionDigits = precision[1]!.length + precision[2]!.length;
        }
      }
    }
  }
  return options;
}

const DATE_STYLES = /* @__PURE__ */ new Set(["short", "medium", "long", "full"]);

function dateSkeletonToOptions(skeleton: string): Intl.DateTimeFormatOptions {
  const options: Intl.DateTimeFormatOptions = {};
  const runs = skeleton.match(/([A-Za-z])\1*/g) ?? [];
  for (const run of runs) {
    const len = run.length;
    switch (run[0]) {
      case "G":
        options.era = len === 4 ? "long" : len === 5 ? "narrow" : "short";
        break;
      case "y":
        options.year = len === 2 ? "2-digit" : "numeric";
        break;
      case "M":
      case "L":
        options.month = (["numeric", "2-digit", "short", "long", "narrow"] as const)[len - 1] ?? "long";
        break;
      case "d":
        options.day = len === 2 ? "2-digit" : "numeric";
        break;
      case "E":
        options.weekday = len === 4 ? "long" : len === 5 ? "narrow" : "short";
        break;
      case "h":
        options.hour = len === 2 ? "2-digit" : "numeric";
        options.hour12 = true;
        break;
      case "H":
        options.hour = len === 2 ? "2-digit" : "numeric";
        options.hourCycle = "h23";
        break;
      case "j":
        options.hour = len === 2 ? "2-digit" : "numeric";
        break;
      case "m":
        options.minute = len === 2 ? "2-digit" : "numeric";
        break;
      case "s":
        options.second = len === 2 ? "2-digit" : "numeric";
        break;
      case "z":
        options.timeZoneName = len === 4 ? "long" : "short";
        break;
      default:
        break;
    }
  }
  return options;
}

/** Translate an ICU date/time style or `::skeleton` into Intl.DateTimeFormat options. */
export function dateStyleToOptions(kind: "date" | "time", style: string | undefined): Intl.DateTimeFormatOptions {
  if (style && style.startsWith("::")) {
    const options = dateSkeletonToOptions(style.slice(2));
    if (Object.keys(options).length) return options;
  }
  const width = (style && DATE_STYLES.has(style) ? style : "medium") as "short" | "medium" | "long" | "full";
  return kind === "date" ? { dateStyle: width } : { timeStyle: width };
}

// ---------------------------------------------------------------------------
// rendering
// ---------------------------------------------------------------------------

export interface RenderOptions<T> {
  locales?: LocalesArgument;
  /**
   * Called for every tag. `children` is the already-rendered tag body,
   * `index` counts tags in the order they are rendered (0-based), which makes
   * it usable as a React key.
   */
  tag: (name: string, children: (string | T)[], index: number) => T | string;
}

interface RenderState<T> {
  values: Record<string, unknown>;
  locales: LocalesArgument | undefined;
  tag: RenderOptions<T>["tag"];
  tagIndex: number;
}

function has(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function lookup(values: Record<string, unknown>, name: string): unknown {
  return has(values, name) ? values[name] : undefined;
}

function push<T>(out: (string | T)[], piece: string | T): void {
  if (typeof piece === "string") {
    if (piece === "") return;
    const last = out.length - 1;
    if (last >= 0 && typeof out[last] === "string") {
      out[last] = (out[last] as string) + piece;
      return;
    }
  }
  out.push(piece);
}

function formatNumberValue(value: unknown, style: string | undefined, locales: LocalesArgument | undefined): string {
  const num = typeof value === "number" || typeof value === "bigint" ? value : Number(value);
  if (typeof num === "number" && Number.isNaN(num)) return String(value);
  const options = numberStyleToOptions(style);
  try {
    return numberFormatter(locales, options).format(num);
  } catch {
    // e.g. an invalid currency code in the skeleton
    return numberFormatter(locales).format(num);
  }
}

function formatDateValue(
  kind: "date" | "time",
  value: unknown,
  style: string | undefined,
  locales: LocalesArgument | undefined,
): string {
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return String(value);
  try {
    return dateTimeFormatter(locales, dateStyleToOptions(kind, style)).format(date);
  } catch {
    return dateTimeFormatter(locales, dateStyleToOptions(kind, undefined)).format(date);
  }
}

function renderNodes<T>(
  nodes: MessageNode[],
  state: RenderState<T>,
  pound: number | null,
  out: (string | T)[],
): void {
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        push(out, node.value);
        break;

      case "pound":
        push(out, pound === null ? "#" : numberFormatter(state.locales).format(pound));
        break;

      case "argument": {
        const value = lookup(state.values, node.name);
        if (value === undefined) {
          // Keep the placeholder visible so a missing value is easy to spot.
          push(out, `{${node.name}}`);
        } else if (value === null) {
          // nothing
        } else if (typeof value === "string") {
          push(out, value);
        } else if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
          push(out, String(value));
        } else if (value instanceof Date) {
          push(out, formatDateValue("date", value, undefined, state.locales));
        } else {
          // Rich values (e.g. React elements) pass through untouched.
          out.push(value as T);
        }
        break;
      }

      case "number": {
        const value = lookup(state.values, node.name);
        if (value === undefined) push(out, `{${node.name}}`);
        else if (value !== null) push(out, formatNumberValue(value, node.style, state.locales));
        break;
      }

      case "date":
      case "time": {
        const value = lookup(state.values, node.name);
        if (value === undefined) push(out, `{${node.name}}`);
        else if (value !== null) push(out, formatDateValue(node.type, value, node.style, state.locales));
        break;
      }

      case "plural":
      case "selectordinal": {
        const raw = lookup(state.values, node.name);
        const num = typeof raw === "number" ? raw : raw === undefined || raw === null || raw === "" ? NaN : Number(raw);
        let branch: MessageNode[] | undefined;
        let nextPound: number | null = null;
        if (!Number.isNaN(num)) {
          nextPound = num - node.offset;
          if (has(node.options, `=${num}`)) {
            branch = node.options[`=${num}`];
          } else {
            const category = pluralRules(state.locales, {
              type: node.type === "plural" ? "cardinal" : "ordinal",
            }).select(nextPound);
            if (has(node.options, category)) branch = node.options[category];
          }
        }
        renderNodes(branch ?? node.options.other ?? [], state, nextPound, out);
        break;
      }

      case "select": {
        const raw = lookup(state.values, node.name);
        const key = raw === undefined || raw === null ? "other" : String(raw);
        const branch = has(node.options, key) ? node.options[key] : node.options.other;
        // "#" is not special in a select, but an enclosing plural's value still applies to nested plurals only.
        renderNodes(branch ?? [], state, null, out);
        break;
      }

      case "tag": {
        const index = state.tagIndex++;
        const children: (string | T)[] = [];
        renderNodes(node.children, state, pound, children);
        const rendered = state.tag(node.name, children, index);
        if (typeof rendered === "string") push(out, rendered);
        else out.push(rendered);
        break;
      }
    }
  }
}

/**
 * Generic renderer: walks a message and returns a list of strings and
 * whatever the `tag` callback produces (`T`). Adjacent strings are merged.
 * Argument values that are not primitives or Dates are passed through as `T`.
 *
 * @throws MessageSyntaxError when given an unparsable string.
 */
export function renderMessage<T>(
  message: string | MessageNode[],
  values: Record<string, unknown>,
  opts: RenderOptions<T>,
): (string | T)[] {
  const nodes = typeof message === "string" ? parseCached(message) : message;
  const out: (string | T)[] = [];
  renderNodes(nodes, { values: values ?? {}, locales: opts.locales, tag: opts.tag, tagIndex: 0 }, null, out);
  return out;
}

/**
 * Format a message to a plain string.
 *
 * Tags are reduced to their inner text unless `values[tagName]` is a function
 * `(chunks: string) => string`, in which case its result is used.
 * With `dataFormat: "STRING"` the message is returned untouched.
 *
 * @throws MessageSyntaxError when the message is not valid ICU.
 */
export function formatMessage(
  message: string,
  values?: Record<string, unknown>,
  opts?: { locales?: LocalesArgument; dataFormat?: DataFormat },
): string {
  if (opts?.dataFormat === "STRING") return message;
  const vals = values ?? {};
  const parts = renderMessage<string>(message, stringifyValues(vals), {
    locales: opts?.locales,
    tag: (name, children) => {
      const inner = children.join("");
      const handler = lookup(vals, name);
      return typeof handler === "function" ? String((handler as (chunks: string) => unknown)(inner)) : inner;
    },
  });
  return parts.join("");
}

/** formatMessage always yields strings, so coerce rich argument values up front. */
function stringifyValues(values: Record<string, unknown>): Record<string, unknown> {
  let copy: Record<string, unknown> | undefined;
  for (const key of Object.keys(values)) {
    const value = values[key];
    if (value !== null && (typeof value === "object" || typeof value === "function" || typeof value === "symbol") && !(value instanceof Date)) {
      copy ??= { ...values };
      copy[key] = typeof value === "function" ? "" : String(value);
    }
  }
  return copy ?? values;
}

// ---------------------------------------------------------------------------
// inspection
// ---------------------------------------------------------------------------

function walk(nodes: MessageNode[], visit: (node: MessageNode) => void): void {
  for (const node of nodes) {
    visit(node);
    if (node.type === "tag") walk(node.children, visit);
    else if (node.type === "plural" || node.type === "selectordinal" || node.type === "select") {
      for (const key of Object.keys(node.options)) walk(node.options[key]!, visit);
    }
  }
}

/**
 * List the variables a message uses, in order of first appearance.
 * `type` is one of `argument`, `number`, `date`, `time`, `plural`,
 * `selectordinal`, `select`. A name used several ways reports its first
 * non-`argument` type.
 */
export function extractVariables(message: string): { name: string; type: string }[] {
  const found = new Map<string, { name: string; type: string }>();
  walk(parseCached(message), (node) => {
    if (node.type === "text" || node.type === "tag" || node.type === "pound") return;
    const existing = found.get(node.name);
    if (!existing) found.set(node.name, { name: node.name, type: node.type });
    else if (existing.type === "argument" && node.type !== "argument") existing.type = node.type;
  });
  return [...found.values()];
}

/** List the distinct tag names a message uses, in order of first appearance. */
export function extractTags(message: string): string[] {
  const found = new Set<string>();
  walk(parseCached(message), (node) => {
    if (node.type === "tag") found.add(node.name);
  });
  return [...found];
}

/**
 * Check that a translation can stand in for its source: it must parse, and
 * use exactly the same set of variable names and tag names. Variable *types*
 * may differ (a language without plural forms may legitimately turn a
 * `plural` into a plain argument).
 */
export function messagesCompatible(source: string, translation: string): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  let sourceVars: string[];
  let sourceTags: string[];
  try {
    sourceVars = extractVariables(source).map((v) => v.name);
    sourceTags = extractTags(source);
  } catch (err) {
    return { ok: false, problems: [`Source is not a valid message: ${(err as Error).message}`] };
  }
  let targetVars: string[];
  let targetTags: string[];
  try {
    targetVars = extractVariables(translation).map((v) => v.name);
    targetTags = extractTags(translation);
  } catch (err) {
    return { ok: false, problems: [`Translation is not a valid message: ${(err as Error).message}`] };
  }
  for (const name of sourceVars) {
    if (!targetVars.includes(name)) problems.push(`Missing variable {${name}}`);
  }
  for (const name of targetVars) {
    if (!sourceVars.includes(name)) problems.push(`Unexpected variable {${name}}`);
  }
  for (const name of sourceTags) {
    if (!targetTags.includes(name)) problems.push(`Missing tag <${name}>`);
  }
  for (const name of targetTags) {
    if (!sourceTags.includes(name)) problems.push(`Unexpected tag <${name}>`);
  }
  return { ok: problems.length === 0, problems };
}
