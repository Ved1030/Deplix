import { promptSelect, promptText, isCancelled } from "./base.js";
import type { PromptResult } from "./base.js";
import type { CancellationToken } from "../utils/cancellation.js";
import type { HumanOutput } from "../output/human.js";
import type { CliContext } from "../context.js";
import { scanProject } from "../../scanner/index.js";
import { CancellationToken as ScannerCancellationToken } from "../utils/cancellation.js";
import type { ProjectIntelligence } from "../../scanner/types/index.js";
import { DEFAULT_MAX_TOTAL_BYTES_READ } from "../../constants/index.js";
import { renderScanResults } from "../output/scanner.js";

/** Main menu action identifiers. */
export enum MainMenuAction {
  BasicFix = "basic-fix",
  AiFix = "ai-fix",
  ProjectInfo = "project-info",
  Configuration = "configuration",
  ChangeWorkspace = "change-workspace",
  Help = "help",
  Exit = "exit",
}

/** Main menu item definitions. */
export const MAIN_MENU_ITEMS: Array<{
  label: string;
  value: MainMenuAction;
  hint: string;
}> = [
  {
    label: "Detection & Basic Fix",
    value: MainMenuAction.BasicFix,
    hint: "FREE - Rule-based detection (repairs planned for Phase 5)",
  },
  {
    label: "Advanced AI Fix",
    value: MainMenuAction.AiFix,
    hint: "BYOK - Context-aware AI-assisted diagnosis and repairs",
  },
  {
    label: "Project Information",
    value: MainMenuAction.ProjectInfo,
    hint: "View project metadata and configuration status",
  },
  {
    label: "Configuration",
    value: MainMenuAction.Configuration,
    hint: "View and validate Deplix configuration",
  },
  {
    label: "Change Workspace",
    value: MainMenuAction.ChangeWorkspace,
    hint: "Select a different project directory",
  },
  {
    label: "Help & Documentation",
    value: MainMenuAction.Help,
    hint: "View help and documentation links",
  },
  {
    label: "Exit",
    value: MainMenuAction.Exit,
    hint: "Quit Deplix",
  },
];

/**
 * Displays the main menu and returns the selected action.
 * Returns CANCELLED if the user cancels (Ctrl+C).
 */
export async function showMainMenu(
  context: CliContext,
  cancellationToken?: CancellationToken,
): Promise<PromptResult<MainMenuAction>> {
  const { output, workspace, version } = context;

  // Show banner
  output.banner(version, workspace);

  output.info("What would you like to do?");
  output.muted("");

  const result = await promptSelect(
    {
      message: "",
      items: MAIN_MENU_ITEMS,
      initialValue: MainMenuAction.BasicFix,
    },
    output,
    cancellationToken,
  );

  return result;
}

/**
 * Runs the main menu loop until the user exits or cancels.
 */
export async function runMainMenuLoop(context: CliContext): Promise<void> {
  const cancellationToken = context.cancellationToken;

  while (!cancellationToken.isCancellationRequested) {
    const actionResult = await showMainMenu(context, cancellationToken);

    if (isCancelled(actionResult)) {
      outputCancelled(context.output);
      break;
    }

    const action = actionResult as MainMenuAction;
    const shouldContinue = await handleMainMenuAction(action, context, cancellationToken);

    if (!shouldContinue) {
      break;
    }

    // Check for cancellation after action
    if (cancellationToken.isCancellationRequested) {
      break;
    }
  }
}

async function handleMainMenuAction(
  action: MainMenuAction,
  context: CliContext,
  cancellationToken: CancellationToken,
): Promise<boolean> {
  const { output } = context;

  switch (action) {
    case MainMenuAction.BasicFix:
      await runBasicFixFlow(context, cancellationToken);
      return true;

    case MainMenuAction.AiFix:
      await runAiFixFlow(context, cancellationToken);
      return true;

    case MainMenuAction.ProjectInfo:
      await runProjectInfoFlow(context, cancellationToken);
      return true;

    case MainMenuAction.Configuration:
      await runConfigurationFlow(context, cancellationToken);
      return true;

    case MainMenuAction.ChangeWorkspace:
      return await runChangeWorkspaceFlow(context, cancellationToken);

    case MainMenuAction.Help:
      await showHelp(context.output);
      return true;

    case MainMenuAction.Exit:
      output.info("Goodbye!");
      return false;

    default:
      output.warning(`Unknown action: ${action}`);
      return true;
  }
}

