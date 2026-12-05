import type {
  ServiceIntelligence,
  ServiceRelationship,
  ContainerIntelligence,
} from "../types/index.js";
import { createEvidence } from "./evidence.js";
import { CONFIDENCE_HIGH, CONFIDENCE_MEDIUM, CONFIDENCE_LOW } from "../types/index.js";

export function inferRelationships(
  services: readonly ServiceIntelligence[],
  containers: readonly ContainerIntelligence[],
): ServiceRelationship[] {
  const relationships: ServiceRelationship[] = [];
  const serviceMap = new Map(services.map((s) => [s.name, s]));

  for (const container of containers) {
    for (const compose of container.composeFiles) {
      for (const service of compose.services) {
        const sourceService = serviceMap.get(service.name);
        if (!sourceService) continue;

        for (const depName of service.dependsOn) {
          const targetService = serviceMap.get(depName);
          if (!targetService) continue;

          relationships.push({
            id: `${sourceService.id}-depends-on-${targetService.id}`,
            sourceServiceId: sourceService.id,
            targetServiceId: targetService.id,
            type: "depends-on",
            evidence: [
              createEvidence(
                "compose-service",
                compose.path ?? "docker-compose.yml",
                `${service.name} depends on ${depName}`,
                "relationship-inferrer",
                { relativePath: compose.path ?? "docker-compose.yml" },
              ),
            ],
            confidence: CONFIDENCE_HIGH,
          });
        }
      }
    }
  }

  for (const service of services) {
    if (service.role === "frontend" || service.role === "fullstack") {
      for (const backend of services.filter((s) => s.role === "backend" || s.role === "api")) {
        const hasApiClient = service.dependencies.some(
          (d) =>
            d.technologyTags.includes("axios") ||
            d.technologyTags.includes("fetch") ||
            d.name.includes("api"),
        );
        if (hasApiClient) {
          relationships.push({
            id: `${service.id}-consumes-${backend.id}`,
            sourceServiceId: service.id,
            targetServiceId: backend.id,
            type: "consumes-from",
            evidence: [
              createEvidence(
                "static-analysis",
                "dependencies",
                `${service.name} may consume API from ${backend.name}`,
                "relationship-inferrer",
              ),
            ],
            confidence: CONFIDENCE_LOW,
          });
        }
      }
    }
  }

  for (const service of services) {
    for (const db of service.databases) {
      const dbService = services.find(
        (s) => s.role === "database" && s.name.includes(db.technology),
      );
      if (dbService) {
        relationships.push({
          id: `${service.id}-connects-to-${dbService.id}`,
          sourceServiceId: service.id,
          targetServiceId: dbService.id,
          type: "connects-to",
          evidence: [
            createEvidence(
              "static-analysis",
              "database",
              `${service.name} connects to ${dbService.name}`,
              "relationship-inferrer",
            ),
          ],
          confidence: CONFIDENCE_MEDIUM,
        });
      }
    }
  }

  return relationships;
}

export function buildRelationshipGraph(
  services: readonly ServiceIntelligence[],
  relationships: readonly ServiceRelationship[],
): { nodes: ServiceIntelligence[]; edges: ServiceRelationship[] } {
  return { nodes: [...services], edges: [...relationships] };
}

export function findUpstreamServices(
  serviceId: string,
  relationships: readonly ServiceRelationship[],
): ServiceRelationship[] {
  return relationships.filter((r) => r.targetServiceId === serviceId);
}

export function findDownstreamServices(
  serviceId: string,
  relationships: readonly ServiceRelationship[],
): ServiceRelationship[] {
  return relationships.filter((r) => r.sourceServiceId === serviceId);
}

export function findCircularDependencies(
  relationships: readonly ServiceRelationship[],
): string[][] {
  const graph = new Map<string, Set<string>>();
  for (const rel of relationships) {
    if (!graph.has(rel.sourceServiceId)) graph.set(rel.sourceServiceId, new Set());
    graph.get(rel.sourceServiceId)!.add(rel.targetServiceId);
  }

  const visited = new Set<string>();
  const recStack = new Set<string>();
  const cycles: string[][] = [];

  function dfs(node: string, path: string[]): void {
    visited.add(node);
    recStack.add(node);
    path.push(node);

    const neighbors = graph.get(node) ?? new Set();
    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        dfs(neighbor, [...path]);
      } else if (recStack.has(neighbor)) {
        const cycleStart = path.indexOf(neighbor);
        if (cycleStart >= 0) {
          cycles.push([...path.slice(cycleStart), neighbor]);
        }
      }
    }

    recStack.delete(node);
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      dfs(node, []);
    }
  }

  return cycles;
}
