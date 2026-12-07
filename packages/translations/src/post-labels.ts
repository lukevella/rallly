import type { Messages } from "./locales.ts";

export type PostLabels = { en: string; translations: string[] }[];

const bold = /\*\*([^*\n]+)\*\*/g;

/**
 * Finds the bold text in a post that matches an app string, with the
 * translations the app shows for it. Several keys can share one English
 * string, so a label can have more than one translation.
 */
export const findPostLabels = ({
  source,
  en,
  messages,
}: {
  source: string;
  en: Messages;
  messages: Messages;
}): PostLabels => {
  const names = new Set(
    [...source.matchAll(bold)].map((match) => (match[1] as string).trim()),
  );
  return [...names].flatMap((name) => {
    const translations = new Set(
      Object.entries(en)
        .filter(([, value]) => value === name)
        .map(([key]) => messages[key])
        .filter((value): value is string => Boolean(value)),
    );
    return translations.size > 0
      ? [{ en: name, translations: [...translations] }]
      : [];
  });
};
