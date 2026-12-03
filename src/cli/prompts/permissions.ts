import { promptConfirm, promptSelect, isCancelled } from "./base.js";
import type { CancellationToken } from "../utils/cancellation.js";
import type { HumanOutput } from "../output/human.js";
import type { PermissionSettings } from "../../types/index.js";
import type { PermissionRequest } from "../../types/index.js";

/** Permission request with context for the prompt. */
export interface PermissionPromptRequest extends PermissionRequest {
  /** Human-readable reason for the request. */
  reason: string;
  /** Affected files or resources. */
  affectedResources?: string[];
  /** Whether the operation is reversible. */
  reversible?: boolean;
  /** Consequences of denial. */
  denialConsequences?: string;
}

/** Result of a permission prompt. */
export interface PermissionPromptResult {
  /** Whether permission was granted. */
  granted: boolean;
  /** Whether the user chose "remember" (not implemented in Phase 2). */
  remember?: boolean;
}

/**
 * Prompts the user for permission to perform a privileged operation.
 * Returns { granted: false } in non-interactive mode or if cancelled.
 */
export async function promptPermission(
  request: PermissionPromptRequest,
  output: HumanOutput,
  cancellationToken?: CancellationToken,
  settings?: PermissionSettings,
): Promise<PermissionPromptResult> {
  // In non-interactive mode, default to denial
  if (!cancellationToken || cancellationToken.isCancellationRequested) {
    return { granted: false };
  }

  // Check if operation is already allowed by settings
  if (settings && isOperationAllowedBySettings(settings, request.operation)) {
    return { granted: true };
  }

  output.heading("Permission Required");
  output.muted("");
  output.warning(`Operation: ${request.operation}`);
  output.info(`Reason: ${request.reason}`);
  output.muted("");

  if (request.affectedResources && request.affectedResources.length > 0) {
    output.info("Affected resources:");
    for (const resource of request.affectedResources) {
      output.muted(`  • ${resource}`);
    }
    output.muted("");
  }

  if (request.reversible !== undefined) {
    output.info(`Reversible: ${request.reversible ? "Yes" : "No"}`);
  }

  if (request.denialConsequences) {
    output.warning(`If denied: ${request.denialConsequences}`);
  }

  output.muted("");

  const grantedResult = await promptConfirm(
    {
      message: `Allow this operation?`,
      initialValue: false,
    },
    output,
    cancellationToken,
  );

  if (isCancelled(grantedResult)) {
    return { granted: false };
  }

  const granted = grantedResult as boolean;
  return { granted };
}

/**
 * Prompts for multiple permissions at once.
 */
export async function promptPermissions(
  requests: PermissionPromptRequest[],
  output: HumanOutput,
  cancellationToken?: CancellationToken,
  settings?: PermissionSettings,
): Promise<Map<string, PermissionPromptResult>> {
  const results = new Map<string, PermissionPromptResult>();

  for (const request of requests) {
    const result = await promptPermission(request, output, cancellationToken, settings);
    results.set(request.operation, result);

    if (!result.granted) {
      // Stop on first denial
      break;
    }
  }

  return results;
}

function isOperationAllowedBySettings(
  settings: PermissionSettings,
  operation: PermissionRequest["operation"],
): boolean {
  switch (operation) {
    case "modify-file":
    case "create-file":
    case "delete-file":
      return settings.allowFileModification;
    case "execute-command":
      return settings.allowCommandExecution;
    case "network-access":
      return settings.allowNetworkAccess;
    case "ai-transmit":
      return settings.allowAiTransmission;
    default:
      return false;
  }
}

/**
 * Shows a permission summary for the current configuration.
 */
export function showPermissionSummary(settings: PermissionSettings, output: HumanOutput): void {
  output.summary({
    title: "Current Permission Settings",
    items: {
      "File modification": settings.allowFileModification ? "Allowed" : "Denied",
      "Command execution": settings.allowCommandExecution ? "Allowed" : "Denied",
      "Network access": settings.allowNetworkAccess ? "Allowed" : "Denied",
      "AI transmission": settings.allowAiTransmission ? "Allowed" : "Denied",
    },
  });
}

/**
 * Prompts the user to configure permissions interactively.
 * Note: This only shows current state in Phase 2; actual modification
 * requires configuration file changes.
 */
export async function promptPermissionConfiguration(
  settings: PermissionSettings,
  output: HumanOutput,
  cancellationToken?: CancellationToken,
): Promise<PermissionSettings> {
  output.heading("Permission Configuration");
  output.muted("");
  output.info("Current permissions (modify deplix.config.json to change):");
  output.muted("");

  showPermissionSummary(settings, output);

  output.muted("");
  output.warning("Note: Permission changes require editing deplix.config.json directly.");
  output.info("This interactive editor will be implemented in a later phase.");

  await promptSelect(
    {
      message: "Press Enter to continue...",
      items: [{ label: "Continue", value: "continue" }],
      initialValue: "continue",
    },
    output,
    cancellationToken,
  );

  return settings; // Unchanged in Phase 2
}
