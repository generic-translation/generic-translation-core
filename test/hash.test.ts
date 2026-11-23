import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPayload, hashSource, hashSourceSync, sha256Hex } from "../src";

const reference = (i: { source: string; context?: string; dataFormat?: string }) =>
  createHash("sha256")
    .update(JSON.stringify([i.dataFormat ?? "ICU", i.source, i.context ?? ""]), "utf8")
    .digest("hex")
    .slice(0, 32);

describe("hashSource", () => {
  it("matches known answers", async () => {
    // sha256('["ICU","Hello, world!",""]') etc., truncated to 32 hex chars
    const cases = [
      [{ source: "Hello, world!" }, "b1395fddbbacadda17814498697c69f1"],
      [{ source: "Hello <0>{name}</0>", context: "greeting" }, "fed8a715f259c85451bbbb8dff1f2650"],
      [{ source: "日本語 🎉", dataFormat: "STRING" as const }, "cd7cd6af4da2de75191892bb307c1e6f"],
      [{ source: "" }, "365a3019882015938d19cbd993c70d2b"],
    ] as const;
    for (const [input, expected] of cases) {
      expect(hashSourceSync(input)).toBe(expected);
      expect(await hashSource(input)).toBe(expected);
    }
  });

  it("hashes the documented payload", () => {
    expect(hashPayload({ source: "a" })).toBe('["ICU","a",""]');
    expect(hashPayload({ source: 'q"', context: "c", dataFormat: "STRING" })).toBe('["STRING","q\\"","c"]');
  });

  it("defaults dataFormat to ICU and context to empty", () => {
    expect(hashSourceSync({ source: "x" })).toBe(hashSourceSync({ source: "x", dataFormat: "ICU", context: "" }));
    expect(hashSourceSync({ source: "x" })).not.toBe(hashSourceSync({ source: "x", dataFormat: "STRING" }));
    expect(hashSourceSync({ source: "x" })).not.toBe(hashSourceSync({ source: "x", context: "button" }));
  });

  it("returns 32 lowercase hex chars", () => {
    expect(hashSourceSync({ source: "anything" })).toMatch(/^[0-9a-f]{32}$/);
  });

  it("sync and async agree with node:crypto across sizes and scripts", async () => {
    const samples = ["", "a", "é", "𝒳 surrogate pairs 😀", "مرحبا", "x".repeat(55), "x".repeat(56), "x".repeat(63), "x".repeat(64), "x".repeat(65), "y".repeat(1000), "line\nbreak\ttab \\ \" '"];
    for (const source of samples) {
      for (const context of [undefined, "ctx"]) {
        const input = { source, context };
        const expected = reference(input);
        expect(hashSourceSync(input)).toBe(expected);
        expect(await hashSource(input)).toBe(expected);
      }
    }
  });

  it("falls back to pure JS when WebCrypto is missing", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    try {
      expect(await hashSource({ source: "Hello, world!" })).toBe("b1395fddbbacadda17814498697c69f1");
    } finally {
      if (original) Object.defineProperty(globalThis, "crypto", original);
    }
  });

  it("sha256Hex matches standard vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });
});
