import { describe, expect, it } from "vitest";
import { escapeMessage, formatMessage, MessageSyntaxError, parseMessage, validateMessage } from "../src";

function errorOf(message: string): MessageSyntaxError {
  try {
    parseMessage(message);
  } catch (err) {
    return err as MessageSyntaxError;
  }
  throw new Error(`expected ${JSON.stringify(message)} to fail`);
}

describe("parseMessage", () => {
  it("parses plain text and empty messages", () => {
    expect(parseMessage("")).toEqual([]);
    expect(parseMessage("Hello")).toEqual([{ type: "text", value: "Hello" }]);
  });

  it("parses simple arguments with flexible whitespace", () => {
    expect(parseMessage("Hi {name}!")).toEqual([
      { type: "text", value: "Hi " },
      { type: "argument", name: "name" },
      { type: "text", value: "!" },
    ]);
    expect(parseMessage("{  user_name  }")).toEqual([{ type: "argument", name: "user_name" }]);
    expect(parseMessage("{0}{v1}{a.b}")).toEqual([
      { type: "argument", name: "0" },
      { type: "argument", name: "v1" },
      { type: "argument", name: "a.b" },
    ]);
  });

  it("parses number, date and time with and without styles", () => {
    expect(parseMessage("{n, number}")).toEqual([{ type: "number", name: "n" }]);
    expect(parseMessage("{n,number,percent}")).toEqual([{ type: "number", name: "n", style: "percent" }]);
    expect(parseMessage("{n, number, ::currency/USD}")).toEqual([{ type: "number", name: "n", style: "::currency/USD" }]);
    expect(parseMessage("{n, number, ::currency/EUR .00 }")).toEqual([{ type: "number", name: "n", style: "::currency/EUR .00" }]);
    expect(parseMessage("{d, date, short}")).toEqual([{ type: "date", name: "d", style: "short" }]);
    expect(parseMessage("{d, date}")).toEqual([{ type: "date", name: "d" }]);
    expect(parseMessage("{d, time, full}")).toEqual([{ type: "time", name: "d", style: "full" }]);
    expect(parseMessage("{d, date, }")).toEqual([{ type: "date", name: "d" }]);
  });

  it("parses plural with exact matches, offset and pound", () => {
    const [node] = parseMessage("{n, plural, offset:1 =0 {none} one {# item} other {# items}}");
    expect(node).toEqual({
      type: "plural",
      name: "n",
      offset: 1,
      options: {
        "=0": [{ type: "text", value: "none" }],
        one: [{ type: "pound" }, { type: "text", value: " item" }],
        other: [{ type: "pound" }, { type: "text", value: " items" }],
      },
    });
    expect(Object.keys((node as { options: object }).options)).toEqual(["=0", "one", "other"]);
  });

  it("parses plural written across lines", () => {
    const [node] = parseMessage(`{count, plural,
      one {one}
      other {many}
    }`);
    expect(node).toMatchObject({ type: "plural", offset: 0 });
  });

  it("parses selectordinal and select", () => {
    expect(parseMessage("{n, selectordinal, one {#st} other {#th}}")[0]).toMatchObject({
      type: "selectordinal",
      name: "n",
      offset: 0,
    });
    expect(parseMessage("{g, select, male {he} female {she} other {they}}")[0]).toEqual({
      type: "select",
      name: "g",
      options: {
        male: [{ type: "text", value: "he" }],
        female: [{ type: "text", value: "she" }],
        other: [{ type: "text", value: "they" }],
      },
    });
  });

  it("treats # as text outside plural and directly inside select", () => {
    expect(parseMessage("#1 fan")).toEqual([{ type: "text", value: "#1 fan" }]);
    const [plural] = parseMessage("{n, plural, other {{g, select, other {# x}}}}") as any[];
    expect(plural.options.other[0].options.other).toEqual([{ type: "text", value: "# x" }]);
  });

  it("keeps # special inside tags within a plural branch", () => {
    const [plural] = parseMessage("{n, plural, other {<0>#</0>}}") as any[];
    expect(plural.options.other[0]).toEqual({
      type: "tag",
      name: "0",
      selfClosing: false,
      children: [{ type: "pound" }],
    });
  });

  it("parses nested messages", () => {
    const [node] = parseMessage(
      "{g, select, female {{n, plural, one {her item} other {her # items}}} other {{n, plural, one {their item} other {their # items}}}}",
    ) as any[];
    expect(node.options.female[0].type).toBe("plural");
    expect(node.options.other[0].options.other).toEqual([
      { type: "text", value: "their " },
      { type: "pound" },
      { type: "text", value: " items" },
    ]);
  });

  it("parses numbered, named and self-closing tags", () => {
    expect(parseMessage("a <0>b <1>c</1></0> <2/> <br /> <b>d</b>")).toEqual([
      { type: "text", value: "a " },
      {
        type: "tag",
        name: "0",
        selfClosing: false,
        children: [
          { type: "text", value: "b " },
          { type: "tag", name: "1", selfClosing: false, children: [{ type: "text", value: "c" }] },
        ],
      },
      { type: "text", value: " " },
      { type: "tag", name: "2", selfClosing: true, children: [] },
      { type: "text", value: " " },
      { type: "tag", name: "br", selfClosing: true, children: [] },
      { type: "text", value: " " },
      { type: "tag", name: "b", selfClosing: false, children: [{ type: "text", value: "d" }] },
    ]);
    expect(parseMessage("<0></0>")).toEqual([{ type: "tag", name: "0", selfClosing: false, children: [] }]);
  });

  it("treats a lone < or > as text", () => {
    expect(parseMessage("a < b > c <= d")).toEqual([{ type: "text", value: "a < b > c <= d" }]);
    expect(parseMessage("1 <2 and <3")).toEqual([{ type: "text", value: "1 <2 and <3" }]);
    expect(parseMessage("<")).toEqual([{ type: "text", value: "<" }]);
  });

  describe("apostrophes", () => {
    const text = (m: string) => formatMessage(m);
    it("doubles collapse to one", () => {
      expect(text("It''s")).toBe("It's");
      expect(text("''")).toBe("'");
    });
    it("a lone apostrophe is literal", () => {
      expect(text("It's a 'quote'")).toBe("It's a 'quote'");
      expect(text("rock 'n' roll")).toBe("rock 'n' roll");
      expect(text("ends with '")).toBe("ends with '");
    });
    it("quotes braces and tags", () => {
      expect(text("'{'name'}'")).toBe("{name}");
      expect(text("'{name}'")).toBe("{name}");
      expect(text("'<0>'x'</0>'")).toBe("<0>x</0>");
      expect(text("'{' and {a}")).toBe("{ and {a}");
    });
    it("supports '' inside a quoted run", () => {
      expect(text("'{it''s}'")).toBe("{it's}");
    });
    it("an unterminated quote runs to the end", () => {
      expect(text("'{abc")).toBe("{abc");
    });
    it("quotes # only inside plural", () => {
      expect(text("'#'")).toBe("'#'");
      expect(formatMessage("{n, plural, other {'#' is #}}", { n: 5 })).toBe("# is 5");
    });
  });

  describe("errors", () => {
    it("is a MessageSyntaxError with a position", () => {
      const err = errorOf("Hello {name");
      expect(err).toBeInstanceOf(MessageSyntaxError);
      expect(err).toBeInstanceOf(Error);
      expect(err.name).toBe("MessageSyntaxError");
      expect(err.position).toBe(6);
      expect(err.message).toContain("position 6");
      expect(err.source).toBe("Hello {name");
    });

    it.each([
      ["}", 0, /Unexpected '}'/],
      ["a } b", 2, /Unexpected '}'/],
      ["{}", 1, /argument name/],
      ["{", 0, /Unclosed/],
      ["{a b}", 3, /Expected ','/],
      ["{a,}", 3, /argument type/],
      ["{a, bogus}", 4, /Unknown argument type "bogus"/],
      ["{a!}", 1, /Invalid argument name/],
      ["{n, plural}", 10, /Expected ','/],
      ["{n, plural, }", 0, /at least/],
      ["{n, plural, one {x}}", 0, /Missing required "other"/],
      ["{g, select, a {x}}", 0, /Missing required "other"/],
      ["{n, plural, other}", 17, /Expected '{'/],
      ["{n, plural, other {x}", 0, /Unclosed/],
      ["{n, plural, other {x", 18, /Unclosed plural branch/],
      ["{n, plural, lots {x} other {y}}", 12, /Invalid plural key "lots"/],
      ["{n, plural, =x {x} other {y}}", 12, /Invalid plural key/],
      ["{n, plural, other {x} other {y}}", 22, /Duplicate/],
      ["{n, plural, offset: other {y}}", 20, /offset/],
      ["{n, number, ::x", 0, /Unclosed/],
      ["<0>abc", 0, /Unclosed tag <0>/],
      ["<b>abc</i>", 6, /Mismatched closing tag/],
      ["abc</0>", 3, /Unexpected closing tag/],
      ["<0>{n, plural, other {</0>}}", 22, /Unexpected closing tag/],
      ["{n, plural, other {<0>}}</0>", 19, /Unclosed tag/],
      ["<0>}</0>", 3, /Unexpected '}'/],
    ])("%j fails at %i", (message, position, pattern) => {
      const err = errorOf(message);
      expect(err.message).toMatch(pattern);
      expect(err.position).toBe(position);
    });

    it("rejects non-strings", () => {
      expect(() => parseMessage(undefined as unknown as string)).toThrow(MessageSyntaxError);
    });
  });
});

