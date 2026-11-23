export interface TextNode {
  type: "text";
  value: string;
}
/** `{name}` */
export interface ArgumentNode {
  type: "argument";
  name: string;
}
/** `{name, number}` / `{name, number, percent}` / `{name, number, ::currency/USD}` */
export interface NumberNode {
  type: "number";
  name: string;
  style?: string;
}
/** `{name, date}` / `{name, date, short}` */
export interface DateNode {
  type: "date";
  name: string;
  style?: string;
}
/** `{name, time}` / `{name, time, short}` */
export interface TimeNode {
  type: "time";
  name: string;
  style?: string;
}
/** `{name, plural, offset:1 =0 {..} one {..} other {..}}` */
export interface PluralNode {
  type: "plural";
  name: string;
  offset: number;
  /** Keys are `=N` or a plural category; `other` is always present. */
  options: Record<string, MessageNode[]>;
}
/** `{name, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}` */
export interface SelectOrdinalNode {
  type: "selectordinal";
  name: string;
  offset: number;
  options: Record<string, MessageNode[]>;
}
/** `{name, select, a {..} other {..}}` */
export interface SelectNode {
  type: "select";
  name: string;
  /** `other` is always present. */
  options: Record<string, MessageNode[]>;
}
/** `<0>..</0>`, `<b>..</b>` or self-closing `<1/>` */
export interface TagNode {
  type: "tag";
  name: string;
  children: MessageNode[];
  selfClosing: boolean;
}
/** `#` inside a plural / selectordinal branch */
export interface PoundNode {
  type: "pound";
}

export type MessageNode =
  | TextNode
  | ArgumentNode
  | NumberNode
  | DateNode
  | TimeNode
  | PluralNode
  | SelectOrdinalNode
  | SelectNode
  | TagNode
  | PoundNode;

/** Thrown by `parseMessage`. `position` is the 0-based UTF-16 offset of the problem. */
export class MessageSyntaxError extends Error {
  position: number;
  /** The error text without the position suffix. */
  reason: string;
  /** The message that failed to parse. */
  source: string;

