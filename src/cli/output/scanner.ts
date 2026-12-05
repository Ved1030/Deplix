import type { HumanOutput } from "./human.js";
import type { ProjectIntelligence } from "../../scanner/types/index.js";

export function renderScanResults(output: HumanOutput, intelligence: ProjectIntelligence): void {
  output.heading("DEPLIX.AI");
  output.muted("Detect. Diagnose. Fix. Deploy.");
  output.muted("");

  output.subHeading("PROJECT OVERVIEW");
  output.muted("");

  output.summary({
    title: "",
    items: {
      Project: intelligence.project.name ?? "unknown",
      Workspace: intelligence.project.projectRoot,
      "Project type":
        intelligence.applications.length > 1 ? "Multi-application" : "Single application",
    },
  });
  output.muted("");

  output.subHeading("ARCHITECTURE");
  output.muted("");

  output.summary({
    title: "",
    items: {
      Applications: String(intelligence.applications.length),
      Services: String(intelligence.services.length),
      "Application roots":
        intelligence.applications.map((a) => a.relativePath).join(", ") || "none",
    },
  });
  output.muted("");

  output.subHeading("TECHNOLOGY STACK");
  output.muted("");

  const languages =
    intelligence.languages
      .filter((l) => l.role === "primary" || l.role === "secondary")
      .map((l) => l.language)
      .join(", ") || "unknown";
  const frontendFrameworks = intelligence.frameworks
    .filter((f) => f.category === "frontend")
    .map((f) => f.framework);
  const backendFrameworks = intelligence.frameworks
    .filter((f) => f.category === "backend" || f.category === "fullstack")
    .map((f) => f.framework);
  const databases = intelligence.databases.map((d) => d.technology);
  const caches = intelligence.databases
    .filter((d) => d.category === "cache")
    .map((d) => d.technology);
  const packageManagers = intelligence.packageManagers
    .filter((pm) => pm.name !== "unknown")
    .map((pm) => pm.name);
  const containers = intelligence.containers.length > 0 ? ["Docker"] : [];
  const reverseProxies = intelligence.infrastructure
    .filter((i) => i.category === "reverse-proxy")
    .map((i) => i.technology);
  const cicd = intelligence.cicd.map((c) => c.provider);

  output.summary({
    title: "",
    items: {
      Languages: languages,
      Frontend: frontendFrameworks.join(", ") || "none",
      Backend: backendFrameworks.join(", ") || "none",
      Database: databases.join(", ") || "none",
      Cache: caches.join(", ") || "none",
      "Package manager": packageManagers.join(", ") || "unknown",
      Container: containers.join(", ") || "none",
      "Reverse proxy": reverseProxies.join(", ") || "none",
      "CI/CD": cicd.join(", ") || "none",
    },
  });
  output.muted("");

  if (intelligence.applications.length > 0) {
    output.subHeading("DISCOVERED APPLICATIONS");
    output.muted("");

    for (const app of intelligence.applications) {
      const frameworks = app.frameworks.map((f) => f.framework).join(", ") || "unknown";
      output.featureStatus(`${app.name} (${app.type})`, frameworks, true);
    }
    output.muted("");
  }

  if (intelligence.services.length > 0) {
    output.subHeading("DISCOVERED SERVICES");
    output.muted("");

    for (const service of intelligence.services) {
      const role = service.role;
      const frameworks = service.frameworks.map((f) => f.framework).join(", ") || "unknown";
      output.featureStatus(`${service.name} (${role})`, frameworks, true);
    }
    output.muted("");
  }

  output.subHeading("ENVIRONMENT INTELLIGENCE");
  output.muted("");

  output.summary({
    title: "",
    items: {
      "Referenced variables": String(intelligence.environment.referencedVariables.length),
      "Declared variables": String(intelligence.environment.declaredVariables.length),
      "Public-prefixed variables": String(intelligence.environment.publicPrefixedCount),
      "Declaration discovery": intelligence.environment.declarationDiscoveryStatus,
    },
  });
  output.muted("");

  output.subHeading("SCAN SUMMARY");
  output.muted("");

  output.summary({
    title: "",
    items: {
      "Files discovered": String(intelligence.scan.filesDiscovered),
      "Files parsed": String(intelligence.scan.filesParsed),
      "Files scanned for env": String(intelligence.scan.filesScannedForEnv),
      "Unique files inspected": String(intelligence.scan.uniqueFilesInspected),
      "Files skipped": String(intelligence.scan.filesSkipped),
      "Directories inspected": String(intelligence.scan.directoriesInspected),
      "Detectors run": String(intelligence.scan.detectorsExecuted),
      "Services discovered": String(intelligence.services.length),
      "Applications discovered": String(intelligence.applications.length),
      Duration: `${intelligence.scan.durationMs}ms`,
      "Files modified": "0",
    },
  });
  output.muted("");

  output.success("Project intelligence scan completed.");
}
