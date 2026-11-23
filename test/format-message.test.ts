import { describe, expect, it } from "vitest";
import {
  extractTags,
  extractVariables,
  formatMessage,
  messagesCompatible,
  MessageSyntaxError,
  parseMessage,
  renderMessage,
} from "../src";

describe("formatMessage", () => {
  it("substitutes arguments", () => {
    expect(formatMessage("Hello {name}!", { name: "Ada" })).toBe("Hello Ada!");
    expect(formatMessage("{a}{b}{a}", { a: 1, b: true })).toBe("1true1");
  });

  it("keeps the placeholder for missing values and drops null", () => {
    expect(formatMessage("Hello {name}!")).toBe("Hello {name}!");
    expect(formatMessage("Hello {name}!", { name: null })).toBe("Hello !");
    expect(formatMessage("{n, number} {d, date}", {})).toBe("{n} {d}");
  });

  it("does not read inherited properties", () => {
    expect(formatMessage("{toString} {constructor}", {})).toBe("{toString} {constructor}");
    expect(formatMessage("{g, select, toString {bad} other {good}}", { g: "valueOf" })).toBe("good");
  });

  it("formats the spec example", () => {
    const msg = "Hello <0>{name}</0>, you have {count, plural, one {# message} other {# messages}}.";
    expect(formatMessage(msg, { name: "Ada", count: 1 })).toBe("Hello Ada, you have 1 message.");
    expect(formatMessage(msg, { name: "Ada", count: 2500 })).toBe("Hello Ada, you have 2,500 messages.");
  });

  it("formats numbers by style and locale", () => {
    expect(formatMessage("{n, number}", { n: 1234567.891 })).toBe("1,234,567.891");
    expect(formatMessage("{n, number}", { n: 1234567.891 }, { locales: "de" })).toBe("1.234.567,891");
    expect(formatMessage("{n, number, integer}", { n: 3.7 })).toBe("4");
    expect(formatMessage("{n, number, percent}", { n: 0.42 })).toBe("42%");
    expect(formatMessage("{n, number, ::percent}", { n: 0.42 })).toBe("42%");
    expect(formatMessage("{n, number, ::currency/USD}", { n: 9.5 })).toBe("$9.50");
    expect(formatMessage("{n, number, ::currency/JPY}", { n: 1200 }, { locales: "ja" })).toMatch(/[¥￥]1,200/);
    expect(formatMessage("{n, number, ::currency/EUR}", { n: 9.5 }, { locales: "fr" })).toMatch(/^9,50\s€$/);
    expect(formatMessage("{n, number, ::compact-short}", { n: 12500 })).toBe("13K");
    expect(formatMessage("{n, number, ::.00}", { n: 2 })).toBe("2.00");
    expect(formatMessage("{n, number, ::currency/USD .0#}", { n: 2 })).toBe("$2.0");
    expect(formatMessage("{n, number, ::group-off}", { n: 12345 })).toBe("12345");
    expect(formatMessage("{n, number, ::sign-always}", { n: 5 })).toBe("+5");
    expect(formatMessage("{n, number, ::unit/kilometer}", { n: 5 })).toBe("5 km");
  });

  it("accepts numeric strings and bigint, passes junk through", () => {
    expect(formatMessage("{n, number}", { n: "1234" })).toBe("1,234");
    expect(formatMessage("{n, number}", { n: 12345678901234567890n })).toBe("12,345,678,901,234,567,890");
    expect(formatMessage("{n, number}", { n: "abc" })).toBe("abc");
  });

  it("falls back to a plain number for a bad currency or unknown style", () => {
    expect(formatMessage("{n, number, ::currency/NOPE}", { n: 5 })).toBe("5");
    expect(formatMessage("{n, number, whatever}", { n: 5.5 })).toBe("5.5");
  });

  it("formats dates and times", () => {
    const d = new Date(2024, 0, 15, 13, 5, 9);
    expect(formatMessage("{d, date}", { d })).toBe("Jan 15, 2024");
    expect(formatMessage("{d, date, short}", { d })).toBe("1/15/24");
    expect(formatMessage("{d, date, medium}", { d })).toBe("Jan 15, 2024");
    expect(formatMessage("{d, date, long}", { d })).toBe("January 15, 2024");
    expect(formatMessage("{d, date, full}", { d })).toBe("Monday, January 15, 2024");
    expect(formatMessage("{d, time, short}", { d }).replace(/\s/g, " ")).toBe("1:05 PM");
    expect(formatMessage("{d, time}", { d }).replace(/\s/g, " ")).toBe("1:05:09 PM");
    expect(formatMessage("{d, date, long}", { d }, { locales: "fr" })).toBe("15 janvier 2024");
    expect(formatMessage("{d, date, long}", { d }, { locales: ["de-DE", "en"] })).toBe("15. Januar 2024");
    expect(formatMessage("{d, date, ::yMMMMd}", { d })).toBe("January 15, 2024");
    expect(formatMessage("{d, date, ::yMMM}", { d })).toBe("Jan 2024");
    expect(formatMessage("{d, date, bogus}", { d })).toBe("Jan 15, 2024");
  });

  it("accepts timestamps and ISO strings as dates", () => {
    const d = new Date(2024, 5, 1, 12);
    expect(formatMessage("{d, date, short}", { d: d.getTime() })).toBe("6/1/24");
    expect(formatMessage("{d, date, short}", { d: d.toISOString() })).toBe("6/1/24");
    expect(formatMessage("{d, date}", { d: "not a date" })).toBe("not a date");
    expect(formatMessage("{d}", { d })).toBe("Jun 1, 2024");
  });

  describe("plural", () => {
    const msg = "{n, plural, =0 {no items} one {# item} other {# items}}";
    it("selects exact matches before categories", () => {
      expect(formatMessage(msg, { n: 0 })).toBe("no items");
      expect(formatMessage(msg, { n: 1 })).toBe("1 item");
      expect(formatMessage(msg, { n: 2 })).toBe("2 items");
      expect(formatMessage("{n, plural, =1 {exactly one} one {# one} other {#}}", { n: 1 })).toBe("exactly one");
    });

    it("formats # with the locale", () => {
      expect(formatMessage(msg, { n: 12345 })).toBe("12,345 items");
      expect(formatMessage(msg, { n: 12345 }, { locales: "de" })).toBe("12.345 items");
    });

    it("applies offset to the category and to #, but not to =N", () => {
      const m =
        "{n, plural, offset:1 =0 {Nobody} =1 {{a}} one {{a} and one other} other {{a} and # others}}";
      expect(formatMessage(m, { n: 0, a: "Al" })).toBe("Nobody");
      expect(formatMessage(m, { n: 1, a: "Al" })).toBe("Al");
      expect(formatMessage(m, { n: 2, a: "Al" })).toBe("Al and one other");
      expect(formatMessage(m, { n: 5, a: "Al" })).toBe("Al and 4 others");
    });

    it("uses each locale's plural rules", () => {
      const ru = "{n, plural, one {# файл} few {# файла} many {# файлов} other {# файла}}";
      expect(formatMessage(ru, { n: 1 }, { locales: "ru" })).toBe("1 файл");
      expect(formatMessage(ru, { n: 3 }, { locales: "ru" })).toBe("3 файла");
      expect(formatMessage(ru, { n: 5 }, { locales: "ru" })).toBe("5 файлов");
      expect(formatMessage(ru, { n: 21 }, { locales: "ru" })).toBe("21 файл");
      const ar = "{n, plural, zero {z} one {o} two {t} few {f} many {m} other {x}}";
      expect([0, 1, 2, 3, 11, 100].map((n) => formatMessage(ar, { n }, { locales: "ar" })).join("")).toBe("zotfmx");
      expect(formatMessage("{n, plural, one {# 件} other {# 件}}", { n: 1 }, { locales: "ja" })).toBe("1 件");
    });

    it("falls back to other when the category has no branch or the value is unusable", () => {
      expect(formatMessage("{n, plural, other {# things}}", { n: 1 })).toBe("1 things");
      expect(formatMessage("{n, plural, one {one} other {other #}}", {})).toBe("other #");
      expect(formatMessage("{n, plural, one {one} other {other}}", { n: "abc" })).toBe("other");
    });

    it("accepts numeric strings and decimals", () => {
      expect(formatMessage(msg, { n: "1" })).toBe("1 item");
      expect(formatMessage(msg, { n: 1.5 })).toBe("1.5 items");
    });

    it("resolves # against the innermost plural", () => {
      const m = "{a, plural, other {# [{b, plural, one {# inner} other {# inners}}] #}}";
      expect(formatMessage(m, { a: 7, b: 1 })).toBe("7 [1 inner] 7");
    });
  });

  it("formats selectordinal", () => {
    const m = "{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}";
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map((n) => formatMessage(m, { n }))).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st",
    ]);
  });

  it("formats select, including fallbacks and non-string values", () => {
    const m = "{g, select, male {He} female {She} other {They}} replied";
    expect(formatMessage(m, { g: "male" })).toBe("He replied");
    expect(formatMessage(m, { g: "female" })).toBe("She replied");
    expect(formatMessage(m, { g: "x" })).toBe("They replied");
    expect(formatMessage(m, {})).toBe("They replied");
    expect(formatMessage("{ok, select, true {yes} false {no} other {?}}", { ok: true })).toBe("yes");
    expect(formatMessage("{k, select, 1 {one} other {?}}", { k: 1 })).toBe("one");
  });

  it("formats nested select / plural with arguments and tags", () => {
    const m =
      "{g, select, female {{n, plural, one {She has <0># cat</0>} other {She has <0># cats</0>}}} other {{n, plural, one {They have # cat} other {They have # cats named {names}}}}}";
    expect(formatMessage(m, { g: "female", n: 1 })).toBe("She has 1 cat");
    expect(formatMessage(m, { g: "nb", n: 3, names: "A, B, C" })).toBe("They have 3 cats named A, B, C");
  });

  describe("tags", () => {
    it("strips tags to their inner text by default", () => {
      expect(formatMessage("a <0>b <1>c</1></0> d<2/>")).toBe("a b c d");
      expect(formatMessage("<b>bold</b>")).toBe("bold");
    });
    it("applies function values", () => {
      expect(
        formatMessage("a <0>b <1>c</1></0><br/>", {
          0: (chunks: string) => `[${chunks}]`,
          1: (chunks: string) => chunks.toUpperCase(),
          br: () => "\n",
        }),
      ).toBe("a [b C]\n");
    });
    it("keeps tag and argument namespaces apart for functions", () => {
      expect(formatMessage("{b}", { b: () => "x" })).toBe("");
    });
  });

  it("returns STRING data untouched", () => {
    expect(formatMessage("{not icu <", {}, { dataFormat: "STRING" })).toBe("{not icu <");
  });

  it("throws MessageSyntaxError for invalid ICU", () => {
    expect(() => formatMessage("{oops")).toThrow(MessageSyntaxError);
  });

  it("stringifies objects in arguments", () => {
    expect(formatMessage("{a}", { a: ["x", "y"] })).toBe("x,y");
  });
});

