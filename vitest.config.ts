import { defineConfig } from "vitest/config";

const fake = (name: string) => new URL(`./tests/frontend/fakes/${name}`, import.meta.url).pathname;

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/frontend/**/*.test.tsx"],
  },
  resolve: {
    // Both only work inside Steam, so tests get stand-ins.
    alias: { "@decky/api": fake("decky-api.ts"), "@decky/ui": fake("decky-ui.tsx") },
  },
});
