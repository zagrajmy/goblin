export type GoblinConfig = {
  mcpUrl: string;
  readToken: () => string;
};

export function readConfig(env: NodeJS.ProcessEnv): GoblinConfig {
  const url = new URL(env.ZAGRAJMY_MCP_URL ?? "");
  if (
    url.protocol !== "https:" ||
    url.pathname !== "/mcp/organizer/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Expected an HTTPS /mcp/organizer/ URL");
  }
  return {
    mcpUrl: url.href,
    readToken() {
      const token = env.ZAGRAJMY_MCP_TOKEN?.trim();
      if (!token) throw new Error("Missing ZAGRAJMY_MCP_TOKEN");
      return token;
    },
  };
}
