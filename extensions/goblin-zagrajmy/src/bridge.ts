import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import type { GoblinConfig } from "./config";
import { McpClient } from "./mcp-client";

export async function zagrajmyTools(config: GoblinConfig) {
  const client = new McpClient(config);
  await client.initialize();
  const available = await client.listTools();
  if (!available.length) throw new Error("Zagrajmy MCP offers no tools");

  async function call(name: string, args: Record<string, unknown>) {
    if (!available.some((tool) => tool.name === name))
      throw new Error("Tool not available");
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
        description: tool.description ?? tool.name,
        parameters: tool.inputSchema,
        replay: "unsafe",
        execute: (args) => {
          if (!args || typeof args !== "object" || Array.isArray(args))
            throw new Error("Invalid tool arguments");
          return call(tool.name, Object.fromEntries(Object.entries(args)));
        },
      }),
    ),
  });
  return { extension, call };
}
