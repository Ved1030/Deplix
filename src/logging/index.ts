import chalk from "chalk";
import { AsyncLocalStorage } from "node:async_hooks";
import { redactSecrets } from "../security/secrets.js";
import type { LogLevel } from "../types/index.js";

/** Levels that can actually be emitted. */
export type EmittableLogLevel = Exclude<LogLevel, "silent">;

/** Destination for formatted log lines. Injected in tests. */
export interface LogSink {
  write(level: EmittableLogLevel, message: string): void;
}

/** Options for constructing a {@link Logger}. */
export interface LoggerOptions {
  /** Minimum level to emit. Defaults to "silent". */
  level?: LogLevel;
  /** Whether ANSI colors are allowed. Defaults to true when the output is a TTY. */
  color?: boolean;
  /** Custom sink. Defaults to stdout/stderr. */
  sink?: LogSink;
  /** Environment used for NO_COLOR detection. Defaults to process.env. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Whether the output stream is interactive. Defaults to process.stdout.isTTY. */
  isTTY?: boolean;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  silent: 4,
};

const LEVEL_LABELS: Record<EmittableLogLevel, string> = {
  debug: "DEBUG",
  info: "INFO",
  warn: "WARN",
  error: "ERROR",
};

const LEVEL_COLORS: Record<EmittableLogLevel, (text: string) => string> = {
  debug: chalk.gray,
  info: chalk.blue,
  warn: chalk.yellow,
  error: chalk.red,
};

const mutedTerminal = new AsyncLocalStorage<boolean>();

/** Keeps diagnostic stream writes out of an application's owned terminal frame. */
export function withoutTerminalLogs<T>(run: () => T): T {
  return mutedTerminal.run(true, run);
}

function createDefaultSink(): LogSink {
  return {
    write(level, message) {
      if (mutedTerminal.getStore()) return;
      if (level === "warn" || level === "error") {
        process.stderr.write(`${message}\n`);
      } else {
        process.stdout.write(`${message}\n`);
      }
    },
  };
}

/**
 * Structured logger with configurable levels, colors and an injectable sink.
 *
 * The default level is `silent` so the public SDK stays quiet unless a developer
 * explicitly enables logging. Messages are passed through pattern-based secret
 * redaction before reaching the sink. No remote logging or telemetry is used.
 */
export class Logger {
  private readonly level: LogLevel;
  private readonly useColor: boolean;
  private readonly sink: LogSink;

  constructor(options: LoggerOptions = {}) {
    this.level = options.level ?? "silent";
    const env = options.env ?? process.env;
    const isTTY = options.isTTY ?? Boolean(process.stdout.isTTY);
    const colorRequested = options.color ?? true;
    this.useColor = colorRequested && env["NO_COLOR"] === undefined && isTTY;
    this.sink = options.sink ?? createDefaultSink();
  }

  /** Current configured level. */
  get currentLevel(): LogLevel {
    return this.level;
  }

  /** Returns true when a message at `level` would be emitted. */
  isLevelEnabled(level: EmittableLogLevel): boolean {
    if (this.level === "silent") return false;
    return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[this.level];
  }

  debug(message: string): void {
    this.emit("debug", message);
  }

  info(message: string): void {
    this.emit("info", message);
  }

  warn(message: string): void {
    this.emit("warn", message);
  }

  error(message: string): void {
    this.emit("error", message);
  }

  private emit(level: EmittableLogLevel, message: string): void {
    if (!this.isLevelEnabled(level)) return;
    const safeMessage = redactSecrets(message);
    this.sink.write(level, this.format(level, safeMessage));
  }

  private format(level: EmittableLogLevel, message: string): string {
    const label = `[${LEVEL_LABELS[level]}]`;
    const renderedLabel = this.useColor ? LEVEL_COLORS[level](label) : label;
    return `${renderedLabel} ${message}`;
  }
}
