import { vi } from "vitest";
import { CancellationToken } from "../../src/cli/utils/cancellation.js";
import { Logger } from "../../src/logging/index.js";
import type { TerminalCapabilities } from "../../src/cli/utils/terminal.js";
import { ColorSupport } from "../../src/cli/utils/terminal.js";
import type { HumanOutput } from "../../src/cli/output/human.js";
import type { CliContext } from "../../src/cli/context.js";
import type { PermissionRequest } from "../../src/types/index.js";
import type { PermissionPromptRequest } from "../../src/cli/prompts/permissions.js";
import type {
  DiagnosticFinding,
  DiagnosticCategory,
  DiagnosticSeverity,
  FileLocation,
} from "../../src/types/index.js";

/**
 * Creates a complete, typed CancellationToken for testing.
 */
export function createTestCancellationToken(): CancellationToken {
  return new CancellationToken();
}

/**
 * Creates a complete, typed Logger for testing.
 */
export function createTestLogger(
  level: "silent" | "debug" | "info" | "warn" | "error" = "silent",
): Logger {
  return new Logger({ level, color: false });
}

/**
 * Creates a complete TerminalCapabilities fixture for testing.
 */
export function createTestTerminalCapabilities(
  overrides: Partial<TerminalCapabilities> = {},
): TerminalCapabilities {
  return {
    isTTY: true,
    isStderrTTY: true,
    width: 80,
    height: 24,
    colorSupport: ColorSupport.TrueColor,
    unicodeSupport: true,
    isDumb: false,
    isCI: false,
    noColor: false,
    forceColor: false,
    term: "xterm-256color",
    termProgram: undefined,
    isWindows: false,
    ...overrides,
  };
}

/**
 * Creates a minimal HumanOutput mock for testing.
 */
export function createMockHumanOutput(): HumanOutput {
  return {
    banner: vi.fn(),
    compactBanner: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    heading: vi.fn(),
    subHeading: vi.fn(),
    muted: vi.fn(),
    keyValue: vi.fn(),
    bulletList: vi.fn(),
    featureStatus: vi.fn(),
    emptyState: vi.fn(),
    notImplemented: vi.fn(),
    cancelled: vi.fn(),
    table: vi.fn(() => ""),
    keyValueTable: vi.fn(() => ""),
    summary: vi.fn(),
    statusDisplay: vi.fn(() => ""),
    statusList: vi.fn(() => ""),
    progressBar: vi.fn(() => ""),
    createSpinner: vi.fn(),
    withSpinner: vi.fn(),
  };
}

/**
 * Creates a complete PermissionRequest fixture for testing.
 */
export function createTestPermissionRequest(
  overrides: Partial<PermissionRequest> = {},
): PermissionRequest {
  return {
    id: "test-permission-1",
    operation: "modify-file",
    description: "Test permission request",
    targets: ["/test/path"],
    granted: false,
    ...overrides,
  };
}

/**
 * Creates a complete PermissionPromptRequest fixture for testing.
 */
export function createTestPermissionPromptRequest(
  overrides: Partial<PermissionPromptRequest> = {},
): PermissionPromptRequest {
  return {
    id: "test-permission-1",
    operation: "modify-file",
    description: "Test permission request",
    targets: ["/test/path"],
    granted: false,
    reason: "Test reason",
    ...overrides,
  };
}

/**
 * Creates a complete DiagnosticFinding fixture for testing.
 */
export function createTestDiagnosticFinding(
  overrides: Partial<DiagnosticFinding> = {},
): DiagnosticFinding {
  return {
    id: "test-diagnostic-1",
    ruleId: "test-rule",
    category: "configuration" as DiagnosticCategory,
    severity: "warning" as DiagnosticSeverity,
    title: "Test Diagnostic",
    description: "Test diagnostic message",
    evidence: [],
    location: {
      relativePath: "/test/file.ts",
      line: 10,
      column: 5,
    },
    confidence: 0.9,
    repairAvailable: false,
    recommendedAction: "Test action",
    ...overrides,
  };
}

/**
 * Creates a complete FileLocation fixture for testing.
 */
export function createTestFileLocation(overrides: Partial<FileLocation> = {}): FileLocation {
  return {
    relativePath: "/test/file.ts",
    line: 10,
    column: 5,
    ...overrides,
  };
}

/**
 * Creates a complete CliContext mock for testing.
 */
export function createMockCliContext(overrides: Partial<CliContext> = {}): CliContext {
  const mockSdk = {
    isInitialized: true,
    config: {
      projectPath: "/test/project",
      logging: { level: "silent" as const, color: true },
      ignoredDirectories: ["node_modules", ".git"],
      ignoredFiles: ["package-lock.json"],
      diagnostics: {},
      repairs: { mode: "basic" as const, requireApproval: true },
      permissions: {
        allowFileModification: false,
        allowCommandExecution: false,
        allowNetworkAccess: false,
        allowAiTransmission: false,
      },
    },
    projectInfo: {
      projectPath: "/test/project",
      hasPackageJson: true,
      name: "test-project",
      version: "1.0.0",
      architecture: {
        frontend: false,
        backend: false,
        database: false,
        container: false,
        hints: [],
      },
      frameworks: [],
    },
    version: "0.1.0",
    initialize: vi.fn().mockResolvedValue(undefined),
  } as unknown as CliContext["sdk"];

  return {
    workspace: "/test/project",
    sdk: mockSdk,
    config: mockSdk.config,
    terminal: createTestTerminalCapabilities(),
    output: createMockHumanOutput(),
    logger: createTestLogger(),
    interactionMode: "interactive",
    cancellationToken: createTestCancellationToken(),
    permissions: mockSdk.config.permissions,
    version: "0.1.0",
    isInitialized: true,
    initialize: vi.fn().mockResolvedValue(undefined),
    changeWorkspace: vi.fn().mockResolvedValue(undefined),
    setInteractionMode: vi.fn(),
    dispose: vi.fn(),
    ...overrides,
  };
}

export { createTempDir, removeTempDir } from "./temp.js";
