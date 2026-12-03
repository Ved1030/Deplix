import { promptSelect, isCancelled } from "./base.js";
import type { CancellationToken } from "../utils/cancellation.js";
import type { HumanOutput } from "../output/human.js";
import { type AI_PROVIDER_IDS } from "../../constants/index.js";

/** AI provider information. */
export interface AiProviderInfo {
  id: (typeof AI_PROVIDER_IDS)[number];
  name: string;
  description: string;
  requiresApiKey: boolean;
  localOnly: boolean;
  website: string;
}

/** Planned AI providers with metadata. */
export const PLANNED_PROVIDERS: AiProviderInfo[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    description: "Google's multimodal AI models with generous free tier",
    requiresApiKey: true,
    localOnly: false,
    website: "https://ai.google.dev/",
  },
  {
    id: "groq",
    name: "Groq",
    description: "Ultra-fast inference for open models (Llama, Mixtral, etc.)",
    requiresApiKey: true,
    localOnly: false,
    website: "https://groq.com/",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "Unified API for 100+ models (OpenAI, Anthropic, open source)",
    requiresApiKey: true,
    localOnly: false,
    website: "https://openrouter.ai/",
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "GPT models (GPT-4, GPT-3.5) via OpenAI API",
    requiresApiKey: true,
    localOnly: false,
    website: "https://platform.openai.com/",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude models via Anthropic API",
    requiresApiKey: true,
    localOnly: false,
    website: "https://console.anthropic.com/",
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    description: "Run LLMs locally on your machine (no API key needed)",
    requiresApiKey: false,
    localOnly: true,
    website: "https://ollama.ai/",
  },
];

/**
 * Displays the AI provider selection interface.
 * Returns the selected provider ID or a cancellation symbol.
 */
export async function showAiProviderSelection(
  output: HumanOutput,
  cancellationToken?: CancellationToken,
): Promise<(typeof AI_PROVIDER_IDS)[number] | symbol> {
  output.heading("Advanced AI Fix - Provider Selection");
  output.muted("");
  output.info("Select an AI provider for context-aware deployment diagnosis and repairs.");
  output.muted("");

  output.warning("Important notes:");
  output.bulletList([
    "BYOK = Bring Your Own Key - Deplix does not fund or provide API keys",
    "Provider availability, quotas, and pricing vary by provider",
    "AI integration is optional - Basic mode works without AI",
    "No API keys will be collected until secure credential handling is implemented (Phase 9–10)",
    "This interface shows PLANNED providers - actual integration not yet implemented",
  ]);
  output.muted("");

  const providerItems = PLANNED_PROVIDERS.map((provider) => ({
    label: provider.name + (provider.localOnly ? " (Local)" : ""),
    value: provider.id,
    hint: provider.description,
    disabled: true, // All disabled in Phase 2
  }));

  const items = [
    ...providerItems,
    { label: "Return to main menu", value: "back" as const, hint: "Go back without selecting" },
  ];

  const result = await promptSelect(
    {
      message: "Select AI provider (all planned, not yet implemented):",
      items,
      initialValue: "gemini",
    },
    output,
    cancellationToken,
  );

  if (isCancelled(result) || result === "back") {
    return Symbol("cancelled");
  }

  // Show provider details
  const provider = PLANNED_PROVIDERS.find((p) => p.id === result);
  if (provider) {
    output.muted("");
    output.summary({
      title: provider.name,
      items: {
        Description: provider.description,
        "Requires API key": provider.requiresApiKey ? "Yes" : "No (local)",
        "Local only": provider.localOnly ? "Yes" : "No",
        Website: provider.website,
        Status: "Planned - not implemented in Phase 2",
      },
    });
    output.muted("");
    await promptContinue(output, cancellationToken);
  }

  return result as (typeof AI_PROVIDER_IDS)[number];
}

async function promptContinue(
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

/**
 * Shows information about BYOK (Bring Your Own Key) architecture.
 */
export function showByokInfo(output: HumanOutput): void {
  output.heading("Bring Your Own Key (BYOK) Architecture");
  output.muted("");

  output.info("Deplix follows a BYOK model for AI features:");
  output.bulletList([
    "You provide your own API keys via environment variables",
    "Deplix never stores, logs, or transmits your API keys",
    "API keys are referenced by environment variable name only",
    "Configuration stores only the variable name (e.g., OPENAI_API_KEY)",
    "No mandatory paid services or Deplix-funded inference",
  ]);

  output.muted("");
  output.info("Planned credential handling:");
  output.bulletList([
    "Environment variables only (no config file storage)",
    "Optional encrypted local credential store (future)",
    "Per-provider API key environment variable configuration",
    "Automatic redaction from all logs and output",
  ]);

  output.muted("");
  output.warning("Current status: AI provider integration is not implemented yet.");
  output.info("This information describes the PLANNED architecture for Phase 9–10.");
}
