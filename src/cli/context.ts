import { Deplix } from "../core/index.js";
import type { DeplixConfig } from "../config/index.js";
import { CancellationToken } from "./utils/cancellation.js";
import type { TerminalCapabilities } from "./utils/terminal.js";
import { detectTerminalCapabilities, shouldUseColor } from "./utils/terminal.js";
import type { HumanOutput } from "./output/human.js";
import { createHumanOutput, createMinimalOutput } from "./output/human.js";
import { Logger } from "../logging/index.js";
import type { PermissionSettings } from "../types/index.js";

/** CLI interaction modes. */
export type InteractionMode = "interactive" | "non-interactive" | "json";

/** Global CLI options parsed from command line. */
export interface GlobalCliOptions {
  /** Project directory path. */
  project?: string;
  /** Configuration file path. */
  config?: string;
  /** Verbose output. */
  verbose?: boolean;
  /** Quiet output (suppress non-essential). */
  quiet?: boolean;
  /** Disable color output. */
  noColor?: boolean;
  /** Non-interactive mode. */
  nonInteractive?: boolean;
  /** JSON output mode. */
  json?: boolean;
  /** Help requested. */
  help?: boolean;
  /** Version requested. */
  version?: boolean;
}

/** CLI application context providing controlled access to core functionality. */
export interface CliContext {
  /** Current workspace path (canonical). */
  workspace: string;
  /** Initialized Deplix SDK instance. */
  sdk: Deplix;
  /** Validated configuration. */
  config: DeplixConfig;
  /** Terminal capabilities. */
  terminal: TerminalCapabilities;
  /** Human-readable output renderer. */
  output: HumanOutput;
  /** Logger instance. */
  logger: Logger;
  /** Current interaction mode. */
  interactionMode: InteractionMode;
  /** Cancellation token for graceful shutdown. */
  cancellationToken: CancellationToken;
  /** Permission settings from configuration. */
  permissions: PermissionSettings;
  /** Application version. */
  version: string;
  /** Whether the context has been initialized. */
  readonly isInitialized: boolean;
  /** Initializes the context (loads config, initializes SDK). */
  initialize(): Promise<void>;
  /** Changes the workspace and reinitializes. */
  changeWorkspace(newPath: string): Promise<void>;
  /** Updates the interaction mode. */
  setInteractionMode(mode: InteractionMode): void;
  /** Cleans up resources. */
  dispose(): void;
}

/** Internal context state. */
interface ContextState {
  workspace: string;
  sdk: Deplix | undefined;
  config: DeplixConfig | undefined;
  terminal: TerminalCapabilities;
  output: HumanOutput;
  logger: Logger;
  interactionMode: InteractionMode;
  cancellationToken: CancellationToken;
  permissions: PermissionSettings;
  version: string;
  initialized: boolean;
  cleanupHandlers: Array<() => void>;
}

/** Creates a new CLI application context. */
export function createCliContext(
  initialWorkspace: string,
  globalOptions: GlobalCliOptions,
  version: string,
): CliContext {
  const terminal = detectTerminalCapabilities();
  const interactionMode = determineInteractionMode(globalOptions, terminal);
  const output = createOutputRenderer(interactionMode);
  const cancellationToken = new CancellationToken();
  const logger = new Logger({
    level: "silent",
    color: shouldUseColorForMode(interactionMode, terminal),
  });

  const state: ContextState = {
    workspace: initialWorkspace,
    sdk: undefined,
    config: undefined,
    terminal,
    output,
    logger,
    interactionMode,
    cancellationToken,
    permissions: {
      allowFileModification: false,
      allowCommandExecution: false,
      allowNetworkAccess: false,
      allowAiTransmission: false,
    },
    version,
    initialized: false,
    cleanupHandlers: [],
  };

  // Set up process signal handlers
  const cleanupSignals = setupProcessSignalHandlers(cancellationToken);
  state.cleanupHandlers.push(cleanupSignals);

  const context: CliContext = {
    get workspace() {
      return state.workspace;
    },
    get sdk() {
      if (!state.sdk) throw new Error("SDK not initialized. Call initialize() first.");
      return state.sdk;
    },
    get config() {
      if (!state.config) throw new Error("Configuration not loaded. Call initialize() first.");
      return state.config;
    },
    get terminal() {
      return state.terminal;
    },
    get output() {
      return state.output;
    },
    get logger() {
      return state.logger;
    },
    get interactionMode() {
      return state.interactionMode;
    },
    get cancellationToken() {
      return state.cancellationToken;
    },
    get permissions() {
      return state.permissions;
    },
    get version() {
      return state.version;
    },
    get isInitialized() {
      return state.initialized;
    },

    async initialize() {
      if (state.initialized) return;

      const logging = globalOptions.verbose
        ? { level: "debug" as const }
        : globalOptions.quiet
          ? { level: "silent" as const }
          : undefined;
      const sdk = new Deplix({
        projectPath: state.workspace,
        ...(logging !== undefined ? { logging } : {}),
      });

      await sdk.initialize();

      state.sdk = sdk;
      state.config = sdk.config;
      state.permissions = sdk.config.permissions;

      // Update logger with configured level
      state.logger = new Logger({
        level: state.config.logging.level,
        color:
          state.config.logging.color &&
          shouldUseColorForMode(state.interactionMode, state.terminal),
      });

      state.initialized = true;
    },

    async changeWorkspace(newPath: string) {
      const { validateProjectDirectory } = await import("../utils/paths.js");
      const canonicalPath = await validateProjectDirectory(newPath);

      // Reinitialize SDK with new workspace
      const logging = globalOptions.verbose
        ? { level: "debug" as const }
        : globalOptions.quiet
          ? { level: "silent" as const }
          : undefined;
      const sdk = new Deplix({
        projectPath: canonicalPath,
        ...(logging !== undefined ? { logging } : {}),
      });

      await sdk.initialize();

      state.workspace = canonicalPath;
      state.sdk = sdk;
      state.config = sdk.config;
      state.permissions = sdk.config.permissions;

      // Update logger
      state.logger = new Logger({
        level: state.config.logging.level,
        color:
          state.config.logging.color &&
          shouldUseColorForMode(state.interactionMode, state.terminal),
      });
    },

    setInteractionMode(mode: InteractionMode) {
      state.interactionMode = mode;
      state.output = createOutputRenderer(mode);
    },

    dispose() {
      for (const handler of state.cleanupHandlers) {
        try {
          handler();
        } catch {
          // Ignore cleanup errors
        }
      }
      state.cleanupHandlers = [];
    },
  };

  return context;
}

function determineInteractionMode(
  options: GlobalCliOptions,
  terminal: TerminalCapabilities,
): InteractionMode {
  if (options.json) return "json";
  if (options.nonInteractive || !terminal.isTTY || terminal.isCI) return "non-interactive";
  return "interactive";
}

function createOutputRenderer(mode: InteractionMode): HumanOutput {
  if (mode === "json") {
    return createMinimalOutput() as HumanOutput;
  }
  return createHumanOutput();
}

function shouldUseColorForMode(mode: InteractionMode, terminal: TerminalCapabilities): boolean {
  if (mode === "json") return false;
  if (terminal.noColor) return false;
  if (terminal.forceColor) return true;
  return shouldUseColor();
}

function setupProcessSignalHandlers(token: CancellationToken): () => void {
  const handleSignal = () => token.cancel();
  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);
  return () => {
    process.off("SIGINT", handleSignal);
    process.off("SIGTERM", handleSignal);
  };
}
