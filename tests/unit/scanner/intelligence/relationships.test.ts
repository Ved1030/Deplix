import { describe, expect, it } from "vitest";
import {
  inferRelationships,
  buildRelationshipGraph,
  findUpstreamServices,
  findDownstreamServices,
  findCircularDependencies,
} from "../../../../src/scanner/intelligence/relationships.js";
import type {
  ServiceIntelligence,
  ServiceRelationship,
  ContainerIntelligence,
  DependencyIntelligence,
  DatabaseIntelligence,
  ComposeServiceIntelligence,
} from "../../../../src/scanner/types/index.js";
import {
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  CONFIDENCE_LOW,
} from "../../../../src/scanner/types/index.js";

function createService(
  id: string,
  name: string,
  role: ServiceIntelligence["role"],
  overrides: Partial<ServiceIntelligence> = {},
): ServiceIntelligence {
  return {
    id,
    name,
    role,
    relativePath: ".",
    languages: [],
    frameworks: [],
    declaredPorts: [],
    environmentVariables: [],
    dependencies: [],
    databases: [],
    caches: [],
    infrastructure: [],
    evidence: [],
    confidence: CONFIDENCE_HIGH,
    ...overrides,
  };
}

function createContainer(
  composeFiles: Array<{ path: string; services: ComposeServiceIntelligence[] }>,
): ContainerIntelligence {
  return {
    dockerfiles: [],
    composeFiles: composeFiles.map((cf) => ({
      path: cf.path,
      services: cf.services,
      networks: [],
      volumes: [],
      evidence: [],
    })),
    evidence: [],
  };
}

function createComposeService(name: string, dependsOn: string[] = []): ComposeServiceIntelligence {
  return {
    name,
    image: "test",
    ports: [],
    environment: [],
    volumes: [],
    dependsOn,
    networks: [],
    evidence: [],

    envFile: [],
  };
}

function createDep(name: string, technologyTags: string[] = []): DependencyIntelligence {
  return {
    name,
    declaredVersion: "1.0.0",
    category: "production",
    manifestPath: "package.json",
    technologyTags,
    evidence: [],
    isUsed: true,
  };
}

function createDb(technology: DatabaseIntelligence["technology"]): DatabaseIntelligence {
  return {
    id: `db-${technology}`,
    technology,
    category: "relational",
    configurationFiles: [],
    environmentVariables: [],
    evidence: [],
    confidence: CONFIDENCE_HIGH,
  };
}

