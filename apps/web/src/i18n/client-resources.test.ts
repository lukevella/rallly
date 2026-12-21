import { describe, expect, it } from "vitest";
import en from "../../public/locales/en/invite.json";
import zhHant from "../../public/locales/zh-Hant/invite.json";
import { loadClientResources, mergeFallbacks } from "./client-resources";

describe("mergeFallbacks", () => {
  it("fills untranslated keys from the nearest fallback language", () => {
    expect(
      mergeFallbacks({
        data: {
          "zh-Hant": { invite: { a: "hant" } },
          zh: { invite: { a: "zh", b: "zh" } },
          en: { invite: { a: "en", b: "en", c: "en" } },
        },
        languages: ["zh-Hant", "zh", "en"],
        ns: "invite",
      }),
    ).toEqual({ a: "hant", b: "zh", c: "en" });
  });
});

describe("loadClientResources", () => {
  it("sends one language, with every key", async () => {
    const resources = await loadClientResources({
      locale: "zh-Hant",
      ns: "invite",
    });
    expect(Object.keys(resources)).toEqual(["zh-Hant"]);
    expect(resources["zh-Hant"]?.invite).toEqual({ ...en, ...zhHant });
  });
});