describe("renderMessage", () => {
  type El = { tag: string; children: (string | El)[]; index: number };
  const tag = (name: string, children: (string | El)[], index: number): El => ({ tag: name, children, index });

  it("returns merged strings and tag results", () => {
    const out = renderMessage<El>("Hello <0>{name}</0>, bye <1/>!", { name: "Ada" }, { tag });
    expect(out).toEqual([
      "Hello ",
      { tag: "0", children: ["Ada"], index: 0 },
      ", bye ",
      { tag: "1", children: [], index: 1 },
      "!",
    ]);
  });

  it("merges adjacent text produced by different nodes", () => {
    expect(renderMessage("a{b}c{n, plural, other {#d}}", { b: "B", n: 1 }, { tag })).toEqual(["aBc1d"]);
  });

  it("numbers tag calls in document order, parents before children", () => {
    const seen: [string, number][] = [];
    renderMessage("<a><b>x</b></a><c/>", {}, {
      tag: (name, _children, index) => {
        seen.push([name, index]);
        return "";
      },
    });
    expect(seen.sort((x, y) => x[1] - y[1])).toEqual([["a", 0], ["b", 1], ["c", 2]]);
  });

  it("only renders the selected branch", () => {
    const out = renderMessage<El>(
      "{n, plural, one {<0>one</0>} other {<1>#</1> items}}",
      { n: 3 },
      { tag, locales: "en" },
    );
    expect(out).toEqual([{ tag: "1", children: ["3"], index: 0 }, " items"]);
  });

  it("passes rich argument values through untouched", () => {
    const rich = { $$typeof: "element" };
    const out = renderMessage<object>("a {x} b", { x: rich }, { tag: () => "" });
    expect(out).toEqual(["a ", rich, " b"]);
    expect(out[1]).toBe(rich);
  });

  it("lets the tag callback return strings, which merge", () => {
    expect(renderMessage("a<0>b</0>c", {}, { tag: (_n, children) => children.join("").toUpperCase() })).toEqual(["aBc"]);
  });

  it("accepts a pre-parsed AST and honours locales", () => {
    const ast = parseMessage("{n, number}");
    expect(renderMessage(ast, { n: 1234.5 }, { tag, locales: "de" })).toEqual(["1.234,5"]);
  });

  it("returns an empty list for an empty message", () => {
    expect(renderMessage("", {}, { tag })).toEqual([]);
  });
});

