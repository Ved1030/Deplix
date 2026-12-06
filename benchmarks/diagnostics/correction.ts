import { corpus, type Fault, type Scenario } from "./corpus.js";

export const correctedVersion = "1.0.1";

// The composed checkout contains two independent failing Dockerfile references.
// The first manifest annotated image-builder and omitted builder. The latter
// also has an explicit Dockerfile.api reference at the existing root context.
const omittedBuilder: Fault = {
  rule: "DOCK-004",
  file: "compose.yaml",
  application: "root",
  service: "builder",
  severity: "error",
  certainty: "confirmed",
  evidence: ["compose.yaml"],
  why: "The separately declared builder service uses the workspace root and explicitly names Dockerfile.api, which is absent from the checkout.",
};

export const correctedCorpus: readonly Scenario[] = corpus.map((scenario) =>
  scenario.id === "migration-review"
    ? {
        ...scenario,
        behavior: scenario.behavior + " " + omittedBuilder.why,
        faults: [...scenario.faults, omittedBuilder],
      }
    : scenario,
);
