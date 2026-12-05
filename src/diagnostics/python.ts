import { record } from "./context.js";
import type { DiagnosticRule } from "./rules.js";

const radix = 1_000_000;
const release = /^(\d{1,4})(?:\.(\d{1,4}))?(?:\.(\d{1,4}))?$/u;

function numericRelease(input: string) {
  const match = release.exec(input);
  if (!match) return;
  const [, major, minor, patch] = match;
  if (Number(major) > 999) return;
  return {
    value: Number(major) * radix ** 2 + Number(minor ?? 0) * radix + Number(patch ?? 0),
    width: patch !== undefined ? 1 : minor !== undefined ? radix : radix ** 2,
  };
}

/** Compare stable numeric releases only. Unknown syntax must never imply incompatibility. */
export function incompatiblePython(requirement: unknown, version: unknown): boolean {
  if (typeof requirement !== "string" || requirement.length > 256) return false;
  if (typeof version !== "string" && typeof version !== "number") return false;
  const runtime = numericRelease(String(version));
  if (!runtime) return false;
  let lower = runtime.value;
  let upper = lower + runtime.width;
  const exclusions: Array<[number, number]> = [];
  for (const part of requirement.split(",")) {
    const match = /^(~=|==|!=|>=|<=|>|<)\s*(\d+(?:\.\d+){0,2})(\.\*)?$/u.exec(part.trim());
    if (!match?.[2]) return false;
    const pin = numericRelease(match[2]);
    if (!pin) return false;
    const [, operator, , wildcard] = match;
    if (wildcard && (pin.width === 1 || (operator !== "==" && operator !== "!="))) return false;
    const point = pin.value;
    const end = point + (wildcard ? pin.width : 1);
    switch (operator) {
      case "!=":
        exclusions.push([point, end]);
        break;
      case "==":
        lower = Math.max(lower, point);
        upper = Math.min(upper, end);
        break;
      case ">=":
        lower = Math.max(lower, point);
        break;
      case ">":
        lower = Math.max(lower, point + 1);
        break;
      case "<=":
        upper = Math.min(upper, point + 1);
        break;
      case "<":
        upper = Math.min(upper, point);
        break;
      case "~=": {
        if (pin.width === radix ** 2) return false;
        const unit = pin.width === 1 ? radix : radix ** 2;
        lower = Math.max(lower, point);
        upper = Math.min(upper, (Math.floor(point / unit) + 1) * unit);
        break;
      }
    }
  }
  for (const [start, end] of exclusions.sort(([a], [b]) => a - b)) {
    if (start > lower) break;
    lower = Math.max(lower, end);
  }
  return lower >= upper;
}

export const pythonCiRule: DiagnosticRule = {
  id: "RUN-006",
  category: "runtime",
  title: "GitHub Actions Python version conflicts with project requirements",
  description:
    "Compare literal setup-python selections and simple matrices with the root pyproject.toml.",
  technologies: ["Python", "GitHub Actions"],
  severity: "warning",
  impact: "The job may build or test with a Python release unsupported by the project.",
  recommendation:
    "Align the Python version selected by CI with the root project's requires-python constraint.",
  applies: (ctx) => ctx.parsed.toml.has("pyproject.toml"),
  evaluate: (ctx) => {
    const requirement = record(record(ctx.parsed.toml.get("pyproject.toml"))["project"])[
      "requires-python"
    ];
    return [...ctx.parsed.yaml].flatMap(([file, raw]) => {
      if (!/^\.github\/workflows\/[^/]+\.ya?ml$/u.test(file)) return [];
      const workflow = record(raw);
      if (workflow["defaults"]) return [];
      return Object.entries(record(workflow["jobs"])).flatMap(([job, value]) => {
        const definition = record(value);
        if (
          Object.hasOwn(definition, "if") ||
          definition["defaults"] ||
          definition["container"] ||
          !Array.isArray(definition["steps"])
        )
          return [];
        const steps = definition["steps"].map(record);
        const matrix = record(record(definition["strategy"])["matrix"]);
        if (
          matrix["include"] ||
          matrix["exclude"] ||
          !steps.some(
            (step) =>
              !Object.hasOwn(step, "if") &&
              !step["working-directory"] &&
              /^python -m (?:pytest|build|pip install \.)$/u.test(String(step["run"])),
          )
        )
          return [];
        return steps.flatMap((step, index) => {
          if (
            Object.hasOwn(step, "if") ||
            !/^actions\/setup-python@[^\s]+$/u.test(String(step["uses"]))
          )
            return [];
          const pin = record(step["with"])["python-version"];
          const axis =
            typeof pin === "string"
              ? /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/u.exec(pin)?.[1]
              : undefined;
          const values = axis ? matrix[axis] : [pin];
          return Array.isArray(values)
            ? values.flatMap((version: unknown, slot: number) =>
                // YAML numeric parsing loses precision for versions such as an unquoted 3.10.
                typeof version === "string" && incompatiblePython(requirement, version)
                  ? [
                      {
                        file,
                        key: job + ":" + index + ":" + slot,
                        applicationFile: "pyproject.toml",
                        potential: true,
                        detail:
                          "A literal Python runtime selected for the root project is outside its declared stable release range.",
                        evidence: [
                          {
                            file: "pyproject.toml",
                            detail:
                              "The root Python project declares the applicable requires-python constraint.",
                          },
                        ],
                      },
                    ]
                  : [],
              )
            : [];
        });
      });
    });
  },
};
