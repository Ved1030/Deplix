import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { pythonContract } from "./python-contract.js";
import { pythonInvocations } from "./python-invocations.js";
import { reachablePython } from "./python-reachable.js";
import { inspectImports, sourceResolver } from "./source.js";
import { expandScript } from "./lifecycle.js";
import { dockerWorkerTargets, type WorkerTarget } from "./python-docker.js";
import { platformTargets } from "./lifecycle.js";
import type { Observation } from "./rules.js";

async function reachableCallers(
  ctx: DiagnosticContext,
  app: string,
  root: string,
  link: (from: string, to: string) => void,
  env?: ReadonlyMap<string, string>,
) {
  const pending = [app],
    seen = new Set<string>();
  const sites: Awaited<ReturnType<typeof pythonInvocations>>["sites"] = [];
  let incomplete = false;
  while (pending.length && seen.size < 32) {
    ctx.scan.cancellationToken.throwIfCancelled();
    const caller = pending.shift()!;
    seen.add(caller);
    const text = await ctx.text(caller, caller === app);
    if (text === undefined) {
      incomplete = true;
      continue;
    }
    const calls = await pythonInvocations(ctx, caller, root, text, env);
    sites.push(...calls.sites);
    incomplete ||= calls.incomplete;
    const imports = await inspectImports(ctx, caller, caller === app);
    if (!imports) {
      incomplete = true;
      continue;
    }
    for (const item of imports) {
      if (!item.specifier) {
        incomplete = true;
        continue;
      }
      const result = await sourceResolver(ctx).resolve(
        caller,
        posix.join(root, "package.json"),
        item.specifier,
        item.mode,
      );
      if (result.state !== "resolved" || !result.target) {
        if (item.specifier.startsWith(".")) incomplete = true;
        continue;
      }
      const path = result.target;
      if (!/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path)) continue;
      if (!ctx.includes(path) || ctx.owner(path) !== ctx.owner(app)) {
        incomplete = true;
        continue;
      }
      link(caller, path);
      if (!seen.has(path) && !pending.includes(path)) pending.push(path);
    }
  }
  return { sites, incomplete: incomplete || pending.length > 0 };
}
export async function explicitPythonImports(ctx: DiagnosticContext) {
  const findings: Observation[] = [];
  let incomplete = false;
  const docker = [...ctx.entries.keys()].some((path) => path.endsWith(".py"))
    ? await dockerWorkerTargets(ctx)
    : { targets: [], incomplete: false };
  incomplete ||= docker.incomplete;
  const targets: WorkerTarget[] = [...platformTargets(ctx), ...docker.targets];
  for (const { file, root, config, slot, image } of targets) {
    const start = expandScript(
      config["startCommand"],
      record(record(ctx.parsed.json.get(posix.join(root, "package.json")))["scripts"]),
    );
    if (!start || start.length !== 2) continue;
    const app = literalPath(root, start[1]);
    if (!app || !ctx.includes(app) || !ctx.entries.has(app)) continue;
    const direct = /^python3?$/.test(start[0] ?? "") && app.endsWith(".py");
    if (!direct && !(start[0] === "node" && /\.[cm]?[jt]s$/.test(app))) continue;
    const platformContract = await pythonContract(ctx, root, config["installCommand"], file);
    if (!image && !platformContract && !config["installCommand"]) continue;
    const source = (path: string) =>
      ctx.relationships.component("source", path, "python-lifecycle", ctx.owner(path));
    const link = (from: string, to: string) => {
      const left = source(from);
      if (left)
        ctx.relationships.relate(
          "runtime-dependency",
          left,
          source(to),
          "resolved",
          "observed",
          "python-import",
        );
    };
    const launch = ctx.relationships.component("deployment-command", file, slot, ctx.owner(file));
    if (launch)
      ctx.relationships.relate(
        "startup-entry",
        launch,
        source(app),
        "resolved",
        "observed",
        "startCommand",
      );
    const text = await ctx.text(app, true);
    if (text === undefined) {
      incomplete = true;
      continue;
    }
    const calls = direct
      ? { sites: [{ caller: app, interpreter: start[0]!, line: 1, path: app }], incomplete: false }
      : await reachableCallers(ctx, app, root, link, image?.env);
    incomplete ||= calls.incomplete;
    for (const site of calls.sites) {
      const worker = site.path;
      const prefix = image?.env.get("PATH")?.split(":")[0];
      const exe = site.interpreter.startsWith("/")
        ? site.interpreter
        : prefix
          ? posix.join(prefix, site.interpreter)
          : undefined;
      const install =
        exe &&
        posix.basename(posix.dirname(exe)) === "bin" &&
        image?.installs.get(posix.dirname(posix.dirname(exe)));
      const contract = image
        ? install
          ? await pythonContract(ctx, root, install.command, image.docker)
          : undefined
        : platformContract;
      if (image && !contract) incomplete = true;
      if (
        !ctx.entries.has(worker) ||
        !ctx.includes(worker) ||
        ctx.owner(worker) !== ctx.owner(app)
      ) {
        incomplete = true;
        continue;
      }
      if (!direct) {
        const invocation = ctx.relationships.component(
          "script",
          site.caller,
          String(site.line),
          ctx.owner(app),
        );
        const caller = source(site.caller);
        if (caller && invocation) {
          ctx.relationships.relate(
            "invokes-script",
            caller,
            invocation,
            "resolved",
            "observed",
            "child-process",
          );
          const interpreter = ctx.relationships.component(
            "runtime-selection",
            site.caller,
            file + ":" + slot + ":" + site.line + ":" + site.interpreter,
            ctx.owner(site.caller),
          );
          if (image && interpreter && install && contract) {
            const graph = ctx.relationships,
              owner = ctx.owner(app);
            const stage = graph.component("docker-stage", image.docker, String(image.stage), owner);
            const environment = graph.component("environment-declaration", file, slot, owner);
            const imageFile = graph.component("dockerfile", image.docker, "", owner);
            const venv = graph.component(
              "runtime-selection",
              image.docker,
              slot + ":" + install.venv,
              owner,
            );
            const command = graph.component(
              "deployment-command",
              image.docker,
              "RUN:" + install.line,
              owner,
            );
            const manifest = graph.component(
              "manifest",
              contract.file,
              slot,
              ctx.owner(contract.file),
            );
            const origin = graph.component(
              "docker-stage",
              image.docker,
              String(install.stage),
              owner,
            );
            if (origin && command)
              graph.relate("installs-dependencies", origin, command, "resolved", "observed", "RUN");
            if (image.service && stage) {
              const service = graph.component("compose-service", file, image.service, owner);
              if (service)
                graph.relate("build-target", service, stage, "resolved", "observed", "build");
            }
            if (imageFile && stage)
              graph.relate("build-target", imageFile, stage, "resolved", "observed", "FROM");
            if (stage && environment)
              graph.relate(
                "environment-provisioning",
                stage,
                environment,
                "resolved",
                "observed",
                "ENV",
              );
            if (environment && launch)
              graph.relate("startup-entry", environment, launch, "resolved", "observed", "CMD");
            if (venv && command)
              graph.relate("installs-dependencies", venv, command, "resolved", "observed", "RUN");
            if (command && manifest)
              graph.relate(
                "installs-dependencies",
                command,
                manifest,
                "resolved",
                "observed",
                "requirements",
              );
            if (venv)
              graph.relate("selects-runtime", interpreter, venv, "resolved", "observed", "venv");
          }
          if (!interpreter) {
            incomplete = true;
            continue;
          }
          ctx.relationships.relate(
            "selects-runtime",
            invocation,
            interpreter,
            "resolved",
            "observed",
            "python-executable",
          );
          ctx.relationships.relate(
            "startup-entry",
            interpreter,
            source(worker),
            "resolved",
            "observed",
            "python-script",
          );
        }
      }
      const traversal = await reachablePython(ctx, worker, link);
      incomplete ||= traversal.incomplete;
      for (const use of traversal.required) {
        if (!contract) {
          incomplete = true;
          continue;
        }
        const installed = use.distributions.some((name) => contract.selected.has(name));
        const excluded = use.distributions.some((name) => contract.excluded.has(name));
        if (use.optional && !installed) continue;
        if (!installed && !excluded && !contract.closed) {
          incomplete = true;
          continue;
        }
        const dep = ctx.relationships.component(
            "dependency",
            use.file,
            use.name,
            ctx.owner(use.file),
          ),
          module = source(use.file);
        if (dep && module) {
          ctx.relationships.relate(
            "runtime-dependency",
            module,
            dep,
            "resolved",
            "observed",
            use.optional ? "conditional-python-import" : "python-import",
          );
          ctx.relationships.relate(
            "installs-dependencies",
            dep,
            ctx.relationships.component("manifest", contract.file, slot, ctx.owner(contract.file)),
            installed ? "resolved" : "contradictory",
            installed ? "observed" : "incompatible",
            "python-install",
          );
        }
        if (!installed)
          findings.push({
            file,
            key: slot + (excluded ? ":excluded:" : ":python-distribution:") + use.name,
            applicationFile: worker,
            ...(image?.service ? { service: image.service } : {}),
            potential: true,
            detail:
              "The selected installation contract omits a distribution required by a reachable Python import.",
            evidence: [
              { file: use.file, detail: "This reachable module imports the distribution." },
              {
                file: contract.file,
                detail: "The selected installation contract excludes the distribution.",
              },
            ],
          });
      }
    }
  }
  return { findings, incomplete };
}
