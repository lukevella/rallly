import { defineConfig } from "i18next-cli";

export default defineConfig({
  locales: ["en"],
  extract: {
    input: ["src/**/*.{ts,tsx}"],
    output: "public/locales/{{language}}/{{namespace}}.json",
    defaultNS: "app",
    nsSeparator: false,
    keySeparator: false,
    defaultValue: "__STRING_NOT_TRANSLATED__",
    removeUnusedKeys: true,
    disablePlurals: true,
    functions: ["t"],
    // Both take the namespace as their first argument, so a `t` call is
    // written to the file of the namespace its component asked for.
    useTranslationNames: [
      "useTranslation",
      { name: "getTranslation", nsArg: 0, keyPrefixArg: 1 },
    ],
    transComponents: ["Trans"],
  },
});
