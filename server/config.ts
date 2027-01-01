import { readConfig } from "../extensions/goblin-zagrajmy/src";

export function required(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function readAccessKey(env: NodeJS.ProcessEnv) {
  const access = required(env, "KOBOLD_ACCESS_KEY");
  if (access.length < 32)
    throw new Error("KOBOLD_ACCESS_KEY must have at least 32 characters");
  return access;
}

function invalid(problem: string) {
  return new Error(`KOBOLD_CONFIG: ${problem}`);
}

function fields(value: unknown, where: string, known: string[]) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw invalid(`${where} must be an object`);
  const entries = Object.entries(value);
  // A misspelled key must not silently drop or widen access.
  for (const [key] of entries)
    if (!known.includes(key)) throw invalid(`unknown key ${key} in ${where}`);
  return Object.fromEntries(entries) as Record<string, unknown>;
}

function snowflake(value: unknown, where: string) {
  if (typeof value !== "string" || !/^\d+$/.test(value))
    throw invalid(`${where} must be a Discord ID in quotes`);
  return value;
}

function snowflakes(value: unknown, where: string) {
  if (!Array.isArray(value)) throw invalid(`${where} must be a list`);
  return value.map((id) => snowflake(id, where));
}

function readChannel(
  value: unknown,
  guild: string,
  team: string[],
  env: NodeJS.ProcessEnv,
) {
  const raw = fields(value, "channel", [
    "id",
    "channel",
    "mcp",
    "users",
    "roles",
  ]);
  const { id, mcp } = raw;
  if (typeof id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))
    throw invalid("channel id must be lowercase words joined by dashes");
  if (typeof mcp !== "string" || !URL.canParse(mcp))
    throw invalid(`${id}.mcp must be a URL`);
  const users = snowflakes(raw.users ?? [], `${id}.users`);
  const roles = snowflakes(raw.roles ?? [], `${id}.roles`);
  const zagrajmy = readConfig(
    mcp,
    required(
      env,
      `ZAGRAJMY_MCP_TOKEN_${id.toUpperCase().replaceAll("-", "_")}`,
    ),
  );
  // SAFETY: a maintainer token reaches every sphere, and roles change hands in
  // Discord without anyone reviewing this file.
  if (zagrajmy.tier === "maintainer" && (users.length || roles.length))
    throw invalid(
      `${id} uses a maintainer endpoint, so only the team may use it`,
    );
  const words = id
    .split("-")
    .map((word) => word[0]!.toUpperCase() + word.slice(1));
  return {
    id,
    name: ["Kobold", ...words].join(" "),
    guild,
    channel: snowflake(raw.channel, `${id}.channel`),
    users: new Set([...team, ...users]),
    roles: new Set(roles),
    zagrajmy,
  };
}

/** Who may talk to Kobold where, and the Zagrajmy token each place uses. */
export function readChannels(text: string, env: NodeJS.ProcessEnv) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw invalid("not valid JSON");
  }
  const raw = fields(parsed, "config", ["guild", "team", "channels"]);
  const guild = snowflake(raw.guild, "guild");
  const team = snowflakes(raw.team, "team");
  if (!Array.isArray(raw.channels) || !raw.channels.length)
    throw invalid("channels must list at least one channel");
  const channels = raw.channels.map((channel) =>
    readChannel(channel, guild, team, env),
  );
  for (const key of ["id", "channel"] as const)
    if (new Set(channels.map((channel) => channel[key])).size < channels.length)
      throw invalid(`the same channel ${key} appears twice`);
  return channels;
}

export function rivetConnection(env: NodeJS.ProcessEnv, args: string[]) {
  if (args.includes("--local"))
    return {
      endpoint: "http://127.0.0.1:16428",
      namespace: "default",
      token: "default",
    };
  return {
    endpoint: "https://api.rivet.dev",
    namespace: required(env, "RIVET_NAMESPACE"),
    token: required(env, "RIVET_TOKEN"),
  };
}

export function privateOnly(access: string) {
  return (_c: unknown, params: unknown) => {
    if (!access || params !== access) throw new Error("Private gateway only");
  };
}
