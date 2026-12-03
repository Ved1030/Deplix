import { pathToFileURL } from "node:url";
import chalk from "chalk";
import { Command, CommanderError } from "commander";
import { EXIT_CODES, PRODUCT_NAME, VERSION } from "../constants/index.js";
import { isDeplixError, toErrorInfo } from "../errors/index.js";

const PRODUCT_DESCRIPTION =
  "Local-first deployment intelligence agent for detecting, diagnosing, fixing and deploying applications.";

function printIntro(): void {
  const name = chalk.bold(PRODUCT_NAME);
  const version = chalk.dim(`v${VERSION}`);

  process.stdout.write(`${name} ${version}\n`);
  process.stdout.write("Detect. Diagnose. Fix. Deploy.\n\n");
  process.stdout.write(
    "Phase 1 foundation build: configuration, SDK scaffolding and core contracts.\n",
  );
  process.stdout.write(
    "Diagnostic scanning, automatic repair and AI-assisted fixes are not implemented yet.\n\n",
  );
  process.stdout.write(`Run ${chalk.cyan("deplix --help")} to see available options.\n`);
}

/** Builds the Commander program without parsing arguments. */
export function createProgram(): Command {
  const program = new Command();

  program
    .name(PRODUCT_NAME)
    .description(PRODUCT_DESCRIPTION)
    .version(VERSION, "-v, --version", "Print the Deplix version.")
    .helpOption("-h, --help", "Display help for command.")
    .showHelpAfterError()
    .exitOverride();

  program.action(() => {
    printIntro();
  });

  return program;
}

/**
 * Runs the CLI with the provided argv array (including the node and script
 * entries) and returns a process exit code instead of exiting the process.
 */
export async function runCli(
  argv: readonly string[] = process.argv,
  program: Command = createProgram(),
): Promise<number> {
  try {
    await program.parseAsync([...argv]);
    return EXIT_CODES.success;
  } catch (error) {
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
    process.stderr.write(`${chalk.red("Error:")} ${info.message}\n`);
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
  process.exitCode = await runCli();
}
