import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    // Node resolves intl-messageformat to its CommonJS build, whose default
    // export isn't the constructor, and every ICU message then renders raw.
    server: { deps: { inline: ["i18next-icu", "intl-messageformat"] } },
  },
});
