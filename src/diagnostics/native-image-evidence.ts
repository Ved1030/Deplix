import { posix } from "node:path";
import type { DiagnosticContext } from "./context.js";
import { lifecycleEdge } from "./lifecycle.js";
import { literalPath, record } from "./context.js";

export function explicitExecutableRemoval(
  ctx: DiagnosticContext,
  composeFile: string,
  service: string,
  path: string,
) {
  const config = record(ctx.compose.get(composeFile)?.services[service]);
  if (
    ["entrypoint", "volumes", "volumes_from", "configs", "secrets", "extends"].some((key) =>
      Object.hasOwn(config, key),
    )
  )
    return;
  const build = record(config["build"]);
  const root = literalPath(
    posix.dirname(composeFile),
    typeof config["build"] === "string" ? config["build"] : (build["context"] ?? "."),
  );
  const file = root && literalPath(root, build["dockerfile"] ?? "Dockerfile");
  const docker = file && ctx.parsed.dockerfile.get(file);
  if (!file || !docker || docker.parseErrors.length || build["dockerfile_inline"]) return;
  const target = build["target"];
  const selected =
    target === undefined
      ? docker.stages.at(-1)
      : docker.stages.find((stage) => stage.name === target);
  const last = selected?.instructions.findLast((item) =>
    ["RUN", "COPY", "ADD", "ONBUILD", "VOLUME"].includes(item.instruction),
  );
  if (
    last?.instruction === "RUN" &&
    last.value === "rm -f " + path &&
    !selected?.instructions.some((item) => ["VOLUME", "ONBUILD"].includes(item.instruction))
  )
    return file;
}

const tools: Readonly<Record<string, readonly string[]>> = {
  libreoffice: ["libreoffice", "soffice"],
  "libreoffice-writer": ["libreoffice", "soffice"],
  ffmpeg: ["ffmpeg", "ffprobe"],
  "tesseract-ocr": ["tesseract"],
  tesseract: ["tesseract"],
  imagemagick: ["convert", "magick"],
  ghostscript: ["gs"],
  "poppler-utils": ["pdftoppm", "pdftotext", "pdfinfo"],
};

export function nativeImageEvidence(ctx: DiagnosticContext) {
  for (const [file, docker] of ctx.parsed.dockerfile) {
    if (!ctx.includes(file) || docker.parseErrors.length || docker.stages.length > 32) continue;
    const images = new Map<string, Set<string>>();
    let available = new Set<string>();
    for (const stage of docker.stages) {
      ctx.scan.cancellationToken.throwIfCancelled();
      available = new Set(images.get(stage.baseImage.toLowerCase()));
      for (const { instruction, value } of stage.instructions) {
        if (instruction === "RUN") {
          const command =
            /^(?:apt(?:-get)? install|apk add|dnf install|yum install) ((?:[\w.-]+\s+)*[\w.-]+)$/u.exec(
              value,
            )?.[1];
          if (!command) {
            available.clear();
            continue;
          }
          for (const name of command.split(/\s+/u))
            for (const executable of tools[name.toLowerCase()] ?? []) available.add(executable);
        } else if (instruction === "COPY") {
          const copy =
            /^--from=([\w.-]+) (\/usr\/bin\/[\w.-]+) (\/usr\/(?:local\/)?bin\/)([\w.-]*)$/u.exec(
              value,
            );
          if (copy && images.get(copy[1]!.toLowerCase())?.has(posix.basename(copy[2]!)))
            available.add(copy[4] || posix.basename(copy[2]!));
        } else if (instruction === "ENV" && /^PATH(?:=|\s)/u.test(value)) available.clear();
      }
      images.set(String(stage.index), new Set(available));
      if (stage.name) images.set(stage.name.toLowerCase(), new Set(available));
    }
    for (const executable of available)
      lifecycleEdge(ctx, file, "native:" + executable, file, "runtime-dependency", "inferred");
  }
}
