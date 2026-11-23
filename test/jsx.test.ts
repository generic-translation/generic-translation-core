import { describe, expect, it } from "vitest";
import { cleanJsxText, formatMessage, parseMessage, serializeJsx, type JsxNode } from "../src";

const text = (value: string): JsxNode => ({ type: "text", value });
const el = (...children: JsxNode[]): JsxNode => ({ type: "element", children });

describe("cleanJsxText", () => {
  it("keeps single-line text verbatim", () => {
    expect(cleanJsxText("Hello")).toBe("Hello");
    expect(cleanJsxText("  Hello  world  ")).toBe("  Hello  world  ");
    expect(cleanJsxText(" ")).toBe(" ");
    expect(cleanJsxText("")).toBe("");
  });

  it("trims and joins multi-line text", () => {
    expect(cleanJsxText("\n  Hello\n  world\n")).toBe("Hello world");
    expect(cleanJsxText("\n      Hello,\n\n\n      world!   \n    ")).toBe("Hello, world!");
  });

  it("drops whitespace-only text that contains a newline", () => {
    expect(cleanJsxText("\n    ")).toBe("");
    expect(cleanJsxText("  \n  \n  ")).toBe("");
  });

  it("preserves leading space on the first line and trailing space on the last", () => {
    expect(cleanJsxText(" Hello\n  world ")).toBe(" Hello world ");
    expect(cleanJsxText("Hello \n")).toBe("Hello");
    expect(cleanJsxText("\n Hello")).toBe("Hello");
    expect(cleanJsxText("a  \n  b")).toBe("a b");
  });

  it("turns tabs into spaces and handles CRLF / CR", () => {
    expect(cleanJsxText("a\tb")).toBe("a b");
    expect(cleanJsxText("\r\n\tHello\r\n\tworld\r\n")).toBe("Hello world");
    expect(cleanJsxText("one\rtwo")).toBe("one two");
  });

  it("keeps non-breaking spaces", () => {
    expect(cleanJsxText("\n x \n")).toBe(" x ");
  });
});

