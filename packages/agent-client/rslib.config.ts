import { defineConfig } from "@rslib/core";

export default defineConfig({
  source: {
    tsconfigPath: "./tsconfig.build.json",
    entry: {
      index: "./src/index.ts",
      "vanilla/index": "./src/vanilla/index.ts",
      "assistant-ui/index": "./src/assistant-ui/index.ts",
    },
  },
  lib: [
    {
      format: "esm",
      syntax: "es2022",
      dts: true,
    },
    {
      format: "cjs",
      syntax: "es2022",
    },
  ],
});
