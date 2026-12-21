import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jsonExcerpts } from "@/domain/page-snapshot";
import { bookmarkletCode, bookmarkletHref } from "./bookmarklet";
import { batches, originParam } from "./import-messages";

const code = bookmarkletCode("https://radar.exemplo.app/importar");

describe("bookmarklet", () => {
  it("is valid, self-contained JavaScript bound to one Radar address", () => {
    expect(() => new Function(code)).not.toThrow();
    expect(code).toContain('var APP = "https://radar.exemplo.app";');
    expect(code).not.toMatch(/__[A-Z]+__|innerHTML|createElement\("script"\)|, "\*"\)/);
    const href = bookmarkletHref("https://radar.exemplo.app");
    expect(decodeURIComponent(href.slice("javascript:".length))).toBe(code);
    expect(href.length).toBeLessThan(40_000);
  });
  it("cuts the same excerpts as the server", () => {
    const html = readFileSync(new URL("../domain/__fixtures__/zap-listing.html", import.meta.url), "utf8");
    const start = code.indexOf("function excerpts(html)");
    const body = code.slice(start, code.indexOf("function jsonLd(html)"));
    const vars = code.split("\n").filter((l) => /^var (KEYS|LIM) =/.test(l)).join("\n");
    const twin = new Function("html", `${vars}\n${body}\nreturn excerpts(html);`) as (h: string) => unknown;
    expect(twin(html)).toEqual(jsonExcerpts(html));
  });
});

describe("import messages", () => {
  it("only plain http(s) origins open the conversation", () => {
    expect(originParam("https://www.zapimoveis.com.br")).toBe("https://www.zapimoveis.com.br");
    for (const bad of ["*", "null", "javascript:alert(1)", "https://a.com/x", undefined, ["https://a.com"]]) expect(originParam(bad)).toBeNull();
  });
  it("splits by count and by size", () => {
    const item = (n: number) => ({ page: "x".repeat(n) }) as never;
    expect(batches(Array.from({ length: 45 }, () => item(10))).map((b) => b.length)).toEqual([20, 20, 5]);
    expect(batches(Array.from({ length: 4 }, () => item(1_000_000))).map((b) => b.length)).toEqual([2, 2]);
  });
});
