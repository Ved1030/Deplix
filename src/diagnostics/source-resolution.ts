import { posix } from "node:path";
import type TS from "typescript";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import {
  incompatibleWorkspaceVersion,
  localDependency,
  packageSpecifier,
  workspacePackages,
  workspaceTarget,
} from "./source-packages.js";

const sections = ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies"];
const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];

type State = "resolved" | "missing" | "ambiguous" | "unsupported" | "incomplete";
export interface Resolution {
  state: State;
  evidence?: string;
  target?: string;
  developmentOnly?: true;
}
interface Alias {
  key: string;
  targets: string[];
  directory: string;
  prefix?: true;
}
interface Configuration {
  aliases: Alias[];
  base?: string;
  evidence?: string;
  uncertain?: true;
}

function mapMatch<T>(
  entries: ReadonlyArray<readonly [string, T]>,
  request: string,
  prefix = false,
) {
  const exact = entries.find(([key]) => key === request);
  if (exact) return { value: exact[1], capture: "" };
  const wildcard = entries
    .map(([key, value]) => {
      if (prefix)
        return request.startsWith(key + "/")
          ? { value, capture: request.slice(key.length), length: key.length }
          : undefined;
      const pieces = key.split("*");
      const [start, end] = pieces;
      if (
        pieces.length !== 2 ||
        start === undefined ||
        end === undefined ||
        !request.startsWith(start) ||
        !request.endsWith(end) ||
        request.length < start.length + end.length
      )
        return;
      return {
        value,
        capture: request.slice(start.length, request.length - end.length),
        length: start.length * 4096 + end.length,
      };
    })
    .filter((entry) => entry !== undefined)
    .sort((a, b) => b.length - a.length);
  return wildcard[0];
}

function targetFor(value: unknown, mode: "import" | "require", depth = 0): string | State {
  if (depth > 12) return "unsupported";
  if (value === null) return "missing";
  if (typeof value === "string") return value.startsWith("./") ? value : "unsupported";
  if (!value || typeof value !== "object" || Array.isArray(value)) return "unsupported";
  for (const [condition, target] of Object.entries(value)) {
    if (
      condition === "default" ||
      condition === "node" ||
      condition === mode ||
      condition === "node-addons"
    )
      return targetFor(target, mode, depth + 1);
    if (condition !== "types" && condition !== "import" && condition !== "require")
      return "unsupported";
  }
  return "missing";
}

export class SourceResolver {
  private readonly configs = new Map<string, Promise<Configuration>>();
  private readonly vite = new Map<string, Promise<Configuration>>();
  private readonly manifests = new Map<string, string | undefined>();
  private readonly packages = new Map<string, string[]>();
  private readonly environments = new Map<
    string | undefined,
    ReturnType<SourceResolver["environment"]>
  >();

  private environment(manifestFile: string | undefined) {
    const manifest = record(manifestFile && this.ctx.parsed.json.get(manifestFile));
    const directory = manifestFile ? posix.dirname(manifestFile) : ".";
    const dependencySections = sections.map((key) => record(manifest[key]));
    const dependency = (name: string) =>
      dependencySections.find((section) => Object.hasOwn(section, name))?.[name];
    const candidate = (names: string[]) =>
      names.map((name) => posix.join(directory, name)).find((file) => this.ctx.entries.has(file));
    return {
      manifest,
      directory,
      dependency,
      vite: dependency("vite") !== undefined,
      next: dependency("next") !== undefined,
      tsconfig: candidate(["tsconfig.json", "jsconfig.json"]),
      viteFile: candidate([
        "vite.config.ts",
        "vite.config.js",
        "vite.config.mts",
        "vite.config.mjs",
        "vite.config.cjs",
      ]),
      dynamicConfig:
        candidate(["webpack.config.js", "next.config.js", "next.config.ts", "next.config.mjs"]) !==
        undefined,
    };
  }

