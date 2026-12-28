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
import { organizerTools } from "../extensions/goblin-zagrajmy/src";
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

test("Pi Durable sees only the approved organizer reads, not discovered writes", async (t) => {
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    const { method, id, params } = (await json(req)) as {
      method: string;
      id?: number;
      params: { name: string };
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
              tools: ["list_events", "create_space", "other"].map((name) => ({
                name,
                inputSchema: { type: "object", properties: {} },
              })),
            }
          : { content: [{ type: "text", text: "Pyrkon" }] };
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
  const tools = await organizerTools({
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
    ["zagrajmy_list_events"],
  );
  assert.equal((await tools.call("list_events", {})).output[0]?.text, "Pyrkon");
  await assert.rejects(tools.call("create_space", {}), /not available/);
  assert.deepEqual(calls, ["list_events"]);
});
