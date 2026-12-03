import { describe, expect, it } from "vitest";
import { Logger, type EmittableLogLevel, type LogSink } from "../../src/logging/index.js";

class CapturingSink implements LogSink {
  readonly entries: Array<{ level: EmittableLogLevel; message: string }> = [];

  write(level: EmittableLogLevel, message: string): void {
    this.entries.push({ level, message });
  }
}

function createLogger(level: Parameters<typeof Logger.prototype.isLevelEnabled>[0]) {
  const sink = new CapturingSink();
  const logger = new Logger({ level, sink, color: false, isTTY: false });
  return { sink, logger };
}

describe("Logger", () => {
  it("is silent by default", () => {
    const sink = new CapturingSink();
    const logger = new Logger({ sink });

    logger.debug("debug");
    logger.info("info");
    logger.warn("warn");
    logger.error("error");

    expect(logger.currentLevel).toBe("silent");
    expect(sink.entries).toEqual([]);
  });

  it("emits only messages at or above the configured level", () => {
    const { sink, logger } = createLogger("warn");

    logger.debug("debug");
    logger.info("info");
    logger.warn("warn");
    logger.error("error");

    expect(sink.entries).toEqual([
      { level: "warn", message: "[WARN] warn" },
      { level: "error", message: "[ERROR] error" },
    ]);
  });

  it("emits debug messages when configured", () => {
    const { sink, logger } = createLogger("debug");

    logger.debug("starting");

    expect(sink.entries).toEqual([{ level: "debug", message: "[DEBUG] starting" }]);
  });

  it("reports whether a level is enabled", () => {
    const { logger } = createLogger("info");

    expect(logger.isLevelEnabled("debug")).toBe(false);
    expect(logger.isLevelEnabled("info")).toBe(true);
    expect(logger.isLevelEnabled("error")).toBe(true);
  });

  it("redacts secrets before writing", () => {
    const { sink, logger } = createLogger("info");

    logger.info("request failed password=hunter2");

    expect(sink.entries[0]?.message).not.toContain("hunter2");
    expect(sink.entries[0]?.message).toContain("[REDACTED]");
  });

  it("respects NO_COLOR and non-interactive output", () => {
    const sink = new CapturingSink();
    const logger = new Logger({
      level: "info",
      sink,
      color: true,
      isTTY: true,
      env: { NO_COLOR: "" },
    });

    logger.info("plain");

    expect(sink.entries[0]?.message).not.toContain("\u001b[");
  });
});
