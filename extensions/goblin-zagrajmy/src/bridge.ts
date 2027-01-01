import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import type { GoblinConfig } from "./config";
import { McpClient } from "./mcp-client";

/** Resolves once a person approves the change, and throws otherwise. */
export type Confirm = (
  tool: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<void>;

const readOnly = (name: string) => /^(get|list)_/.test(name);

export async function zagrajmyTools(config: GoblinConfig, confirm: Confirm) {
  // Maintainers already have SQL access to everything their token reaches.
  const supervised = (name: string) =>
    config.tier !== "maintainer" && !readOnly(name);
  const client = new McpClient(config);
  await client.initialize();
  const available = await client.listTools();
  if (!available.length) throw new Error("Zagrajmy MCP offers no tools");

  async function call(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) {
    if (!available.some((tool) => tool.name === name))
      throw new Error("Tool not available");
    if (supervised(name)) await confirm(name, args, signal);
    console.info("kobold.mcp", { name });
    const result = await client.callTool(name, args);
    const output = result.content.map((block) => ({
      type: "text" as const,
      text:
        block.type === "text" && typeof block.text === "string"
          ? block.text
          : JSON.stringify(block),
    }));
    if (result.isError) {
      console.warn("kobold.mcp_rejected", { name });
      const reason = output.map((block) => block.text).join("\n");
      throw new Error(`Zagrajmy MCP rejected ${name}: ${reason}`);
    }
    return { output };
  }

  const extension = defineExtension({
    name: "zagrajmy",
    tools: available.map((tool) =>
      defineTool({
        name: `zagrajmy_${tool.name}`,
        description:
          (tool.description ?? tool.name) +
          (supervised(tool.name)
            ? " Waits for a person to approve it in Discord."
            : ""),
        parameters: tool.inputSchema,
        replay: "unsafe",
        execute: (args, _api, context) => {
          if (!args || typeof args !== "object" || Array.isArray(args))
            throw new Error("Invalid tool arguments");
          return call(
            tool.name,
            Object.fromEntries(Object.entries(args)),
            context.abortSignal,
          );
        },
      }),
    ),
  });
  return { extension, call };
}
