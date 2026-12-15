// Builds the script of this add-on and the chestui.js that other add-ons copy.
import { defineConfig } from "tsdown";

const shared = {
  target: "ES2024",
  platform: "neutral",
  deps: {
    neverBundle: /^@minecraft\/(?!vanilla-data|math)/,
    alwaysBundle: ["**/*"],
    onlyBundle: false,
  },
} as const;

export default defineConfig([
  { ...shared, entry: "src/main.ts", outDir: "BP/scripts", sourcemap: true },
  // One file that other add-ons copy into their own scripts folder.
  {
    ...shared,
    entry: { chestui: "src/client.ts" },
    outDir: "client",
    dts: true,
  },
]);