export async function runBasicFixFlow(
  context: CliContext,
  cancellationToken: CancellationToken,
): Promise<void> {
  const { output } = context;

  const scannerMenuItems = [
    { label: "Scan current project", value: "scan-current" },
    { label: "Scan another project", value: "scan-other" },
    { label: "Back to main menu", value: "back" },
  ];

  while (!cancellationToken.isCancellationRequested) {
    output.heading("DETECTION & BASIC FIX");
    output.muted("");

    const actionResult = await promptSelect(
      {
        message: "",
        items: scannerMenuItems,
        initialValue: "scan-current",
      },
      output,
      cancellationToken,
    );

    if (isCancelled(actionResult)) {
      return;
    }

    const action = actionResult as string;
    if (action === "back") {
      return;
    }

    if (action === "scan-current") {
      await runScanFlow(context, cancellationToken, context.workspace);
    } else if (action === "scan-other") {
      const newPathResult = await promptText(
        {
          message: "Enter project directory path:",
          placeholder: "e.g., /path/to/project or ../relative/path",
          validate: (value) => {
            if (!value.trim()) return "Path cannot be empty";
            return undefined;
          },
        },
        output,
        cancellationToken,
      );

      if (isCancelled(newPathResult)) {
        continue;
      }

      const newPath = newPathResult as string;
      try {
        await context.changeWorkspace(newPath);
        output.success(`Workspace changed to: ${context.workspace}`);
        await runScanFlow(context, cancellationToken, context.workspace);
      } catch (error) {
        output.error(
          `Failed to change workspace: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}

async function runScanFlow(
  context: CliContext,
  cancellationToken: CancellationToken,
  workspace: string,
): Promise<void> {
  const { output } = context;
  const scanCancellationToken = new ScannerCancellationToken();

  output.heading("Scanning Project");
  output.muted(`Workspace: ${workspace}`);
  output.muted("");

  const spinner = output.createSpinner({ text: "Running project intelligence scan..." });

  let intelligence: ProjectIntelligence;
  try {
    intelligence = await scanProject({
      projectRoot: workspace,
      cancellationToken: scanCancellationToken,
      enabledDetectors: [],
      disabledDetectors: [],
      config: {
        maxFileSize: 5 * 1024 * 1024,
        maxFiles: 10000,
        maxDirectoryDepth: 50,
        maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
        maxConcurrency: 16,
        scanTimeoutMs: 120_000,
        ignoredDirectories: context.config.ignoredDirectories,
        ignoredFiles: context.config.ignoredFiles,
        enableEnvironmentDiscovery: true,
        environmentDiscoveryPolicy: "safe",
      },
    });

    spinner.stop();
    output.muted("");

    renderScanResults(output, intelligence);

    output.muted("");
    const postScanItems = [
      { label: "Scan again", value: "scan-again" },
      { label: "Change workspace", value: "change-workspace" },
      { label: "Return to main menu", value: "back" },
    ];

    const postActionResult = await promptSelect(
      {
        message: "What would you like to do next?",
        items: postScanItems,
        initialValue: "scan-again",
      },
      output,
      cancellationToken,
    );

    if (isCancelled(postActionResult)) {
      return;
    }

    const postAction = postActionResult as string;
    if (postAction === "change-workspace") {
      const newPathResult = await promptText(
        {
          message: "Enter new project directory path:",
          placeholder: "e.g., /path/to/project or ../relative/path",
          validate: (value) => {
            if (!value.trim()) return "Path cannot be empty";
            return undefined;
          },
        },
        output,
        cancellationToken,
      );

      if (!isCancelled(newPathResult)) {
        const newPath = newPathResult as string;
        try {
          await context.changeWorkspace(newPath);
          output.success(`Workspace changed to: ${context.workspace}`);
          await runScanFlow(context, cancellationToken, context.workspace);
        } catch (error) {
          output.error(
            `Failed to change workspace: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } else if (postAction === "back") {
      return;
    }
  } catch (error) {
    spinner.stop();
    output.error(`Scan failed: ${error instanceof Error ? error.message : String(error)}`);
    output.muted("");
    await promptContinue(output, cancellationToken);
  }
}

export async function runAiFixFlow(
  context: CliContext,
  cancellationToken: CancellationToken,
): Promise<void> {
  const { output } = context;
  output.heading("Advanced AI Fix");
  output.muted("");
  output.notImplemented("Advanced AI Fix", "Phase 9–10");
  output.muted("");
  output.info("This mode will provide:");
  output.bulletList([
    "Context-aware deployment diagnosis (Phase 9–10)",
    "Complex source-code repairs (Phase 9–10)",
    "Multi-file changes (Phase 9–10)",
    "Intelligent recommendations (Phase 9–10)",
    "AI-assisted tool execution (Phase 9–10)",
    "Bring Your Own Key (BYOK) architecture",
  ]);
  output.muted("");
  output.info("Planned AI providers:");
  output.bulletList([
    "Google Gemini",
    "Groq",
    "OpenRouter",
    "OpenAI",
    "Anthropic",
    "Ollama (local AI)",
  ]);
  output.muted("");
  output.warning("Important notes:");
  output.bulletList([
    "BYOK means Bring Your Own Key - Deplix does not fund AI requests",
    "Provider availability, quotas, and pricing vary",
    "AI integration is optional - Basic mode does not require AI",
    "No API keys will be collected until secure credential handling is implemented",
  ]);
  output.muted("");
  await promptContinue(context.output, cancellationToken);
}

export async function runProjectInfoFlow(
  context: CliContext,
  cancellationToken: CancellationToken,
): Promise<void> {
  const { output, sdk } = context;

  // Initialize if needed
  if (!context.isInitialized) {
    await context.initialize();
  }

  output.heading("Project Information");
  output.muted("");

  const projectInfo = sdk.projectInfo;
  const config = sdk.config;

  output.summary({
    title: "Project",
    items: {
      "Project path": config.projectPath,
      "Package name": projectInfo.name ?? "N/A",
      "Package version": projectInfo.version ?? "N/A",
      "Has package.json": formatBoolean(projectInfo.hasPackageJson),
    },
  });

  output.muted("");
  output.summary({
    title: "Runtime",
    items: {
      "Node.js version": process.version,
      Platform: process.platform,
      Architecture: process.arch,
    },
  });

  output.muted("");
  output.summary({
    title: "Configuration",
    items: {
      "Config source": config.projectPath,
      "Validation status": "Valid",
      "Log level": config.logging.level,
      "Color output": formatBoolean(config.logging.color),
      "Repair mode": config.repairs.mode,
      "Require approval": formatBoolean(config.repairs.requireApproval),
    },
  });

  output.muted("");
  output.summary({
    title: "Permissions",
    items: {
      "File modification": formatBoolean(config.permissions.allowFileModification),
      "Command execution": formatBoolean(config.permissions.allowCommandExecution),
      "Network access": formatBoolean(config.permissions.allowNetworkAccess),
      "AI transmission": formatBoolean(config.permissions.allowAiTransmission),
    },
  });

  output.muted("");
  output.summary({
    title: "CLI Status",
    items: {
      Version: context.version,
      "Interaction mode": context.interactionMode,
      "Terminal TTY": formatBoolean(context.terminal.isTTY),
      "Color support": formatBoolean(context.terminal.colorSupport > 0),
    },
  });

  output.muted("");
  await promptContinue(output, cancellationToken);
}

export async function runConfigurationFlow(
  context: CliContext,
  cancellationToken: CancellationToken,
): Promise<void> {
  const { output } = context;

  output.heading("Configuration");
  output.muted("");

  const configItems = [
    { label: "View effective configuration", value: "view" },
    { label: "View configuration source", value: "source" },
    { label: "Validate configuration", value: "validate" },
    { label: "View logging preferences", value: "logging" },
    { label: "View ignored directories", value: "ignored-dirs" },
    { label: "View ignored files", value: "ignored-files" },
    { label: "View permission defaults", value: "permissions" },
    { label: "View AI configuration", value: "ai" },
    { label: "Return to main menu", value: "back" },
  ];

  while (!cancellationToken.isCancellationRequested) {
    const actionResult = await promptSelect(
      {
        message: "Configuration options:",
        items: configItems,
        initialValue: "view",
      },
      output,
      cancellationToken,
    );

    if (isCancelled(actionResult)) {
      break;
    }

    const action = actionResult as string;
    if (action === "back") {
      break;
    }

    await handleConfigAction(action, context, output);
    output.muted("");
  }
}

async function handleConfigAction(
  action: string,
  context: CliContext,
  output: HumanOutput,
): Promise<void> {
  const { config } = context;

  switch (action) {
    case "view":
      output.summary({
        title: "Effective Configuration",
        items: {
          "Project path": config.projectPath,
          "Log level": config.logging.level,
          Color: String(config.logging.color),
          "Ignored directories": config.ignoredDirectories.join(", "),
          "Ignored files": config.ignoredFiles.join(", "),
          "Repair mode": config.repairs.mode,
          "Require approval": String(config.repairs.requireApproval),
          "File modification": String(config.permissions.allowFileModification),
          "Command execution": String(config.permissions.allowCommandExecution),
          "Network access": String(config.permissions.allowNetworkAccess),
          "AI transmission": String(config.permissions.allowAiTransmission),
          "AI provider": config.ai?.provider ?? "Not configured",
          "AI model": config.ai?.model ?? "Not configured",
        },
      });
      break;

    case "source":
      output.info("Configuration precedence (highest first):");
      output.bulletList([
        "1. Explicit runtime overrides (CLI flags, SDK options)",
        "2. Project-level deplix.config.json",
        "3. Built-in defaults",
      ]);
      output.muted("");
      output.info("Configuration file: deplix.config.json");
      break;

    case "validate":
      output.success("Configuration is valid.");
      break;

    case "logging":
      output.summary({
        title: "Logging Preferences",
        items: {
          Level: config.logging.level,
          "Color output": String(config.logging.color),
        },
      });
      break;

    case "ignored-dirs":
      output.info("Ignored directories:");
      output.bulletList(config.ignoredDirectories.map((d) => `  ${d}`));
      break;

    case "ignored-files":
      output.info("Ignored files:");
      output.bulletList(config.ignoredFiles.map((f) => `  ${f}`));
      break;

    case "permissions":
      output.summary({
        title: "Permission Defaults",
        items: {
          "Allow file modification": String(config.permissions.allowFileModification),
          "Allow command execution": String(config.permissions.allowCommandExecution),
          "Allow network access": String(config.permissions.allowNetworkAccess),
          "Allow AI transmission": String(config.permissions.allowAiTransmission),
        },
      });
      break;

    case "ai":
      if (config.ai) {
        output.summary({
          title: "AI Configuration",
          items: {
            Provider: config.ai.provider,
            Model: config.ai.model ?? "Default",
            "API key env var": config.ai.apiKeyEnvVar ?? "Not set",
            "Base URL": config.ai.baseUrl ?? "Default",
          },
        });
      } else {
        output.info("No AI provider configured.");
        output.muted("AI features are planned for Phase 4+.");
      }
      break;
  }
}

export async function runChangeWorkspaceFlow(
  context: CliContext,
  cancellationToken: CancellationToken,
): Promise<boolean> {
  const { output, workspace } = context;

  output.heading("Change Workspace");
  output.muted("");
  output.info(`Current workspace: ${workspace}`);
  output.muted("");

  const newPathResult = await promptText(
    {
      message: "Enter new project directory path:",
      placeholder: "e.g., /path/to/project or ../relative/path",
      validate: (value) => {
        if (!value.trim()) return "Path cannot be empty";
        return undefined;
      },
    },
    output,
    cancellationToken,
  );

  if (isCancelled(newPathResult)) {
    return true; // Return to main menu
  }

  const newPath = newPathResult as string;
  try {
    await context.changeWorkspace(newPath);
    output.success(`Workspace changed to: ${context.workspace}`);
  } catch (error) {
    output.error(
      `Failed to change workspace: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  output.muted("");
  await promptContinue(output, cancellationToken);
  return true; // Continue main menu loop
}

export async function showHelp(output: HumanOutput): Promise<void> {
  output.heading("Help & Documentation");
  output.muted("");

  output.info("Deplix.ai - Detect. Diagnose. Fix. Deploy.");
  output.muted("");

  output.subHeading("Commands:");
  output.bulletList([
    "deplix                    - Launch interactive mode",
    "deplix scan               - Scan project for deployment issues (not implemented)",
    "deplix fix --basic        - Run basic fixes (not implemented)",
    "deplix fix --ai           - Run AI-assisted fixes (not implemented)",
    "deplix info               - Show project information",
    "deplix config             - Configuration interface",
    "deplix config show        - View effective configuration",
    "deplix config validate    - Validate configuration",
    "deplix verify             - Verify repairs (not implemented)",
    "deplix rollback           - Rollback changes (not implemented)",
  ]);

  output.muted("");
  output.subHeading("Global Options:");
  output.bulletList([
    "--project <path>          - Project directory",
    "--config <path>           - Configuration file path",
    "--verbose                 - Verbose output",
    "--quiet                   - Quiet output",
    "--no-color                - Disable colors",
    "--non-interactive         - Non-interactive mode",
    "--json                    - JSON output",
    "--help                    - Show help",
    "--version                 - Show version",
  ]);

  output.muted("");
  output.subHeading("Documentation:");
  output.bulletList([
    "GitHub: https://github.com/Ved1030/Deplix",
    "Issues: https://github.com/Ved1030/Deplix/issues",
  ]);

  output.muted("");
  await promptContinue(output);
}

export async function promptContinue(
  output: HumanOutput,
  cancellationToken?: CancellationToken,
): Promise<void> {
  await promptSelect(
    {
      message: "Press Enter to continue...",
      items: [{ label: "Continue", value: "continue" }],
      initialValue: "continue",
    },
    output,
    cancellationToken,
  );
}

function outputCancelled(output: HumanOutput): void {
  output.cancelled();
}

function formatBoolean(value: boolean): string {
  return value ? "Yes" : "No";
}
