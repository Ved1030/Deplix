import { correctedCorpus } from "../correction.js";
import type { Scenario } from "../corpus.js";

const original = correctedCorpus.find(({ id }) => id === "python-entry-gap");
if (!original) throw new Error("The frozen Python startup fixture is missing.");

export const pythonTransitions: readonly Scenario[] = [
  {
    ...original,
    kind: "broken",
    unsupported: [],
    statuses: { "APP-003": "evaluated" },
    faults: [
      {
        rule: "APP-003",
        file: "Dockerfile",
        application: "root",
        service: null,
        severity: "warning",
        certainty: "potential",
        why: "A literal Gunicorn entry names a module absent from the adjacent Python project.",
        evidence: ["Dockerfile"],
      },
    ],
  },
];
