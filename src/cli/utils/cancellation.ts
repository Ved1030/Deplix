/**
 * A cancellation token that can be used to signal cancellation across
 * asynchronous operations. Wraps AbortController for a simpler API.
 */
export class CancellationToken {
  private readonly controller: AbortController;
  private readonly signal: AbortSignal;
  private cancelled = false;

  constructor() {
    this.controller = new AbortController();
    this.signal = this.controller.signal;
  }

  /** The underlying AbortSignal for use with APIs that accept it. */
  get abortSignal(): AbortSignal {
    return this.signal;
  }

  /** Whether cancellation has been requested. */
  get isCancellationRequested(): boolean {
    return this.cancelled || this.signal.aborted;
  }

  /** Requests cancellation. */
  cancel(): void {
    if (!this.cancelled) {
      this.cancelled = true;
      this.controller.abort();
    }
  }

  /** Throws if cancellation has been requested. */
  throwIfCancelled(): void {
    if (this.isCancellationRequested) {
      const error = new Error("Operation cancelled") as Error & { code: string };
      error.name = "CancellationError";
      error.code = "ERR_CANCELLED";
      throw error;
    }
  }

  /**
   * Registers a callback to be called when cancellation is requested.
   * Returns a function to unregister the callback.
   */
  onCancellation(callback: () => void): () => void {
    if (this.isCancellationRequested) {
      callback();
      return () => undefined;
    }
    this.signal.addEventListener("abort", callback, { once: true });
    return () => this.signal.removeEventListener("abort", callback);
  }
}

/**
 * Global cancellation token for process-level signals (SIGINT, SIGTERM).
 * Initialized lazily on first use.
 */
let globalProcessToken: CancellationToken | undefined;
let globalSignalCleanup: (() => void) | undefined;

/**
 * Gets or creates the global process cancellation token.
 * Sets up process signal handlers on first call.
 */
export function getGlobalProcessToken(): CancellationToken {
  if (!globalProcessToken) {
    globalProcessToken = new CancellationToken();
    const handleSignal = () => globalProcessToken!.cancel();
    process.on("SIGINT", handleSignal);
    process.on("SIGTERM", handleSignal);
    globalSignalCleanup = () => {
      process.off("SIGINT", handleSignal);
      process.off("SIGTERM", handleSignal);
    };
  }
  return globalProcessToken;
}

/**
 * Cleans up global process signal handlers.
 * Should be called on process exit or when all contexts are disposed.
 */
export function cleanupGlobalProcessToken(): void {
  if (globalSignalCleanup) {
    globalSignalCleanup();
    globalSignalCleanup = undefined;
  }
  if (globalProcessToken) {
    globalProcessToken.cancel();
    globalProcessToken = undefined;
  }
}

/**
 * Creates a cancellation token that is linked to a parent signal.
 * When the parent is aborted, the returned token is also aborted.
 */
export function createLinkedToken(parent: AbortSignal): CancellationToken {
  const token = new CancellationToken();
  if (parent.aborted) {
    token.cancel();
  } else {
    parent.addEventListener("abort", () => token.cancel(), { once: true });
  }
  return token;
}

/**
 * A promise that resolves when cancellation is requested, or rejects
 * if the provided promise settles first.
 */
export function raceWithCancellation<T>(promise: Promise<T>, token: CancellationToken): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      const cleanup = token.onCancellation(() => {
        const error = new Error("Operation cancelled") as Error & { code: string };
        error.name = "CancellationError";
        error.code = "ERR_CANCELLED";
        reject(error);
      });
      promise.finally(cleanup);
    }),
  ]);
}

/**
 * Checks if an error is a cancellation error.
 */
export function isCancellationError(error: unknown): boolean {
  if (error instanceof Error) {
    return (
      error.name === "CancellationError" ||
      (error as Error & { code?: string }).code === "ERR_CANCELLED"
    );
  }
  return false;
}