describe("serializeJsx", () => {
  it("serializes plain text", () => {
    expect(serializeJsx([text("Hello world")])).toEqual({ message: "Hello world", variables: [], tagCount: 0 });
    expect(serializeJsx([])).toEqual({ message: "", variables: [], tagCount: 0 });
  });

  it("merges adjacent text before escaping", () => {
    expect(serializeJsx([text("it'"), text("{s}")]).message).toBe("it'''{'s'}'");
    expect(formatMessage(serializeJsx([text("it'"), text("{s}")]).message)).toBe("it'{s}");
    expect(serializeJsx([text("a"), text(""), text("b")]).message).toBe("ab");
  });

  it("escapes ICU syntax in text", () => {
    const { message } = serializeJsx([text("Use {braces} & <tags> don't break")]);
    expect(message).toBe("Use '{'braces'}' & '<'tags> don't break");
    expect(formatMessage(message)).toBe("Use {braces} & <tags> don't break");
  });

  it("protects a trailing apostrophe from the following syntax", () => {
    const { message } = serializeJsx([text("the dogs'"), { type: "var", kind: "var", name: "x" }, text("'"), el(text("y"))]);
    expect(message).toBe("the dogs''{x}''<0>y</0>");
    expect(formatMessage(message, { x: "!" })).toBe("the dogs'!'y");
  });

  it("numbers elements depth-first in document order", () => {
    const result = serializeJsx([
      text("a "),
      el(text("b "), el(text("c")), el()),
      text(" d "),
      el(el(el(text("e")))),
      el(),
    ]);
    expect(result.message).toBe("a <0>b <1>c</1><2/></0> d <3><4><5>e</5></4></3><6/>");
    expect(result.tagCount).toBe(7);
  });

  it("serializes every variable kind", () => {
    const result = serializeJsx([
      { type: "var", kind: "var", name: "user" },
      text(" "),
      { type: "var", kind: "num", name: "count" },
      text(" "),
      { type: "var", kind: "currency", name: "price", currency: "EUR" },
      text(" "),
      { type: "var", kind: "currency", name: "cost" },
      text(" "),
      { type: "var", kind: "datetime", name: "when" },
    ]);
    expect(result.message).toBe(
      "{user} {count, number} {price, number, ::currency/EUR} {cost, number, ::currency/USD} {when, date, medium}",
    );
    expect(result.variables).toEqual(["user", "count", "price", "cost", "when"]);
  });

  it("auto-names unnamed variables from one counter, skipping named ones", () => {
    const result = serializeJsx([
      { type: "var", kind: "var" },
      { type: "var", kind: "num", name: "total" },
      { type: "var", kind: "num" },
      el({ type: "var", kind: "currency", currency: "GBP" }),
      { type: "var", kind: "datetime" },
    ]);
    expect(result.message).toBe("{v0}{total, number}{v1, number}<0>{v2, number, ::currency/GBP}</0>{v3, date, medium}");
    expect(result.variables).toEqual(["v0", "total", "v1", "v2", "v3"]);
  });

  it("serializes plural in the fixed order with zero as =0", () => {
    const result = serializeJsx([
      {
        type: "plural",
        branches: {
          other: [text("# items")],
          many: [text("many")],
          few: [text("few")],
          two: [text("two")],
          one: [text("one item")],
          zero: [text("nothing")],
        },
      },
    ]);
    expect(result.message).toBe(
      "{n, plural, =0 {nothing} one {one item} two {two} few {few} many {many} other {'#' items}}",
    );
    expect(result.variables).toEqual(["n"]);
  });

  it("only emits plural branches that are present and honours the name", () => {
    expect(
      serializeJsx([{ type: "plural", name: "count", branches: { one: [text("a file")], other: [text("files")] } }]).message,
    ).toBe("{count, plural, one {a file} other {files}}");
  });

  it("requires an other branch on plural", () => {
    expect(() => serializeJsx([{ type: "plural", branches: { one: [text("x")] } }])).toThrow(/other/);
  });

  it("serializes branch as select with keys in the given order", () => {
    const result = serializeJsx([
      {
        type: "branch",
        branches: { zebra: [text("Z")], apple: [text("A")] },
        fallback: [text("?")],
      },
    ]);
    expect(result.message).toBe("{branch, select, zebra {Z} apple {A} other {?}}");
    expect(result.variables).toEqual(["branch"]);
    expect(
      serializeJsx([{ type: "branch", name: "role", branches: { admin: [text("Admin")] }, fallback: [] }]).message,
    ).toBe("{role, select, admin {Admin} other {}}");
  });

  it("lets the fallback win over a branch keyed other and rejects unusable keys", () => {
    expect(
      serializeJsx([{ type: "branch", branches: { other: [text("no")], a: [text("A")] }, fallback: [text("yes")] }]).message,
    ).toBe("{branch, select, a {A} other {yes}}");
    expect(() => serializeJsx([{ type: "branch", branches: { "a b": [] }, fallback: [] }])).toThrow(/invalid branch key/);
  });

  it("continues tag and variable counters through branches in emission order", () => {
    // Authored with `other` first; emission order is one, other.
    const result = serializeJsx([
      el(text("Inbox")),
      text(": "),
      {
        type: "plural",
        name: "count",
        branches: {
          other: [el({ type: "var", kind: "num" }), text(" messages from "), { type: "var", kind: "var" }],
          one: [el(text("one")), text(" message from "), { type: "var", kind: "var" }],
        },
      },
      text(" "),
      el({ type: "var", kind: "var" }),
    ]);
    expect(result.message).toBe(
      "<0>Inbox</0>: {count, plural, one {<1>one</1> message from {v0}} other {<2>{v1, number}</2> messages from {v2}}} <3>{v3}</3>",
    );
    expect(result.variables).toEqual(["count", "v0", "v1", "v2", "v3"]);
    expect(result.tagCount).toBe(4);
  });

  it("numbers through nested plural inside branch inside element", () => {
    const result = serializeJsx([
      el(
        {
          type: "branch",
          name: "kind",
          branches: {
            team: [
              el(text("Team")),
              text(" "),
              {
                type: "plural",
                branches: {
                  zero: [el(), text("empty")],
                  one: [el(text("#")), text(" member")],
                  other: [el(text("#")), text(" members, led by "), el({ type: "var", kind: "var" })],
                },
              },
            ],
            solo: [el(text("Solo"))],
          },
          fallback: [el(), { type: "var", kind: "var" }],
        },
      ),
      el(),
    ]);
    expect(result.message).toBe(
      "<0>{kind, select, team {<1>Team</1> {n, plural, =0 {<2/>empty} one {<3>'#'</3> member} other {<4>'#'</4> members, led by <5>{v0}</5>}}} solo {<6>Solo</6>} other {<7/>{v1}}}</0><8/>",
    );
    expect(result.variables).toEqual(["kind", "n", "v0", "v1"]);
    expect(result.tagCount).toBe(9);
    expect(() => parseMessage(result.message)).not.toThrow();
  });

  it("escapes # only where it would be read as the plural number", () => {
    const hash = text("#1");
    const result = serializeJsx([
      hash,
      {
        type: "plural",
        branches: {
          other: [hash, el(hash), { type: "branch", branches: { a: [hash] }, fallback: [hash] }],
        },
      },
    ]);
    expect(result.message).toBe("#1{n, plural, other {'#'1<0>'#'1</0>{branch, select, a {#1} other {#1}}}}");
    expect(formatMessage(result.message, { n: 5, branch: "a" })).toBe("#1#1#1#1");
  });

  it("produces messages that render back to the original text", () => {
    const result = serializeJsx([
      text("You have "),
      { type: "plural", name: "n", branches: { one: [el(text("one")), text(" new message")], other: [text("many new messages")] } },
      text(", "),
      { type: "var", kind: "var", name: "name" },
      text("!"),
    ]);
    expect(formatMessage(result.message, { n: 1, name: "Ada" })).toBe("You have one new message, Ada!");
    expect(formatMessage(result.message, { n: 4, name: "Ada" })).toBe("You have many new messages, Ada!");
  });

  it("is deterministic", () => {
    const tree: JsxNode[] = [el(text("a"), { type: "var", kind: "var" }), { type: "plural", branches: { other: [el()] } }];
    expect(serializeJsx(tree)).toEqual(serializeJsx(JSON.parse(JSON.stringify(tree))));
  });
});
