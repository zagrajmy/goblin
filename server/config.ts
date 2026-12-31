export function required(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function readInstance(env: NodeJS.ProcessEnv) {
  const id = required(env, "KOBOLD_INSTANCE");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))
    throw new Error("KOBOLD_INSTANCE must be lowercase words joined by dashes");
  const access = required(env, "KOBOLD_ACCESS_KEY");
  if (access.length < 32)
    throw new Error("KOBOLD_ACCESS_KEY must have at least 32 characters");
  const words = id
    .split("-")
    .map((word) => word[0]!.toUpperCase() + word.slice(1));
  return { id, name: ["Kobold", ...words].join(" "), access };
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
