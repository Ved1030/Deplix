import type { Scenario } from "../corpus.js";
import { correctedCorpus } from "../correction.js";

const getScenario = (id: string) => {
  const scenario = correctedCorpus.find((item) => item.id === id);
  if (!scenario) throw new Error("Missing source capability transition fixture.");
  return scenario;
};

// The original scenarios and their historical classifications remain frozen.
export const sourceTransitions: readonly Scenario[] = [
  {
    ...getScenario("exports-gap"),
    kind: "broken",
    unsupported: [],
    statuses: { "DEP-006": "evaluated" },
    faults: [
      {
        rule: "DEP-006",
        file: "packages/app/main.mjs",
        why: "The declared workspace package export map does not expose the imported subpath.",
        severity: "warning",
        certainty: "potential",
        application: "packages-app",
        service: null,
        evidence: ["packages/app/main.mjs", "packages/tool/package.json"],
      },
    ],
  },
  {
    ...getScenario("react-alias"),
    kind: "healthy",
    unsupported: [],
    statuses: { "DEP-005": "evaluated" },
  },
];
