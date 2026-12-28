import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import type { GoblinConfig } from "./config";
import { McpClient } from "./mcp-client";

const reads = new Set([
  "list_events",
  "get_event",
  "list_sessions",
  "list_spaces",
  "list_tracks",
]);

export async function organizerTools(config: GoblinConfig) {
  const client = new McpClient(config);
  await client.initialize();
  const available = (await client.listTools()).filter((tool) =>
    reads.has(tool.name),
  );
  if (!available.some((tool) => tool.name === "list_events")) {
    throw new Error("Organizer MCP is missing list_events");
  }

  async function call(name: string, args: Record<string, unknown>) {
    if (!available.some((tool) => tool.name === name))
      throw new Error("Tool not available");
    console.info("kobold.mcp", { name });
    const result = await client.callTool(name, args);
    if (result.isError) throw new Error(`Organizer MCP rejected ${name}`);
    const output = result.content.map((block) => ({
      type: "text" as const,
      text:
        block.type === "text" && typeof block.text === "string"
          ? block.text
          : JSON.stringify(block),
    }));
    return { output };
  }

  const extension = defineExtension({
    name: "zagrajmy-organizer",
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
