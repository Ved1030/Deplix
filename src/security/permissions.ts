import { PermissionDeniedError } from "../errors/index.js";
import type { PermissionRequest, PermissionSettings } from "../types/index.js";

/** Operations that can require explicit permission. */
export type PermissionOperation = PermissionRequest["operation"];

/**
 * Safe default permission settings: every privileged capability is denied. The
 * advanced permission manager will be implemented in a later phase.
 */
export function createDefaultPermissionSettings(): PermissionSettings {
  return {
    allowFileModification: false,
    allowCommandExecution: false,
    allowNetworkAccess: false,
    allowAiTransmission: false,
  };
}

/** Maps an operation to the configuration flag that controls it. */
export function isOperationAllowed(
  settings: PermissionSettings,
  operation: PermissionOperation,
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
 * Throws {@link PermissionDeniedError} unless the operation is explicitly
 * permitted by the supplied settings.
 */
export function assertOperationAllowed(
  settings: PermissionSettings,
  operation: PermissionOperation,
): void {
  if (!isOperationAllowed(settings, operation)) {
    throw new PermissionDeniedError(
      `The operation "${operation}" is not permitted by the current security policy.`,
      { details: { operation } },
    );
  }
}
