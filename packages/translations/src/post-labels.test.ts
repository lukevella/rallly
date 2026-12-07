import { describe, expect, it } from "vitest";
import { findPostLabels } from "./post-labels.ts";

const en = {
  createPoll: "Create poll",
  pollSettings: "Settings",
  settings: "Settings",
  share: "Share",
};

describe("findPostLabels", () => {
  it("returns the app translation of each bold label once", () =>
    expect(
      findPostLabels({
        source: "Click **Create poll**. Then **Create poll** again.",
        en,
        messages: { createPoll: "Umfrage erstellen" },
      }),
    ).toEqual([{ en: "Create poll", translations: ["Umfrage erstellen"] }]));

  it("ignores plain text and bold text the app does not use", () =>
    expect(
      findPostLabels({
        source: "Share it. **Who must attend.**",
        en,
        messages: { share: "Teilen" },
      }),
    ).toEqual([]));

  it("lists every distinct translation of a shared English string", () => {
    const find = (messages: Record<string, string>) =>
      findPostLabels({ source: "Open **Settings**.", en, messages });
    expect(
      find({ pollSettings: "Configuración", settings: "Ajustes" }),
    ).toEqual([{ en: "Settings", translations: ["Configuración", "Ajustes"] }]);
    expect(find({ pollSettings: "Ajustes", settings: "Ajustes" })).toEqual([
      { en: "Settings", translations: ["Ajustes"] },
    ]);
  });

  it("leaves out labels the locale has not translated", () =>
    expect(
      findPostLabels({ source: "Click **Share**.", en, messages: {} }),
    ).toEqual([]));
});
