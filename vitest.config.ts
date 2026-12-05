import { defineConfig } from "vitest/config";

const windows = process.platform === "win32";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules", "dist", "coverage"],
    testTimeout: windows ? 60_000 : 15_000,
    hookTimeout: windows ? 60_000 : 15_000,
    isolate: true,
    restoreMocks: true,
    ...(windows ? { maxWorkers: 1 } : {}),
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json", "json-summary"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/index.ts",
        "src/types/**",
        "src/**/*.test.ts",
        "src/**/*.d.ts",
        "src/cli/prompts/ai-provider.ts",
      ],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
});
