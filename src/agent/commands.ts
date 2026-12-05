interface CommandDefinition {
  name: string;
  description: string;
  aliases: readonly string[];
  argument?: "application" | "path" | "mode" | "validate" | "filters" | "finding" | "category";
  phase?: number;
}

export const commands = [
  {
    name: "scan",
    description: "Refresh project intelligence",
    aliases: [
      "scan my project",
      "scan this workspace",
      "analyze my project",
      "inspect my codebase",
    ],
  },
  {
    name: "project",
    description: "Show project intelligence",
    aliases: ["show my project information", "show project information"],
  },
  {
    name: "apps",
    description: "Show discovered applications",
    aliases: ["show my applications", "list applications"],
  },
  {
    name: "frameworks",
    description: "Show detected frameworks",
    aliases: ["what frameworks am i using", "show my frameworks"],
  },
  {
    name: "dependencies",
    description: "List dependencies and versions",
    aliases: ["list my dependencies", "show my dependencies", "deps"],
    argument: "application",
  },
  {
    name: "env",
    description: "Show environment variable names",
    aliases: ["show my environment variables", "show my environment references"],
  },
  {
    name: "docker",
    description: "Inspect Docker and Compose configuration",
    aliases: ["inspect docker configuration", "show my docker configuration"],
  },
  {
    name: "infrastructure",
    description: "List infrastructure and deployment configuration",
    aliases: ["show my infrastructure"],
  },
  {
    name: "database",
    description: "List detected databases",
    aliases: ["which database am i using", "what databases are detected"],
  },
  {
    name: "runtime",
    description: "Show runtimes and package managers",
    aliases: ["show my runtime", "which package manager am i using"],
  },
  {
    name: "config",
    description: "Show or validate configuration",
    aliases: ["show deplix configuration", "show my configuration", "validate my configuration"],
    argument: "validate",
  },
  {
    name: "workspace",
    description: "Change workspace",
    aliases: ["change workspace"],
    argument: "path",
  },
  { name: "mode", description: "Switch working mode", aliases: ["change mode"], argument: "mode" },
  { name: "status", description: "Show operation and cache status", aliases: ["status"] },
  { name: "clear", description: "Clear the visible conversation", aliases: [] },
  { name: "help", description: "Show commands and keyboard shortcuts", aliases: ["help"] },
  { name: "exit", description: "Exit Deplix", aliases: ["exit"] },
  {
    name: "diagnose",
    description: "Run deployment diagnostics",
    aliases: [
      "diagnose my project",
      "find deployment issues",
      "find deployment issues in my project",
      "check my project for errors",
      "refresh diagnosis",
    ],
    argument: "filters",
  },
  {
    name: "issues",
    description: "Review diagnostic findings",
    aliases: ["show deployment issues"],
    argument: "filters",
  },
  { name: "critical", description: "Review critical findings", aliases: ["show critical issues"] },
  { name: "warnings", description: "Review warning findings", aliases: ["show warnings"] },
  {
    name: "explain",
    description: "Explain a diagnostic finding",
    aliases: ["explain this finding", "what is the root cause", "which application is affected"],
    argument: "finding",
  },
  {
    name: "recommend",
    description: "Recommend remediation for a finding",
    aliases: ["show recommendations"],
    argument: "finding",
  },
  {
    name: "diagnostic-status",
    description: "Explain diagnostic check outcomes",
    aliases: ["why is this report partial", "which checks could not run"],
  },
  { name: "rules", description: "List diagnostic rules", aliases: [], argument: "category" },
  { name: "fix", description: "Apply repairs", aliases: [], phase: 5 },
  { name: "verify", description: "Verify repairs", aliases: [], phase: 6 },
  { name: "rollback", description: "Roll back repairs", aliases: [], phase: 6 },
  { name: "model", description: "Select an AI model", aliases: [], phase: 9 },
] as const satisfies readonly CommandDefinition[];

export type CommandName = (typeof commands)[number]["name"];
export type AgentAction = { name: CommandName; argument: string };
export type AgentMode = "local" | "ai";

function definition(command: (typeof commands)[number]): CommandDefinition {
  return command;
}

export function commandUsage(command: CommandDefinition): string {
  return `/${command.name}${command.argument ? ` [${command.argument}]` : ""}`;
}

export function searchCommands(query: string): readonly (typeof commands)[number][] {
  const normalized = query.trim().replace(/^\//, "").toLowerCase();
  return commands
    .filter(({ name, description, aliases }) =>
      [name, description, ...aliases].some((text) => text.toLowerCase().includes(normalized)),
    )
    .sort((left, right) => Number(right.name === normalized) - Number(left.name === normalized));
}

export function routeIntent(input: string): AgentAction | string {
  const text = input.trim();
  const normalized = text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?.!]+$/, "");
  if (!text.startsWith("/")) {
    const command = commands.find((entry) => definition(entry).aliases.includes(normalized));
    if (command) {
      return {
        name: command.name,
        argument: normalized === "validate my configuration" ? "validate" : "",
      };
    }
    const scoped = /^show (?:my )?(.{1,120}) dependencies$/.exec(normalized);
    if (scoped?.[1]) return { name: "dependencies", argument: scoped[1] };
    const diagnosticCategories: Record<string, string> = {
      "check docker configuration": "docker",
      "find missing environment variables": "environment",
      "check dependency problems": "dependencies",
      "check runtime compatibility": "runtime",
      "show runtime compatibility problems": "runtime",
      "show dependency issues": "dependencies",
      "check workspace dependencies": "dependencies",
      "check python runtime compatibility": "runtime",
      "check build configuration": "build",
      "check reverse-proxy configuration": "proxy",
      "check environment configuration": "environment",
      "check my environment configuration": "environment",
      "check database configuration": "database",
      "check nginx configuration": "proxy",
      "check deployment configuration": "deployment",
      "show security issues": "security",
    };
    const category = diagnosticCategories[normalized];
    if (Object.hasOwn(diagnosticCategories, normalized) && category)
      return { name: "diagnose", argument: category };
    const app = /^diagnose my ([\w.-]{1,120})$/u.exec(normalized)?.[1];
    if (app) return { name: "diagnose", argument: "--app " + app };
    if (normalized === "explain the first issue") return { name: "explain", argument: "first" };
    if (normalized === "how can i fix this issue") return { name: "recommend", argument: "" };
    return "Request unavailable. Try /scan, /diagnose or /help.";
  }

  const match = /^\/([a-z-]+)(?:\s+([\s\S]*))?$/i.exec(text);
  const command = commands.find(
    (entry) =>
      entry.name === match?.[1]?.toLowerCase() ||
      definition(entry).aliases.includes(match?.[1]?.toLowerCase() ?? "/"),
  );
  if (!command) return "Unknown command. Use /help to see available commands.";
  const { argument: argumentType, phase } = definition(command);
  if (phase) return `/${command.name} is planned for Phase ${phase}.`;
  const argument = (match?.[2] ?? "").trim().replace(/^"([^"]*)"$/, "$1");
  if (
    argument &&
    (!argumentType ||
      /\p{Cc}/u.test(argument) ||
      (argumentType === "mode" && argument !== "local" && argument !== "ai") ||
      (argumentType === "validate" && argument !== "validate"))
  ) {
    return `Usage: ${commandUsage(command)}`;
  }
  return { name: command.name, argument };
}
