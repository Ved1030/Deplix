import { describe, expect, it } from "vitest";
import * as sdk from "../../src/index.js";

describe("public SDK", () => {
  it("exports the supported public API", () => {
    expect(typeof sdk.Deplix).toBe("function");
    expect(typeof sdk.VERSION).toBe("string");
    expect(sdk.PRODUCT_NAME).toBe("deplix");
    expect(sdk.PACKAGE_NAME).toBe("deplix");
    expect(sdk.DEFAULT_CONFIG_FILENAME).toBe("deplix.config.json");
    expect(sdk.EXIT_CODES.success).toBe(0);
    expect(typeof sdk.toErrorInfo).toBe("function");
    expect(Object.keys(sdk)).not.toContain("redactSecrets");
    expect(Object.keys(sdk)).not.toContain("createDefaultConfig");
  });

  it("constructs the Deplix client without initialization", () => {
    const deplix = new sdk.Deplix();
    expect(deplix.isInitialized).toBe(false);
    expect(deplix.version).toBe(sdk.VERSION);
  });
});
