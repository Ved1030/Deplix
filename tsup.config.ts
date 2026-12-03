import { defineConfig, type Options } from "tsup";

const shared: Options = {
  format: ["esm"],
  target: "node22",
  platform: "node",
  splitting: false,
  sourcemap: true,
  esbuildOptions(options) {
    options.charset = "utf8";
  },
};

export default defineConfig([
  {
    ...shared,
    entry: { index: "src/index.ts" },
    clean: true,
    dts: {
      entry: "src/index.ts",
      resolve: true,
    },
  },
  {
    ...shared,
    entry: { "cli/index": "src/cli/index.ts" },
    clean: false,
    banner: {
      js: "#!/usr/bin/env node",
    },
  },
]);
