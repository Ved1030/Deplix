/** Supported AI provider identifiers (future). */
export type AiProviderId = "gemini" | "groq" | "openrouter" | "openai" | "anthropic" | "ollama";

/**
 * AI provider configuration. Secrets are referenced by environment variable
 * name only; raw credentials are never stored in project configuration.
 */
export interface AiProviderConfig {
  /** Provider identifier. */
  provider: AiProviderId;
  /** Model name to use with the provider. */
  model?: string;
  /**
   * Name of the environment variable that holds the API key. The key value is
   * read from the environment at runtime and is never persisted to disk.
   */
  apiKeyEnvVar?: string;
  /** Base URL override (e.g. for Ollama or proxies). */
  baseUrl?: string;
}

/** Permission request describing an operation awaiting user approval. */
export interface PermissionRequest {
  /** Unique identifier for the request. */
  id: string;
  /** The kind of operation being requested. */
  operation:
    | "modify-file"
    | "create-file"
    | "delete-file"
    | "execute-command"
    | "network-access"
    | "ai-transmit";
  /** Human-readable description of what will happen. */
  description: string;
  /** Target paths or commands involved, relative to the project when possible. */
  targets: string[];
  /** Whether the request has been granted. */
  granted: boolean;
}