  constructor(private readonly ctx: DiagnosticContext) {
    for (const [file, manifest] of workspacePackages(ctx).packages) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const name = record(manifest)["name"];
      if (typeof name !== "string") continue;
      const names = this.packages.get(name) ?? [];
      names.push(file);
      this.packages.set(name, names);
    }
  }

  manifestFor(file: string): string | undefined {
    const start = posix.dirname(file);
    if (this.manifests.has(start)) return this.manifests.get(start);
    let directory = start;
    while (true) {
      const candidate = posix.join(directory, "package.json");
      if (this.ctx.entries.has(candidate)) {
        this.manifests.set(start, candidate);
        return candidate;
      }
      if (directory === ".") break;
      directory = posix.dirname(directory);
    }
    this.manifests.set(start, undefined);
    return undefined;
  }

  private config(file: string, seen: ReadonlySet<string> = new Set()): Promise<Configuration> {
    if (seen.has(file) || seen.size >= 12) return Promise.resolve({ aliases: [], uncertain: true });
    const cached = seen.size === 0 ? this.configs.get(file) : undefined;
    if (cached) return cached;
    const result = this.readConfig(file, seen);
    if (!seen.size) this.configs.set(file, result);
    return result;
  }

  private async readConfig(file: string, seen: ReadonlySet<string>): Promise<Configuration> {
    let data = this.ctx.parsed.json.get(file);
    if (!data) {
      const text = await this.ctx.text(file);
      if (text === undefined) return { aliases: [], uncertain: true };
      const ts = (await import("typescript")).default;
      const parsed = ts.parseConfigFileTextToJson(file, text);
      if (parsed.error) return { aliases: [], uncertain: true };
      data = parsed.config;
    }
    const config = record(data);
    const local = record(config["compilerOptions"]);
    const directory = posix.dirname(file);
    let parent: Configuration = { aliases: [] };
    if (config["extends"] !== undefined) {
      const specifier = config["extends"];
      const relative =
        typeof specifier === "string" && /^\.\.?\//u.test(specifier)
          ? literalPath(directory, specifier)
          : undefined;
      const target = relative && (relative.endsWith(".json") ? relative : relative + ".json");
      parent =
        target && this.ctx.entries.has(target)
          ? await this.config(target, new Set([...seen, file]))
          : { aliases: [], uncertain: true };
    }
    const base =
      local["baseUrl"] === undefined ? parent.base : literalPath(directory, local["baseUrl"]);
    const aliases =
      local["paths"] === undefined
        ? parent.aliases
        : Object.entries(record(local["paths"])).flatMap(([key, targets]) =>
            Array.isArray(targets) &&
            targets.length > 0 &&
            targets.length <= 16 &&
            targets.every((target) => typeof target === "string")
              ? [{ key, targets: targets as string[], directory: base ?? directory }]
              : [],
          );
    return { ...parent, aliases, ...(base ? { base } : {}), evidence: file };
  }

  private viteConfig(file: string): Promise<Configuration> {
    const cached = this.vite.get(file);
    if (cached) return cached;
    const config = this.readVite(file);
    this.vite.set(file, config);
    return config;
  }

  private async readVite(file: string): Promise<Configuration> {
    const text = await this.ctx.text(file);
    if (text === undefined) return { aliases: [], uncertain: true };
    const ts = (await import("typescript")).default;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    const exported = source.statements.find(ts.isExportAssignment)?.expression;
    const value =
      exported &&
      ts.isCallExpression(exported) &&
      ts.isIdentifier(exported.expression) &&
      exported.expression.text === "defineConfig"
        ? exported.arguments[0]
        : exported;
    const property = (node: TS.Expression | undefined, key: string) =>
      node && ts.isObjectLiteralExpression(node)
        ? node.properties.find(
            (item): item is TS.PropertyAssignment =>
              ts.isPropertyAssignment(item) &&
              (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) &&
              item.name.text === key,
          )?.initializer
        : undefined;
    const resolve = property(value, "resolve");
    const aliases = property(resolve, "alias");
    if (
      !value ||
      !ts.isObjectLiteralExpression(value) ||
      value.properties.some(ts.isSpreadAssignment)
    )
      return { aliases: [], uncertain: true };
    if (
      resolve &&
      (!ts.isObjectLiteralExpression(resolve) || resolve.properties.some(ts.isSpreadAssignment))
    )
      return { aliases: [], uncertain: true };
    const plugins = property(value, "plugins");
    const uncertain =
      plugins && (!ts.isArrayLiteralExpression(plugins) || plugins.elements.length > 0);
    if (!aliases) return { aliases: [], evidence: file, ...(uncertain ? { uncertain: true } : {}) };
    if (!ts.isObjectLiteralExpression(aliases)) return { aliases: [], uncertain: true };
    const mapped: Alias[] = [];
    for (const item of aliases.properties) {
      if (
        !ts.isPropertyAssignment(item) ||
        (!ts.isIdentifier(item.name) && !ts.isStringLiteral(item.name))
      )
        return { aliases: mapped, evidence: file, uncertain: true };
      const initializer = item.initializer;
      let replacement: string | undefined;
      if (ts.isStringLiteralLike(initializer)) replacement = initializer.text;
      else if (
        ts.isCallExpression(initializer) &&
        ts.isIdentifier(initializer.expression) &&
        initializer.expression.text === "fileURLToPath" &&
        initializer.arguments.length === 1
      ) {
        const call = initializer.arguments[0];
        if (
          call &&
          ts.isNewExpression(call) &&
          ts.isIdentifier(call.expression) &&
          call.expression.text === "URL"
        ) {
          const [path, base] = call.arguments ?? [];
          if (
            path &&
            ts.isStringLiteralLike(path) &&
            base &&
            ts.isPropertyAccessExpression(base) &&
            ts.isMetaProperty(base.expression) &&
            base.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
            base.expression.name.text === "meta" &&
            base.name.text === "url"
          )
            replacement = path.text;
        }
      }
      if (!replacement || !/^\.\.?\//u.test(replacement))
        return { aliases: mapped, evidence: file, uncertain: true };
      mapped.push({
        key: item.name.text,
        targets: [replacement],
        directory: posix.dirname(file),
        prefix: true,
      });
    }
    return { aliases: mapped, evidence: file, ...(uncertain ? { uncertain: true } : {}) };
  }

  private async local(
    target: string,
    extensionsAllowed: boolean,
    substituteTs = false,
    directoryPackage = false,
  ): Promise<Resolution> {
    const candidates = [target];
    if (directoryPackage && this.ctx.entries.get(target)?.isDirectory) {
      const manifest = posix.join(target, "package.json");
      if (this.ctx.entries.has(manifest) && !this.ctx.parsed.json.has(manifest))
        return { state: "incomplete", evidence: manifest };
      const main = record(this.ctx.parsed.json.get(manifest))["main"];
      if (typeof main === "string") {
        const entry = literalPath(target, main);
        if (!entry) return { state: "unsupported", evidence: manifest };
        const tried = [
          entry,
          entry + ".js",
          entry + ".json",
          entry + ".node",
          ...[".js", ".json", ".node"].map((suffix) => posix.join(entry, "index" + suffix)),
        ];
        candidates.push(...tried);
      }
    }
    if (substituteTs && /\.(?:js|mjs|cjs|jsx)$/u.test(target)) {
      const ext = posix.extname(target);
      const mapped = ext === ".mjs" ? [".mts"] : ext === ".cjs" ? [".cts"] : [".ts", ".tsx"];
      candidates.push(...mapped.map((suffix) => target.slice(0, -ext.length) + suffix));
    }
    if (extensionsAllowed && !posix.extname(target))
      candidates.push(
        ...extensions.map((suffix) => target + suffix),
        ...extensions.map((suffix) => posix.join(target, "index" + suffix)),
      );
    const present = candidates.find(
      (candidate) => this.ctx.entries.get(candidate)?.isDirectory === false,
    );
    if (present) return { state: "resolved", target: present };
    if (this.ctx.entries.get(target)?.isDirectory && !extensionsAllowed)
      return { state: "unsupported" };
    const generated = /(?:^|\/)(?:node_modules|dist|build|\.next|generated|coverage)(?:\/|$)/u;
    if (generated.test(target)) return { state: "incomplete" };
    const paths = new Set<string>();
    for (const candidate of candidates) {
      if (this.ctx.entries.get(candidate)?.isDirectory) continue;
      // A missing ancestor proves absence without probing excluded descendants.
      let ancestor = candidate;
      while (posix.dirname(ancestor) !== "." && !this.ctx.entries.has(posix.dirname(ancestor)))
        ancestor = posix.dirname(ancestor);
      paths.add(ancestor);
    }
    if (
      paths.size &&
      (await Promise.all([...paths].map((path) => this.ctx.missing(path)))).every(Boolean)
    )
      return { state: "missing", target };
    return { state: "incomplete" };
  }

  async resolve(
    file: string,
    manifestFile: string | undefined,
    specifier: string,
    mode: "import" | "require",
  ): Promise<Resolution> {
    const environment = this.environments.get(manifestFile) ?? this.environment(manifestFile);
    this.environments.set(manifestFile, environment);
    const {
      manifest: info,
      directory: dir,
      dependency,
      vite,
      next,
      tsconfig,
      viteFile,
      dynamicConfig,
    } = environment;
    const typescript = /\.(?:[cm]?ts|tsx)$/u.test(file);
    if (
      mode === "require" &&
      /\.[m]?[jt]sx?$/u.test(file) &&
      !typescript &&
      (file.endsWith(".mjs") || info["type"] === "module")
    )
      return { state: "unsupported" };
    if (vite && ["/@vite/client", "/@react-refresh"].includes(specifier))
      return { state: "resolved" };
    if (
      specifier.startsWith("virtual:") ||
      specifier.startsWith("vite:") ||
      /[?%\\]/u.test(specifier)
    )
      return { state: "unsupported" };
    if (/^\.\.?\//u.test(specifier)) {
      const target = literalPath(posix.dirname(file), specifier);
      if (!target) return { state: "unsupported" };
      const bundler = next || vite;
      const result = await this.local(
        target,
        mode === "require" || typescript || bundler,
        typescript || bundler,
        mode === "require",
      );
      if (result.state === "missing" && bundler && !posix.extname(target))
        return { state: "unsupported" };
      return result;
    }
    const ts = tsconfig ? await this.config(tsconfig) : undefined;
    const bundler = viteFile ? await this.viteConfig(viteFile) : undefined;
    for (const config of [bundler, ts]) {
      if (!config) continue;
      const match = mapMatch(
        config.aliases.map((alias) => [alias.key, alias] as const),
        specifier,
        config === bundler,
      );
      if (match) {
        const results = await Promise.all(
          match.value.targets.map((item) => {
            const substitute = match.value.prefix
              ? item + match.capture
              : item.replace("*", match.capture);
            const target = literalPath(match.value.directory, substitute);
            return target
              ? this.local(target, true, true)
              : Promise.resolve({ state: "unsupported" } as const);
          }),
        );
        const matchResult =
          results.find((result) => result.state === "resolved") ??
          results.find((result) => result.state !== "missing") ??
          results[0]!;
        return { ...matchResult, ...(config.evidence ? { evidence: config.evidence } : {}) };
      }
    }
    if (ts?.base) {
      const path = literalPath(ts.base, specifier);
      if (path) {
        const local = await this.local(path, true, true);
        if (local.state === "resolved") return local;
      }
    }
    if (specifier.startsWith("#") && manifestFile)
      return this.maps(manifestFile, specifier, mode, true);
    const match = packageSpecifier.exec(specifier);
    if (!match?.[1] || !manifestFile) return { state: "unsupported" };
    const [, name, subpath] = match;
    const specification = dependency(name);
    const local =
      typeof specification === "string" ? localDependency(manifestFile, specification) : undefined;
    const protocol = workspaceTarget(name, specification);
    const workspacePath = protocol?.path && literalPath(dir, protocol.path);
    const targets =
      name === info["name"]
        ? [manifestFile]
        : local || workspacePath
          ? [posix.join(local || workspacePath || ".", "package.json")]
          : protocol
            ? (this.packages.get(protocol.name) ?? [])
            : typeof specification === "string" && !specification.startsWith("npm:")
              ? (this.packages.get(name) ?? []).filter((file) => {
                  const version = record(this.ctx.parsed.json.get(file))["version"];
                  return (
                    typeof version === "string" &&
                    workspaceTarget(name, "workspace:" + specification) !== undefined &&
                    !incompatibleWorkspaceVersion(version, specification)
                  );
                })
              : [];
    if (targets.length > 1) return { state: "ambiguous" };
    const target = targets[0];
    if (target && this.ctx.parsed.json.has(target))
      return this.maps(target, subpath ? "." + subpath : ".", mode, false);
    if (specification !== undefined) {
      const start = record(info["scripts"])["start"];
      const command =
        typeof start === "string" ? /^node\s+([\w./-]+)\s*$/u.exec(start)?.[1] : undefined;
      if (
        command &&
        literalPath(dir, command) === file &&
        Object.hasOwn(record(info["devDependencies"]), name) &&
        !sections.slice(0, 3).some((section) => Object.hasOwn(record(info[section]), name))
      )
        return { state: "missing", target: name, developmentOnly: true };
      return { state: "resolved" };
    }
    if (ts?.uncertain || bundler?.uncertain || dynamicConfig) return { state: "unsupported" };
    const root = record(this.ctx.parsed.json.get("package.json"));
    if (dir !== "." && sections.some((key) => Object.hasOwn(record(root[key]), name)))
      return { state: "unsupported" };
    return { state: "missing", target: name };
  }

  private async maps(
    file: string,
    request: string,
    mode: "import" | "require",
    internal: boolean,
  ): Promise<Resolution> {
    const manifest = record(this.ctx.parsed.json.get(file));
    const map = manifest[internal ? "imports" : "exports"];
    if (map === undefined && !internal) {
      const explicit = request === "." ? manifest["main"] : request;
      if (typeof explicit !== "string") return { state: "resolved" };
      const target = literalPath(posix.dirname(file), explicit);
      if (!target) return { state: "unsupported" };
      return {
        ...(await this.local(target, mode === "require" || request === ".")),
        evidence: file,
      };
    }
    const entries = Object.entries(record(map));
    const keyed = internal || entries.some(([key]) => key.startsWith("."));
    const selected = keyed
      ? mapMatch(entries, request)
      : request === "."
        ? { value: map, capture: "" }
        : undefined;
    if (!selected || selected.value === undefined) return { state: "missing", evidence: file };
    const value = targetFor(selected.value, mode);
    if (value === "missing" || value === "unsupported") return { state: value, evidence: file };
    if (!value.startsWith("./")) return { state: "unsupported", evidence: file };
    const root = posix.dirname(file);
    const mapped = value.replaceAll("*", selected.capture);
    const target = literalPath(root, mapped);
    if (!target || mapped.split("/").some((part) => part === ".." || part === "node_modules"))
      return { state: "unsupported", evidence: file };
    return { ...(await this.local(target, false)), evidence: file };
  }
}