describe("validateMessage", () => {
  it("reports validity", () => {
    expect(validateMessage("Hello {name}")).toEqual({ valid: true });
    const bad = validateMessage("Hello {name");
    expect(bad.valid).toBe(false);
    expect(bad.error).toMatch(/Unclosed/);
  });
});

describe("escapeMessage", () => {
  it("leaves ordinary prose alone", () => {
    expect(escapeMessage("Don't panic, it's fine > ok")).toBe("Don't panic, it's fine > ok");
  });
  it("quotes syntax characters", () => {
    expect(escapeMessage("{a}")).toBe("'{'a'}'");
    expect(escapeMessage("{}")).toBe("'{}'");
    expect(escapeMessage("a < b")).toBe("a '<' b");
    expect(escapeMessage("<b>")).toBe("'<'b>");
  });
  it("doubles ambiguous apostrophes", () => {
    expect(escapeMessage("'")).toBe("''");
    expect(escapeMessage("'{")).toBe("'''{'");
    expect(escapeMessage("''")).toBe("''''");
    expect(escapeMessage("say '")).toBe("say ''");
  });
  it("escapes # only when asked", () => {
    expect(escapeMessage("#1")).toBe("#1");
    expect(escapeMessage("#1", { inPlural: true })).toBe("'#'1");
  });

  it("round-trips arbitrary text, in and out of plural branches", () => {
    const alphabet = ["a", " ", "'", "{", "}", "<", ">", "#", "/", "0", "b", ","];
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let i = 0; i < 3000; i++) {
      const length = Math.floor(rand() * 9);
      let text = "";
      for (let j = 0; j < length; j++) text += alphabet[Math.floor(rand() * alphabet.length)];
      expect(formatMessage(escapeMessage(text)), JSON.stringify(text)).toBe(text);
      expect(
        formatMessage(`{n, plural, other {${escapeMessage(text, { inPlural: true })}}}`, { n: 1 }),
        JSON.stringify(text),
      ).toBe(text);
      // text adjacent to an argument and a tag must not swallow them
      expect(
        formatMessage(`${escapeMessage(text)}{x}<0>${escapeMessage(text)}</0>`, { x: "|" }),
        JSON.stringify(text),
      ).toBe(`${text}|${text}`);
    }
  });
});
