import { chmodSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "@rslib/core";

export default defineConfig({
  source: {
    entry: {
      cli: "./src/index.ts",
    },
  },
  lib: [
    {
      format: "esm",
      syntax: "node 20",
      banner: {
        js: "#!/usr/bin/env node",
      },
    },
  ],
  output: {
    target: "node",
  },
  plugins: [
    {
      name: "chmod-cli-bin",
      setup(api) {
        api.onAfterBuild(() => {
          const outFile = resolve(process.cwd(), "dist/cli.js");
          try {
            chmodSync(outFile, 0o755);
          } catch {
            // Ignore chmod errors on non-POSIX filesystems
          }
        });
      },
    },
  ],
});
