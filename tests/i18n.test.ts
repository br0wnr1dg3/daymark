import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LOCALES, matchLocale, type TextKey, translator } from "@/lib/i18n";

const source = readFileSync("lib/i18n.ts", "utf8");

it("uses the same placeholders in every language", () => {
  const keys = [...source.slice(0, source.indexOf("type Text")).matchAll(/(\w+): "/g)].map((m) => m[1] as TextKey);
  expect(keys.length).toBeGreaterThan(80);
  const fill = Object.fromEntries("n zone when price host a b h m title name reason url date".split(" ").map((k) => [k, `<${k}>`]));
  const holes = (locale: string, key: TextKey) => (translator(locale)(key, fill).match(/<\w+>/g) ?? []).sort();
  for (const locale of LOCALES) for (const key of keys) expect(holes(locale, key), `${locale}.${key}`).toEqual(holes("en", key));
});
it("matches the browser's preferred language", () => {
  expect(matchLocale("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt");
  expect(matchLocale("ja,de;q=0.7,fr;q=0.9")).toBe("fr");
  expect(matchLocale("ja")).toBe("en");
  expect(matchLocale(null)).toBe("en");
});
