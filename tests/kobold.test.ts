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
import { zagrajmyTools } from "../extensions/goblin-zagrajmy/src";
import { handleMention, type Team } from "../server/discord";

const team: Team = {
  guild: "1",
  channel: "2",
  users: new Set(["3"]),
  roles: new Set(),
};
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

test("a role opens one channel to people who hold it, and no other", async () => {
  const holder = (...ids: string[]) => ({
    ...mention,
    author: { id: "9", bot: false },
    member: { roles: { cache: new Set(ids) } },
  });
  const answer = (
    roles: string[],
    message: Parameters<typeof handleMention>[2],
  ) =>
    handleMention(
      { ...team, roles: new Set(roles) },
      "5",
      message,
      async () => "ok",
    );
  assert.equal((await answer(["7"], holder("6", "7")))?.content, "ok");
  assert.equal(await answer(["7"], holder("6")), undefined);
  assert.equal(await answer([], holder("7")), undefined);
  assert.equal(await answer(["7"], { ...holder(), member: null }), undefined);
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
    if (params.name === "list_events") {
      const error = { code: -32602, message: "Unknown tool: list_events" };
      res.end(JSON.stringify({ jsonrpc: "2.0", id, error }));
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
  const config = {
    mcpUrl: `http://127.0.0.1:${address.port}/mcp/organizer/`,
    readToken: () => "fixture",
  };
  const asked: string[] = [];
  let approve = true;
  const confirm = async (tool: string) => {
    asked.push(tool);
    if (!approve) throw new Error("Someone rejected it");
  };
  const tools = await zagrajmyTools({ ...config, tier: "organizer" }, confirm);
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
  await assert.rejects(
    tools.call("list_events", {}),
    /-32602.*Unknown tool: list_events/,
  );
  await assert.rejects(tools.call("missing", {}), /not available/);
  assert.deepEqual(calls, ["create_space", "delete_map"]);
  assert.deepEqual(asked, ["create_space", "delete_map"], "reads don't ask");
  approve = false;
  await assert.rejects(tools.call("create_space", {}), /rejected/);
  assert.equal(calls.length, 2, "a rejected change never reaches Zagrajmy");
  const own = await zagrajmyTools({ ...config, tier: "maintainer" }, confirm);
  await own.call("create_space", {});
  assert.equal(calls.length, 3);
  assert.equal(asked.length, 3, "maintainers aren't asked");
});