  constructor(reason: string, position: number, source: string) {
    super(`${reason} (at position ${position})`);
    this.name = "MessageSyntaxError";
    this.reason = reason;
    this.position = position;
    this.source = source;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const PLURAL_CATEGORIES = /* @__PURE__ */ new Set(["zero", "one", "two", "few", "many", "other"]);
const TAG_NAME = "(\\d+|[A-Za-z_][A-Za-z0-9_.-]*)";
const OPEN_TAG = /* @__PURE__ */ new RegExp(`<${TAG_NAME}\\s*(/?)>`, "y");
const CLOSE_TAG = /* @__PURE__ */ new RegExp(`</\\s*${TAG_NAME}\\s*>`, "y");
const ARG_NAME = /^[\p{L}\p{N}_$][\p{L}\p{N}_$.-]*$/u;

interface Context {
  /** Brace nesting depth; > 0 means a `}` ends the current sub-message. */
  depth: number;
  /** Directly inside a plural / selectordinal branch, where `#` is special. */
  plural: boolean;
  /** Inside a tag body, where a closing tag ends the current sub-message. */
  inTag: boolean;
}

class Parser {
  private pos = 0;

  constructor(private readonly src: string) {}

  parse(): MessageNode[] {
    const nodes = this.parseNodes({ depth: 0, plural: false, inTag: false });
    if (this.pos < this.src.length) {
      // parseNodes only stops early on something it cannot consume at top level.
      this.fail(this.src[this.pos] === "}" ? "Unexpected '}'" : "Unexpected closing tag");
    }
    return nodes;
  }

  private fail(reason: string, position: number = this.pos): never {
    throw new MessageSyntaxError(reason, position, this.src);
  }

  private match(re: RegExp): RegExpExecArray | null {
    re.lastIndex = this.pos;
    return re.exec(this.src);
  }

  private skipWhitespace(): void {
    while (this.pos < this.src.length && /\s/.test(this.src[this.pos]!)) this.pos++;
  }

  private parseNodes(ctx: Context): MessageNode[] {
    const src = this.src;
    const nodes: MessageNode[] = [];
    let text = "";
    const flush = () => {
      if (text) {
        nodes.push({ type: "text", value: text });
        text = "";
      }
    };

    while (this.pos < src.length) {
      const ch = src[this.pos]!;

      if (ch === "{") {
        flush();
        nodes.push(this.parseArgument(ctx));
        continue;
      }

      if (ch === "}") {
        if (ctx.depth > 0) break;
        this.fail("Unexpected '}'");
      }

      if (ch === "#" && ctx.plural) {
        flush();
        nodes.push({ type: "pound" });
        this.pos++;
        continue;
      }

      if (ch === "<") {
        const close = this.match(CLOSE_TAG);
        if (close) {
          if (ctx.inTag) break;
          this.fail(`Unexpected closing tag </${close[1]}>`);
        }
        const open = this.match(OPEN_TAG);
        if (open) {
          flush();
          nodes.push(this.parseTag(open, ctx));
          continue;
        }
        // A lone "<" that is not part of a tag is plain text ("a < b").
        text += ch;
        this.pos++;
        continue;
      }

      if (ch === "'") {
        const next = src[this.pos + 1];
        if (next === "'") {
          text += "'";
          this.pos += 2;
          continue;
        }
        if (next === "{" || next === "}" || next === "<" || (next === "#" && ctx.plural)) {
          // Quoted literal: runs to the next lone apostrophe (or end of message).
          this.pos++;
          while (this.pos < src.length) {
            const q = src[this.pos]!;
            if (q === "'") {
              if (src[this.pos + 1] === "'") {
                text += "'";
                this.pos += 2;
                continue;
              }
              this.pos++;
              break;
            }
            text += q;
            this.pos++;
          }
          continue;
        }
        text += "'";
        this.pos++;
        continue;
      }

      text += ch;
      this.pos++;
    }

    flush();
    return nodes;
  }

  private parseTag(open: RegExpExecArray, ctx: Context): TagNode {
    const start = this.pos;
    const name = open[1]!;
    this.pos += open[0].length;
    if (open[2] === "/") {
      return { type: "tag", name, children: [], selfClosing: true };
    }
    const children = this.parseNodes({ depth: ctx.depth, plural: ctx.plural, inTag: true });
    const close = this.match(CLOSE_TAG);
    if (!close) this.fail(`Unclosed tag <${name}>`, start);
    if (close[1] !== name) {
      this.fail(`Mismatched closing tag: expected </${name}> but found </${close[1]}>`);
    }
    this.pos += close[0].length;
    return { type: "tag", name, children, selfClosing: false };
  }

  private parseArgument(ctx: Context): MessageNode {
    const src = this.src;
    const start = this.pos;
    const unclosed = (): never => this.fail("Unclosed argument: expected '}'", start);

    this.pos++; // {
    this.skipWhitespace();
    const nameStart = this.pos;
    while (this.pos < src.length && !/[\s,{}]/.test(src[this.pos]!)) this.pos++;
    const name = src.slice(nameStart, this.pos);
    if (!name) {
      if (this.pos >= src.length) unclosed();
      this.fail("Expected an argument name", nameStart);
    }
    if (!ARG_NAME.test(name)) this.fail(`Invalid argument name "${name}"`, nameStart);
    this.skipWhitespace();
    if (this.pos >= src.length) unclosed();
    if (src[this.pos] === "}") {
      this.pos++;
      return { type: "argument", name };
    }
    if (src[this.pos] !== ",") this.fail("Expected ',' or '}' after argument name");
    this.pos++;
    this.skipWhitespace();

    const typeStart = this.pos;
    while (this.pos < src.length && /[A-Za-z]/.test(src[this.pos]!)) this.pos++;
    const type = src.slice(typeStart, this.pos);
    if (!type) {
      if (this.pos >= src.length) unclosed();
      this.fail("Expected an argument type", typeStart);
    }
    this.skipWhitespace();
    if (this.pos >= src.length) unclosed();

    switch (type) {
      case "number":
      case "date":
      case "time": {
        if (src[this.pos] === "}") {
          this.pos++;
          return { type, name };
        }
        if (src[this.pos] !== ",") this.fail(`Expected ',' or '}' after "${type}"`);
        this.pos++;
        const style = this.parseStyle(unclosed);
        return style ? { type, name, style } : { type, name };
      }
      case "plural":
      case "selectordinal":
      case "select": {
        if (src[this.pos] !== ",") this.fail(`Expected ',' after "${type}"`);
        this.pos++;
        return this.parseOptions(type, name, ctx, start);
      }
      default:
        return this.fail(`Unknown argument type "${type}"`, typeStart);
    }
  }

  /** Reads a number/date/time style up to (and including) the closing brace. */
  private parseStyle(unclosed: () => never): string {
    const src = this.src;
    let style = "";
    let depth = 0;
    while (this.pos < src.length) {
      const ch = src[this.pos]!;
      if (ch === "'") {
        if (src[this.pos + 1] === "'") {
          style += "'";
          this.pos += 2;
          continue;
        }
        const end = src.indexOf("'", this.pos + 1);
        if (end === -1) return unclosed();
        style += src.slice(this.pos + 1, end);
        this.pos = end + 1;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        if (depth === 0) {
          this.pos++;
          return style.trim();
        }
        depth--;
      }
      style += ch;
      this.pos++;
    }
    return unclosed();
  }

  private parseOptions(
    type: "plural" | "selectordinal" | "select",
    name: string,
    ctx: Context,
    start: number,
  ): MessageNode {
    const src = this.src;
    const isPlural = type !== "select";
    const options: Record<string, MessageNode[]> = Object.create(null);
    let offset = 0;
    let count = 0;

    this.skipWhitespace();
    if (isPlural && src.startsWith("offset:", this.pos)) {
      this.pos += 7;
      this.skipWhitespace();
      const numStart = this.pos;
      while (this.pos < src.length && /[0-9]/.test(src[this.pos]!)) this.pos++;
      if (this.pos === numStart) this.fail("Expected an integer after 'offset:'", numStart);
      offset = Number(src.slice(numStart, this.pos));
    }

    for (;;) {
      this.skipWhitespace();
      if (this.pos >= src.length) this.fail("Unclosed argument: expected '}'", start);
      if (src[this.pos] === "}") {
        this.pos++;
        break;
      }
      const keyStart = this.pos;
      while (this.pos < src.length && !/[\s{}]/.test(src[this.pos]!)) this.pos++;
      const key = src.slice(keyStart, this.pos);
      if (!key) this.fail(`Expected a ${type} option key`, keyStart);
      if (isPlural && !PLURAL_CATEGORIES.has(key) && !/^=\d+$/.test(key)) {
        this.fail(
          `Invalid ${type} key "${key}": expected zero, one, two, few, many, other or =N`,
          keyStart,
        );
      }
      if (!isPlural && /[,'<>#]/.test(key)) this.fail(`Invalid select key "${key}"`, keyStart);
      if (key in options) this.fail(`Duplicate ${type} key "${key}"`, keyStart);
      this.skipWhitespace();
      if (src[this.pos] !== "{") {
        this.fail(`Expected '{' after ${type} key "${key}"`);
      }
      const branchStart = this.pos;
      this.pos++;
      const children = this.parseNodes({ depth: ctx.depth + 1, plural: isPlural, inTag: false });
      if (this.pos >= src.length) this.fail(`Unclosed ${type} branch "${key}"`, branchStart);
      if (src[this.pos] !== "}") {
        this.fail("Unexpected closing tag");
      }
      this.pos++;
      options[key] = children;
      count++;
    }

    if (count === 0) this.fail(`A ${type} argument needs at least an "other" branch`, start);
    if (!("other" in options)) this.fail(`Missing required "other" branch in ${type}`, start);

    // Plain objects are friendlier to consumers than null-prototype ones.
    const plain: Record<string, MessageNode[]> = { ...options };
    return isPlural ? { type, name, offset, options: plain } : { type: "select", name, options: plain };
  }
}

/**
 * Parse an ICU MessageFormat string (with tags) into an AST.
 * @throws MessageSyntaxError with the offending `position`.
 */
export function parseMessage(message: string): MessageNode[] {
  if (typeof message !== "string") {
    throw new MessageSyntaxError("Message must be a string", 0, String(message));
  }
  return new Parser(message).parse();
}

/** Non-throwing syntax check. */
export function validateMessage(message: string): { valid: boolean; error?: string } {
  try {
    parseMessage(message);
    return { valid: true };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface EscapeOptions {
  /** Also escape `#`, which is only special directly inside a plural branch. */
  inPlural?: boolean;
}

/**
 * Escape literal text so it survives `parseMessage` unchanged. `{`, `}` and `<`
 * are wrapped in apostrophes; apostrophes are doubled only where they would
 * otherwise be ambiguous, so ordinary prose ("don't") is left alone.
 */
export function escapeMessage(text: string, opts?: EscapeOptions): string {
  const inPlural = opts?.inPlural === true;
  const isSpecial = (ch: string | undefined) =>
    ch === "{" || ch === "}" || ch === "<" || (inPlural && ch === "#");
  let out = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (isSpecial(ch)) {
      if (!quoted) {
        out += "'";
        quoted = true;
      }
      out += ch;
    } else if (ch === "'") {
      if (quoted) {
        out += "''";
      } else {
        const next = text[i + 1];
        // "#" is included regardless of inPlural so the result is safe in either context.
        out += next === undefined || next === "'" || next === "#" || isSpecial(next) ? "''" : "'";
      }
    } else {
      if (quoted) {
        out += "'";
        quoted = false;
      }
      out += ch;
    }
  }
  if (quoted) out += "'";
  return out;
}
