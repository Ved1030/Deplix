import { environmentMapping } from "./environment.js";

const dataDirectories = {
  postgres: "/var/lib/postgresql/data",
  mysql: "/var/lib/mysql",
  mongo: "/data/db",
} as const;

export function provisioningConflict(
  config: Record<string, unknown>,
  family: string,
  value: string,
) {
  if (
    [
      "build",
      "entrypoint",
      "volumes",
      "configs",
      "secrets",
      "env_file",
      "extends",
      "volumes_from",
    ].some((key) => Object.hasOwn(config, key))
  )
    return;
  const env = new Map(environmentMapping(config["environment"]));
  const match = /^\w+:\/\/([^/?#]+)(?:\/([^?#]*))?$/u.exec(value);
  if (!match || match[1]!.includes(",")) return;
  const authority = match[1]!;
  const at = authority.lastIndexOf("@");
  const credentials = at < 0 ? [] : authority.slice(0, at).split(":");
  if (credentials.length > 2) return;
  const [user, password, db] = [
    ...credentials,
    ...Array<string>(2 - credentials.length),
    match[2],
  ].map((part) => (part === undefined ? undefined : decodeURIComponent(part)));
  if (family === "redis") {
    const command = config["command"];
    if (
      !Array.isArray(command) ||
      command.length !== 3 ||
      command[0] !== "redis-server" ||
      command[1] !== "--requirepass" ||
      typeof command[2] !== "string" ||
      !command[2] ||
      command[2].includes("$")
    )
      return;
    if (password !== command[2] || (user && user !== "default"))
      return "The client authentication contradicts the selected Redis server command.";
    return;
  }
  if (!(family === "postgres" || family === "mysql" || family === "mongo")) return;
  const image = config["image"];
  if (
    typeof image !== "string" ||
    !/^(?:(?:docker\.io\/)?library\/)?(?:postgres:1[4-7]|mysql:8(?:\.\d+)?|mongo:[67])$/u.test(
      image,
    )
  )
    return;
  const mounts = config["tmpfs"];
  if (
    !Array.isArray(mounts) ||
    mounts.length !== 1 ||
    mounts[0] !== dataDirectories[family] ||
    config["command"] !== undefined
  )
    return;

  const supported =
    family === "postgres"
      ? ["POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"]
      : family === "mysql"
        ? ["MYSQL_DATABASE", "MYSQL_ROOT_PASSWORD", "MYSQL_USER", "MYSQL_PASSWORD"]
        : ["MONGO_INITDB_ROOT_USERNAME", "MONGO_INITDB_ROOT_PASSWORD"];
  if (
    [...env].some(
      ([key, entry]) =>
        !supported.includes(key) || typeof entry !== "string" || entry.includes("$"),
    )
  )
    return;
  const get = (name: string) => env.get(name) as string | undefined;
  if (family === "postgres") {
    if (!get("POSTGRES_PASSWORD"))
      return "The explicitly fresh PostgreSQL instance lacks its required initialization setting.";
    const owner = get("POSTGRES_USER") || "postgres";
    const provisioned = get("POSTGRES_DB") || owner;
    if (db && ![provisioned, "postgres", "template0", "template1"].includes(db))
      return "The client selects a database outside the declared fresh PostgreSQL bootstrap.";
    if (user === owner && password !== get("POSTGRES_PASSWORD"))
      return "The client authentication contradicts the declared fresh PostgreSQL bootstrap.";
  } else if (family === "mysql") {
    if (!get("MYSQL_ROOT_PASSWORD"))
      return "The explicitly fresh MySQL instance lacks its required initialization setting.";
    if (
      db &&
      ![get("MYSQL_DATABASE"), "mysql", "information_schema", "performance_schema", "sys"].includes(
        db,
      )
    )
      return "The client selects a database outside the declared fresh MySQL bootstrap.";
    const expected =
      user === "root"
        ? get("MYSQL_ROOT_PASSWORD")
        : user && user === get("MYSQL_USER")
          ? get("MYSQL_PASSWORD")
          : undefined;
    if (expected && password !== expected)
      return "The client authentication contradicts the declared fresh MySQL bootstrap.";
  } else {
    const root = get("MONGO_INITDB_ROOT_USERNAME");
    const expected = get("MONGO_INITDB_ROOT_PASSWORD");
    if (!!root !== !!expected)
      return "The explicitly fresh MongoDB instance has an incomplete root initialization pair.";
    if (root && user === root && password !== expected && (!db || db === "admin"))
      return "The client authentication contradicts the declared fresh MongoDB bootstrap.";
  }
}
