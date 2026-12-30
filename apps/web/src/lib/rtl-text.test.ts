import { describe, expect, it } from "vitest";
import { hasRtlText } from "./rtl-text";

describe("hasRtlText", () => {
  it.each([
    ["Arabic", "اجتماع الفريق الأسبوعي"],
    ["Persian", "جلسه هفتگی پروژه"],
    ["Hebrew", "פגישת צוות שבועית"],
    ["Arabic presentation forms", "\uFEFB"],
    ["Adlam", "\u{1E900}"],
    ["mixed with Latin", "Team اجتماع 2027"],
  ])("detects %s", (_, text) => {
    expect(hasRtlText(text)).toBe(true);
  });

  it.each([
    ["Latin", "Weekly team meeting – café"],
    ["Greek", "Εβδομαδιαία συνάντηση"],
    ["Cyrillic", "Еженедельная встреча"],
    ["Japanese", "週次ミーティング"],
    ["Hindi", "साप्ताहिक बैठक"],
    ["emoji", "Party 🎉👩‍👩‍👧"],
    ["empty text", ""],
  ])("ignores %s", (_, text) => {
    expect(hasRtlText(text)).toBe(false);
  });
});