describe("relationships.ts", () => {
  describe("inferRelationships", () => {
    it("returns empty array for empty inputs", () => {
      const result = inferRelationships([], []);
      expect(result).toHaveLength(0);
    });

    it("returns empty array when no containers", () => {
      const services = [createService("svc1", "service1", "backend")];
      const result = inferRelationships(services, []);
      expect(result).toHaveLength(0);
    });

    it("returns empty array when no compose files", () => {
      const services = [createService("svc1", "service1", "backend")];
      const containers = [createContainer([])];
      const result = inferRelationships(services, containers);
      expect(result).toHaveLength(0);
    });

    it("creates depends-on relationships from compose depends_on", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend"),
        createService("svc-backend", "backend", "backend"),
      ];
      const containers = [
        createContainer([
          {
            path: "docker-compose.yml",
            services: [
              createComposeService("frontend", ["backend"]),
              createComposeService("backend", []),
            ],
          },
        ]),
      ];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(1);
      expect(result[0]?.type).toBe("depends-on");
      expect(result[0]?.sourceServiceId).toBe("svc-frontend");
      expect(result[0]?.targetServiceId).toBe("svc-backend");
      expect(result[0]?.confidence).toBe(CONFIDENCE_HIGH);
      expect(result[0]?.id).toBe("svc-frontend-depends-on-svc-backend");
    });

    it("handles multiple compose files", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend"),
        createService("svc-backend", "backend", "backend"),
        createService("svc-db", "db", "database"),
      ];
      const containers = [
        createContainer([
          {
            path: "compose.yaml",
            services: [
              createComposeService("frontend", ["backend"]),
              createComposeService("backend", ["db"]),
            ],
          },
        ]),
      ];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(2);
      const types = result.map((r) => r.type).sort();
      expect(types).toEqual(["depends-on", "depends-on"]);
    });

    it("skips depends_on for unknown services", () => {
      const services = [createService("svc-frontend", "frontend", "frontend")];
      const containers = [
        createContainer([
          {
            path: "docker-compose.yml",
            services: [createComposeService("frontend", ["unknown-service"])],
          },
        ]),
      ];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(0);
    });

    it("creates consumes-from relationships for frontend->backend with api client", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend", {
          dependencies: [createDep("axios", ["axios"])],
        }),
        createService("svc-backend", "backend", "backend"),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(1);
      expect(result[0]?.type).toBe("consumes-from");
      expect(result[0]?.sourceServiceId).toBe("svc-frontend");
      expect(result[0]?.targetServiceId).toBe("svc-backend");
      expect(result[0]?.confidence).toBe(CONFIDENCE_LOW);
    });

    it("creates consumes-from for fullstack frontend with api client", () => {
      const services = [
        createService("svc-frontend", "frontend", "fullstack", {
          dependencies: [createDep("fetch", ["fetch"])],
        }),
        createService("svc-backend", "backend", "backend"),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(1);
      expect(result[0]?.type).toBe("consumes-from");
      expect(result[0]?.confidence).toBe(CONFIDENCE_LOW);
    });

    it("does not create consumes-from when no api client dependency", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend", {
          dependencies: [createDep("lodash")],
        }),
        createService("svc-backend", "backend", "backend"),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(0);
    });

    it("does not create consumes-from for non-frontend services", () => {
      const services = [
        createService("svc-worker", "worker", "worker", {
          dependencies: [createDep("axios", ["axios"])],
        }),
        createService("svc-backend", "backend", "backend"),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(0);
    });

    it("does not create consumes-from for api role backend", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend", {
          dependencies: [createDep("axios", ["axios"])],
        }),
        createService("svc-api", "api", "api"),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(1);
      expect(result[0]?.targetServiceId).toBe("svc-api");
    });

    it("creates connects-to relationships for services with databases", () => {
      const services = [
        createService("svc-backend", "backend", "backend", {
          databases: [createDb("postgresql")],
        }),
        createService("svc-db", "postgresql-db", "database"),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(1);
      expect(result[0]?.type).toBe("connects-to");
      expect(result[0]?.sourceServiceId).toBe("svc-backend");
      expect(result[0]?.targetServiceId).toBe("svc-db");
      expect(result[0]?.confidence).toBe(CONFIDENCE_MEDIUM);
    });

    it("does not create connects-to when no matching database service", () => {
      const services = [
        createService("svc-backend", "backend", "backend", {
          databases: [createDb("postgresql")],
        }),
      ];
      const containers = [createContainer([])];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(0);
    });

    it("combines all relationship types", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend", {
          dependencies: [createDep("axios", ["axios"])],
        }),
        createService("svc-backend", "backend", "backend", {
          databases: [createDb("postgresql")],
        }),
        createService("svc-db", "postgresql-db", "database"),
      ];
      const containers = [
        createContainer([
          {
            path: "docker-compose.yml",
            services: [createComposeService("frontend", ["backend"])],
          },
        ]),
      ];

      const result = inferRelationships(services, containers);

      expect(result).toHaveLength(3);
      const types = result.map((r) => r.type).sort();
      expect(types).toEqual(["connects-to", "consumes-from", "depends-on"]);
    });

    it("uses compose path in evidence", () => {
      const services = [
        createService("svc-frontend", "frontend", "frontend"),
        createService("svc-backend", "backend", "backend"),
      ];
      const containers = [
        createContainer([
          {
            path: "custom-compose.yml",
            services: [createComposeService("frontend", ["backend"])],
          },
        ]),
      ];

      const result = inferRelationships(services, containers);

      expect(result[0]?.evidence[0]?.source).toBe("custom-compose.yml");
      expect(result[0]?.evidence[0]?.location?.relativePath).toBe("custom-compose.yml");
    });
  });

  describe("buildRelationshipGraph", () => {
    it("returns nodes and edges", () => {
      const services = [createService("svc1", "service1", "backend")];
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc1",
          targetServiceId: "svc2",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = buildRelationshipGraph(services, relationships);

      expect(result.nodes).toEqual(services);
      expect(result.edges).toEqual(relationships);
    });

    it("returns copies, not references", () => {
      const services = [createService("svc1", "service1", "backend")];
      const relationships: ServiceRelationship[] = [];

      const result = buildRelationshipGraph(services, relationships);

      expect(result.nodes).not.toBe(services);
      expect(result.edges).not.toBe(relationships);
    });
  });

  describe("findUpstreamServices", () => {
    it("returns empty array for empty relationships", () => {
      const result = findUpstreamServices("svc1", []);
      expect(result).toHaveLength(0);
    });

    it("finds services that depend on the given service", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc-frontend",
          targetServiceId: "svc-backend",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel2",
          sourceServiceId: "svc-worker",
          targetServiceId: "svc-backend",
          type: "consumes-from",
          evidence: [],
          confidence: CONFIDENCE_MEDIUM,
        },
      ];

      const result = findUpstreamServices("svc-backend", relationships);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.sourceServiceId).sort()).toEqual(["svc-frontend", "svc-worker"]);
    });

    it("returns empty array when service has no upstream", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc-frontend",
          targetServiceId: "svc-backend",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findUpstreamServices("svc-frontend", relationships);

      expect(result).toHaveLength(0);
    });
  });

  describe("findDownstreamServices", () => {
    it("returns empty array for empty relationships", () => {
      const result = findDownstreamServices("svc1", []);
      expect(result).toHaveLength(0);
    });

    it("finds services that the given service depends on", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc-frontend",
          targetServiceId: "svc-backend",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel2",
          sourceServiceId: "svc-frontend",
          targetServiceId: "svc-db",
          type: "connects-to",
          evidence: [],
          confidence: CONFIDENCE_MEDIUM,
        },
      ];

      const result = findDownstreamServices("svc-frontend", relationships);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.targetServiceId).sort()).toEqual(["svc-backend", "svc-db"]);
    });

    it("returns empty array when service has no downstream", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc-frontend",
          targetServiceId: "svc-backend",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findDownstreamServices("svc-backend", relationships);

      expect(result).toHaveLength(0);
    });
  });

  describe("findCircularDependencies", () => {
    it("returns empty array for empty relationships", () => {
      const result = findCircularDependencies([]);
      expect(result).toHaveLength(0);
    });

    it("returns empty array when no cycles", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc1",
          targetServiceId: "svc2",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel2",
          sourceServiceId: "svc2",
          targetServiceId: "svc3",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findCircularDependencies(relationships);

      expect(result).toHaveLength(0);
    });

    it("detects simple cycle A -> B -> A", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc1",
          targetServiceId: "svc2",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel2",
          sourceServiceId: "svc2",
          targetServiceId: "svc1",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findCircularDependencies(relationships);

      expect(result).toHaveLength(1);
      const cycle = result[0];
      expect(cycle).toContain("svc1");
      expect(cycle).toContain("svc2");
      expect(cycle?.[0]).toBe(cycle?.[cycle.length - 1]); // cycle closes
    });

    it("detects longer cycle A -> B -> C -> A", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc1",
          targetServiceId: "svc2",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel2",
          sourceServiceId: "svc2",
          targetServiceId: "svc3",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel3",
          sourceServiceId: "svc3",
          targetServiceId: "svc1",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findCircularDependencies(relationships);

      expect(result).toHaveLength(1);
      const cycle = result[0];
      expect(cycle).toContain("svc1");
      expect(cycle).toContain("svc2");
      expect(cycle).toContain("svc3");
    });

    it("detects multiple independent cycles", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc1",
          targetServiceId: "svc2",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel2",
          sourceServiceId: "svc2",
          targetServiceId: "svc1",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel3",
          sourceServiceId: "svc3",
          targetServiceId: "svc4",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
        {
          id: "rel4",
          sourceServiceId: "svc4",
          targetServiceId: "svc3",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findCircularDependencies(relationships);

      expect(result).toHaveLength(2);
    });

    it("keeps converging dependencies acyclic when a target was visited by another branch", () => {
      const relationships: ServiceRelationship[] = [
        ["gateway", "events"],
        ["gateway", "reports"],
        ["events", "storage"],
        ["reports", "storage"],
      ].map(([source, target], index) => ({
        id: String(index),
        sourceServiceId: source!,
        targetServiceId: target!,
        type: "depends-on",
        evidence: [],
        confidence: CONFIDENCE_HIGH,
      }));
      expect(findCircularDependencies(relationships)).toEqual([]);
    });

    it("handles self-loop", () => {
      const relationships: ServiceRelationship[] = [
        {
          id: "rel1",
          sourceServiceId: "svc1",
          targetServiceId: "svc1",
          type: "depends-on",
          evidence: [],
          confidence: CONFIDENCE_HIGH,
        },
      ];

      const result = findCircularDependencies(relationships);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(["svc1", "svc1"]);
    });
  });
});
