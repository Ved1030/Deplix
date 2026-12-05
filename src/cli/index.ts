import { pathToFileURL } from "node:url";
import { Command, CommanderError } from "commander";
import { EXIT_CODES, PRODUCT_NAME, VERSION } from "../constants/index.js";
import { isDeplixError, toErrorInfo } from "../errors/index.js";
import type { GlobalCliOptions, InteractionMode } from "./context.js";
import { createCliContext } from "./context.js";
import { buildCommands } from "./router.js";
import { runAgentTui, supportsTui } from "./tui/app.js";
import { detectTerminalCapabilities } from "./utils/terminal.js";
import { createTheme } from "./ui/theme.js";
import { cleanupGlobalProcessToken } from "./utils/cancellation.js";

const PRODUCT_DESCRIPTION =
  "Local-first deployment intelligence agent for detecting, diagnosing, fixing and deploying applications.";

/** Parses global CLI options from argv. */
export function parseGlobalOptions(argv: readonly string[]): GlobalCliOptions {
  const options: GlobalCliOptions = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const nextArg = argv[i + 1];

    switch (arg) {
      case "--project":
      case "-p":
        if (nextArg && !nextArg.startsWith("-")) {
          options.project = nextArg;
          i++;
        }
        break;
      case "--config":
      case "-c":
        if (nextArg && !nextArg.startsWith("-")) {
          options.config = nextArg;
          i++;
        }
        break;
      case "--verbose":
        options.verbose = true;
        break;
      case "--quiet":
        options.quiet = true;
        break;
      case "--no-color":
        options.noColor = true;
        break;
      case "--non-interactive":
        options.nonInteractive = true;
        break;
      case "--json":
        options.json = true;
        break;
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--version":
      case "-v":
        options.version = true;
        break;
    }
  }

  return options;
}

/** Builds the Commander program with all commands. */
export function createProgram(): Command {
  const program = new Command();

  program
    .name(PRODUCT_NAME)
    .description(PRODUCT_DESCRIPTION)
    .version(VERSION, "-v, --version", "Print the Deplix version.")
    .helpOption("-h, --help", "Display help for command.")
    .showHelpAfterError()
    .exitOverride()
    .addHelpText(
      "after",
      `
Examples:
  $ deplix                    Launch interactive mode
  $ deplix info               Show project information
  $ deplix info --json        Show project information as JSON
  $ deplix config show        View effective configuration
  $ deplix config validate    Validate configuration
  $ deplix scan               Scan project for deployment intelligence
  $ deplix scan --json        Scan project and output JSON
  $ deplix scan --workspace /path/to/project  Scan specific workspace
  $ deplix fix --basic        Run basic fixes (not implemented)
  $ deplix fix --ai           Run AI-assisted fixes (not implemented)
  $ deplix verify             Verify repairs (not implemented)
  $ deplix rollback           Rollback changes (not implemented)

Documentation: https://github.com/Ved1030/Deplix
`,
    );

  // Global options
  program
    .option("-p, --project <path>", "Project directory")
    .option("-c, --config <path>", "Configuration file path")
    .option("--verbose", "Verbose output")
    .option("--quiet", "Quiet output")
    .option("--no-color", "Disable color output")
    .option("--non-interactive", "Non-interactive mode")
    .option("--json", "JSON output");

  return program;
}

/**
 * Runs the CLI with the provided argv array and returns a process exit code.
 */
export async function runCli(
  argv: readonly string[] = process.argv,
  program: Command = createProgram(),
): Promise<number> {
  const globalOptions = parseGlobalOptions(argv);
  const terminal = detectTerminalCapabilities();

  // Determine interaction mode early
  let interactionMode: InteractionMode;
  if (globalOptions.json) {
    interactionMode = "json";
  } else if (globalOptions.nonInteractive || !supportsTui(terminal)) {
    interactionMode = "non-interactive";
  } else {
    interactionMode = "interactive";
  }

  // Resolve project path
  const projectPath = globalOptions.project ?? process.cwd();

  // Create CLI context
  const context = createCliContext(projectPath, globalOptions, VERSION);

  try {
    // Build commands with context
    buildCommands(program, context);

    // Check if there are any arguments after the script name
    // If there are NO arguments at all, we skip parsing to avoid Commander showing help
    // If there ARE arguments (global options, commands, etc.), we parse them
    const argsWithoutNodeScript = argv.slice(2);
    const hasAnyArgs = argsWithoutNodeScript.length > 0;

    // Only parse arguments if there are any arguments to parse
    // This prevents Commander from showing help when no arguments are given
    if (hasAnyArgs) {
      await program.parseAsync([...argv]);
    }

    // If no command was executed (no subcommand), run the main menu or show help
    const hasCommand = program.args.length > 0;

    if (!hasCommand) {
      if (interactionMode === "interactive") {
        await context.initialize();
        if (globalOptions.noColor) context.terminal.noColor = true;
        await runAgentTui(context);
      } else {
        // Non-interactive mode: show help
        program.help();
      }
    }

    context.dispose();
    cleanupGlobalProcessToken();
    return EXIT_CODES.success;
  } catch (error) {
    context.dispose();
    cleanupGlobalProcessToken();

    if (error instanceof CommanderError) {
      if (
        error.code === "commander.helpDisplayed" ||
        error.code === "commander.help" ||
        error.code === "commander.version" ||
        error.exitCode === 0
      ) {
        return EXIT_CODES.success;
      }
      if (error.code.startsWith("commander.")) {
        return EXIT_CODES.invalidInput;
      }
      return EXIT_CODES.failure;
    }

    const info = toErrorInfo(error);

    // In JSON mode, errors are already handled by command handlers
    if (interactionMode !== "json") {
      const theme = createTheme();
      process.stderr.write(`${theme.error("Error:")} ${info.message}\n`);
    }

    if (isDeplixError(error) && error.code === "NOT_IMPLEMENTED") {
      return EXIT_CODES.notImplemented;
    }
    return EXIT_CODES.failure;
  }
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  const program = createProgram();
  const code = await runCli(process.argv, program);
  process.exitCode = code;
  const options = parseGlobalOptions(process.argv);
  if (
    process.platform === "win32" &&
    code === EXIT_CODES.success &&
    program.args.length === 0 &&
    !options.help &&
    !options.version &&
    !options.json &&
    !options.nonInteractive &&
    supportsTui(detectTerminalCapabilities())
  ) {
    // ConPTY can retain a pending console read after the restored TTY is paused.
    process.exit(code);
  }
}

export type { GlobalCliOptions, InteractionMode } from "./context.js";
export { createCliContext } from "./context.js";
export { runMainMenuLoop } from "./prompts/main-menu.js";
