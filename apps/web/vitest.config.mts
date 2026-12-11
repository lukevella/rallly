import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: "jsdom",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/*.spec.ts", "**/*.integration.test.ts"],
    setupFiles: ["./src/test/setup.ts"],
    css: true,
    // Node resolves intl-messageformat to its CommonJS build, whose default
    // export isn't the constructor, and every ICU message then renders raw.
    server: { deps: { inline: ["i18next-icu", "intl-messageformat"] } },
    // Non-UTC, non-integer offset so code that omits an explicit timeZone fails
    // loudly instead of passing by luck on a UTC runner.
    env: { TZ: "Asia/Kathmandu" },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "server-only": path.resolve(__dirname, "./src/test/empty-module.ts"),
      "client-only": path.resolve(__dirname, "./src/test/empty-module.ts"),
    },
  },
});
