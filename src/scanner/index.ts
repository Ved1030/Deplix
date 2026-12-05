export * from "./types/index.js";
export * from "./context.js";
export * from "./orchestrator.js";
export * from "./discovery/workspace.js";
export * from "./discovery/ignore-rules.js";
export * from "./discovery/applications.js";
export {
  parseJsonFile,
  parseYamlFile,
  parseTomlFile,
  parseEnvFile,
  parseDockerfile,
  parseComposeFile,
  populateParsedCache,
} from "./parsers/index.js";
export * from "./detectors/registry.js";
export * from "./detectors/builtins.js";
export * from "./intelligence/aggregator.js";
export * from "./intelligence/confidence.js";
export * from "./intelligence/evidence.js";
export * from "./intelligence/relationships.js";
export * from "./intelligence/normalizer.js";

import { registerBuiltinDetectors } from "./detectors/builtins.js";

registerBuiltinDetectors();
