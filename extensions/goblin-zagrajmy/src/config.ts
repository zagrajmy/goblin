export type GoblinConfig = {
  mcpUrl: string;
  readToken: () => string;
};

const tiers = new Map<string, "maintainer" | "organizer">([
  ["/mcp/", "maintainer"],
  ["/mcp/organizer/", "organizer"],
]);

export function readConfig(mcpUrl: string, token: string) {
  const url = new URL(mcpUrl);
  const tier = tiers.get(url.pathname);
  if (
    url.protocol !== "https:" ||
    !tier ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "KOBOLD_CONFIG: mcp must be an HTTPS /mcp/ or /mcp/organizer/ URL",
    );
  }
  return { mcpUrl: url.href, tier, readToken: () => token };
}
