import { promptText, promptSelect, isCancelled } from "./base.js";
import type { CancellationToken } from "../utils/cancellation.js";
import type { CliContext } from "../context.js";

/**
 * Prompts the user to select or enter a workspace directory.
 * Returns the selected path or CANCELLED.
 */
export async function promptWorkspace(
  context: CliContext,
  cancellationToken?: CancellationToken,
): Promise<string | symbol> {
  const { output, workspace } = context;

  output.heading("Select Workspace");
  output.muted("");
  output.info(`Current workspace: ${workspace}`);
  output.muted("");

  const action = await promptSelect(
    {
      message: "How would you like to select the workspace?",
      items: [
        { label: "Use current directory", value: "current" },
        { label: "Enter a path", value: "enter" },
        { label: "Return to main menu", value: "back" },
      ],
      initialValue: "current",
    },
    output,
    cancellationToken,
  );

  if (isCancelled(action) || action === "back") {
    return Symbol("cancelled");
  }

  if (action === "current") {
    return workspace;
  }

  // action === "enter"
  const path = await promptText(
    {
      message: "Enter project directory path:",
      placeholder: "Absolute or relative path",
      validate: (value) => {
        if (!value.trim()) return "Path cannot be empty";
        return undefined;
      },
    },
    output,
    cancellationToken,
  );

  return path;
}
