import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { json } from "node:stream/consumers";
import test from "node:test";

import {
  createRegistry,
  Harness,
  MemoryStorage,
} from "@earendil-works/pi-durable";
import { createModels } from "@earendil-works/pi-ai/models";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { zagrajmyTools, readConfig } from "../extensions/goblin-zagrajmy/src";
import { handleMention, type Team } from "../server/discord";

const team: Team = { guild: "1", channel: "2", operators: new Set(["3"]) };
const mention = {
  id: "4",
  guildId: "1",
  channelId: "2",
  author: { id: "3", bot: false },
  content: "<@5> Jakie mamy wydarzenia?",
};

test("only explicit human mentions in the configured private channel reach Kobold", async () => {
  for (const change of [
    { guildId: null },
    { guildId: "7" },
    { channelId: "7" },
    { author: { id: "8", bot: false } },
    { author: { id: "3", bot: true } },
    { content: "Kobold" },
    { content: "<@55> hi" },
  ]) {
    const result = await handleMention(
      team,
      "5",
      { ...mention, ...change },
      async () => assert.fail("unexpected request"),
    );
    assert.equal(result, undefined);
  }
  const reply = await handleMention(
    team,
    "5",
    mention,
    async (text, requestId) => {
      assert.equal(requestId, "4");
      assert.equal(text, "Jakie mamy wydarzenia?");
      return "@everyone jutro";
    },
  );
  assert.equal(reply?.content, "@everyone jutro");
  assert.deepEqual(reply?.allowedMentions, { parse: [], repliedUser: false });
  assert.equal(reply?.nonce, "4");
  assert.equal(reply?.enforceNonce, true);
});

test("both Zagrajmy MCP endpoints are accepted, only over HTTPS", () => {
  for (const path of ["/mcp/", "/mcp/organizer/"]) {
    const url = `https://zagrajmy.example${path}`;
    assert.equal(readConfig({ ZAGRAJMY_MCP_URL: url }).mcpUrl, url);
  }
  for (const url of [
    "http://zagrajmy.example/mcp/",
    "https://zagrajmy.example/other/",
    "https://user:pass@zagrajmy.example/mcp/",
  ]) {
    assert.throws(() => readConfig({ ZAGRAJMY_MCP_URL: url }), /Expected/);
  }
});

test("Pi Durable gets every discovered tool, writes included, and sees why a call was rejected", async (t) => {
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    const { method, id, params } = (await json(req)) as {
      method: string;
      id?: number;
      params: { name: string; arguments: Record<string, unknown> };
    };
    assert.equal(req.headers.authorization, "Bearer fixture");
    if (!id) {
      res.writeHead(202).end();
      return;
    }
    const result =
      method === "initialize"
        ? { protocolVersion: "2025-06-18" }
        : method === "tools/list"
          ? {
              tools: ["list_events", "create_space", "delete_map"].map(
                (name) => ({
                  name,
                  inputSchema: { type: "object", properties: {} },
                }),
              ),
            }
          : params.name === "delete_map"
            ? {
                content: [{ type: "text", text: "Resource not found" }],
                isError: true,
              }
            : {
                content: [
                  { type: "text", text: JSON.stringify(params.arguments) },
                ],
              };
    if (method === "tools/call") calls.push(params.name);
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  server.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const tools = await zagrajmyTools({
    mcpUrl: `http://127.0.0.1:${address.port}/mcp/organizer/`,
    readToken: () => "fixture",
  });
  const registry = createRegistry();
  registry.install(tools.extension);
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry },
    context,
  );
  t.after(() => harness.close(context));
  const root = await harness.root(context);
  const agent = await root.agent(context);
  assert.deepEqual(
    agent.tools.map((tool) => tool.name),
    ["zagrajmy_list_events", "zagrajmy_create_space", "zagrajmy_delete_map"],
  );
  assert.equal(
    (await tools.call("create_space", { name: "Aula" })).output[0]?.text,
    '{"name":"Aula"}',
  );
  await assert.rejects(tools.call("delete_map", {}), /Resource not found/);
  await assert.rejects(tools.call("missing", {}), /not available/);
  assert.deepEqual(calls, ["create_space", "delete_map"]);
});