describe("extractVariables / extractTags", () => {
  it("lists variables with types in order of first appearance", () => {
    expect(
      extractVariables(
        "{name} <0>{count, plural, one {# {thing}} other {{price, number, ::currency/USD}}}</0> {when, date, short} {t, time} {g, select, other {{name}}} {o, selectordinal, other {#}}",
      ),
    ).toEqual([
      { name: "name", type: "argument" },
      { name: "count", type: "plural" },
      { name: "thing", type: "argument" },
      { name: "price", type: "number" },
      { name: "when", type: "date" },
      { name: "t", type: "time" },
      { name: "g", type: "select" },
      { name: "o", type: "selectordinal" },
    ]);
  });

  it("prefers the specific type when a name is reused", () => {
    expect(extractVariables("{n} {n, number}")).toEqual([{ name: "n", type: "number" }]);
  });

  it("lists distinct tags", () => {
    expect(extractTags("<0>a<1/></0> {n, plural, one {<2>x</2>} other {<2>y</2><b>z</b>}}")).toEqual(["0", "1", "2", "b"]);
    expect(extractTags("no tags")).toEqual([]);
  });

  it("throws on invalid messages", () => {
    expect(() => extractVariables("{")).toThrow(MessageSyntaxError);
    expect(() => extractTags("<0>")).toThrow(MessageSyntaxError);
  });
});

describe("messagesCompatible", () => {
  const source = "Hello <0>{name}</0>, you have {count, plural, one {# message} other {# messages}}.";

  it("accepts a faithful translation", () => {
    expect(
      messagesCompatible(source, "Hola <0>{name}</0>, tienes {count, plural, one {# mensaje} other {# mensajes}}."),
    ).toEqual({ ok: true, problems: [] });
  });

  it("accepts reordering and different plural branches", () => {
    expect(messagesCompatible(source, "{count, plural, other {#件}}、<0>{name}</0>さん").ok).toBe(true);
  });

  it("reports missing and unexpected variables and tags", () => {
    const res = messagesCompatible(source, "Hola <1>{nombre}</1>");
    expect(res.ok).toBe(false);
    expect(res.problems).toEqual([
      "Missing variable {name}",
      "Missing variable {count}",
      "Unexpected variable {nombre}",
      "Missing tag <0>",
      "Unexpected tag <1>",
    ]);
  });

  it("reports unparsable input", () => {
    expect(messagesCompatible(source, "Hola {name").problems[0]).toMatch(/^Translation is not a valid message/);
    expect(messagesCompatible("{", "x").problems[0]).toMatch(/^Source is not a valid message/);
  });
});
