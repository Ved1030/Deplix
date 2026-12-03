import ora, { type Ora, type Options as OraOptions, type Color } from "ora";
import { type CancellationToken } from "../utils/cancellation.js";
import { shouldUseColor } from "./theme.js";

/** Options for creating a spinner. */
export interface SpinnerOptions {
  /** Initial text to display. */
  text: string;
  /** Spinner color. */
  color?: Color;
  /** Whether the spinner is enabled. Disabled in non-TTY or JSON mode. */
  enabled: boolean;
  /** Custom spinner frames. */
  frames?: string[];
  /** Interval between frames in ms. */
  interval?: number;
}

/** Wrapper around ora spinner with Deplix theming and cancellation support. */
export class Spinner {
  private readonly spinner: Ora | null;
  private readonly enabled: boolean;
  private cancelled = false;

  constructor(options: SpinnerOptions) {
    this.enabled = options.enabled;

    if (this.enabled) {
      const oraOptions: OraOptions = {
        text: options.text,
        color: options.color ?? "cyan",
        discardStdin: false,
        ...(options.frames !== undefined
          ? { spinner: { frames: options.frames, interval: options.interval ?? 80 } }
          : {}),
      };
      this.spinner = ora(oraOptions);
      this.spinner.start();
    } else {
      this.spinner = null;
      // In non-interactive mode, just print the initial text
      process.stdout.write(`${options.text}...\n`);
    }
  }

  /** Updates the spinner text. */
  setText(text: string): void {
    if (this.spinner) {
      this.spinner.text = text;
    } else {
      process.stdout.write(`${text}...\n`);
    }
  }

  /** Stops the spinner with a success state. */
  succeed(text?: string): void {
    if (this.cancelled) return;
    if (this.spinner) {
      this.spinner.succeed(text);
    } else if (text) {
      process.stdout.write(`${text}\n`);
    }
  }

  /** Stops the spinner with a failure state. */
  fail(text?: string): void {
    if (this.cancelled) return;
    if (this.spinner) {
      this.spinner.fail(text);
    } else if (text) {
      process.stdout.write(`${text}\n`);
    }
  }

  /** Stops the spinner with a warning state. */
  warn(text?: string): void {
    if (this.cancelled) return;
    if (this.spinner) {
      this.spinner.warn(text);
    } else if (text) {
      process.stdout.write(`${text}\n`);
    }
  }

  /** Stops the spinner with an info state. */
  info(text?: string): void {
    if (this.cancelled) return;
    if (this.spinner) {
      this.spinner.info(text);
    } else if (text) {
      process.stdout.write(`${text}\n`);
    }
  }

  /** Stops the spinner without a final message. */
  stop(): void {
    if (this.cancelled) return;
    if (this.spinner) {
      this.spinner.stop();
    }
  }

  /** Stops the spinner and marks as cancelled. */
  cancel(): void {
    this.cancelled = true;
    if (this.spinner) {
      this.spinner.stop();
    }
  }

  /** Returns the underlying ora instance for advanced usage. */
  get ora(): Ora | null {
    return this.spinner;
  }
}

/**
 * Creates a spinner with automatic cancellation handling.
 * The spinner will be stopped if the cancellation token is triggered.
 */
export function createSpinner(
  options: Omit<SpinnerOptions, "enabled">,
  cancellationToken?: CancellationToken,
): Spinner {
  const enabled = shouldUseColor() && process.stdout.isTTY;
  const spinner = new Spinner({ ...options, enabled });

  if (cancellationToken) {
    cancellationToken.onCancellation(() => {
      spinner.cancel();
    });
  }

  return spinner;
}

/**
 * Runs an async operation with a spinner, automatically handling success/failure.
 */
export async function withSpinner<T>(
  text: string,
  operation: () => Promise<T>,
  cancellationToken?: CancellationToken,
): Promise<T> {
  const spinner = createSpinner({ text }, cancellationToken);
  try {
    const result = await operation();
    spinner.succeed();
    return result;
  } catch (error) {
    spinner.fail();
    throw error;
  }
}
