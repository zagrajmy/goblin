import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { json } from "node:stream/consumers";
import test from "node:test";
import { createRegistry } from "@earendil-works/pi-durable";
import { createClient } from "rivetkit/client";
import { setup } from "rivetkit";
import { zagrajmyTools } from "../extensions/goblin-zagrajmy/src";
import { koboldActor, askKobold } from "../server/kobold";
import { handleMention } from "../server/discord";

test("a private Rivet actor writes through MCP once per Discord mention", async (t) => {
  const calls: string[] = [];
  const approved: string[] = [];
  let modelCalls = 0;
  let hold: Promise<void> | undefined;
  const server = createServer(async (req, res) => {
    const body = (await json(req)) as {
      id?: number;
      method: string;
      params: { name: string };
      messages: { role: string; content: string }[];
    };
    if (req.url === "/mcp/organizer/") {
      if (!body.id) {
        res.writeHead(202).end();
        return;
      }
      const result =
        body.method === "initialize"
          ? { protocolVersion: "2025-06-18" }
          : body.method === "tools/list"
            ? {
                tools: [
                  {
                    name: "create_space",
                    inputSchema: { type: "object", properties: {} },
                  },
                ],
              }
            : { content: [{ type: "text", text: "Aula" }] };
      if (body.method === "tools/call") calls.push(body.params.name);
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
      return;
    }
    modelCalls++;
    await hold;
    const event = body.messages.find((m) => m.role === "tool")?.content;
    const delta = event
      ? { content: event }
      : {
          tool_calls: [
            {
              index: 0,
              id: "write",
              type: "function",
              function: { name: "zagrajmy_create_space", arguments: "{}" },
            },
          ],
        };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const choice of [
      { delta: { role: "assistant", ...delta }, finish_reason: null },
      { delta: {}, finish_reason: event ? "stop" : "tool_calls" },
    ]) {
      res.write(
        "data: " +
          JSON.stringify({
            id: "local",
            object: "chat.completion.chunk",
            model: "local",
            choices: [{ index: 0, ...choice }],
          }) +
          "\n\n",
      );
    }
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const tools = createRegistry();
  tools.install(
    (
      await zagrajmyTools(
        {
          mcpUrl: baseUrl + "/mcp/organizer/",
          tier: "organizer",
          readToken: () => "fixture",
        },
        async (tool) => {
          approved.push(tool);
        },
      )
    ).extension,
  );
  const key = randomUUID();
  const access = randomUUID();
  const kobold = koboldActor(
    tools,
    { name: "Kobold Admin", access },
    {
      model: "fixture/local",
      apiKeys: { fixture: "fake" },
      providers: {
        fixture: {
          baseUrl,
          api: "openai-completions",
          models: [
            {
              id: "local",
              name: "Local",
              reasoning: false,
              input: ["text"],
              contextWindow: 32000,
              maxTokens: 1024,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            },
          ],
        },
      },
    },
  );
  const registry = setup({
    use: { kobold },
    engineHost: "127.0.0.1",
    enginePort: 16429,
    startEngine: true,
    noWelcome: true,
  });
  t.after(() => registry.shutdown());
  await registry.startAndWait();
  const client = createClient<typeof registry>({
    endpoint: "http://127.0.0.1:16429",
    namespace: "default",
    token: "default",
  });
  t.after(() => client.dispose());
  const actor = client.kobold.getOrCreate([key], { params: access });
  const ask = askKobold(actor);
  assert.equal(await ask("status", "1"), "Ready.");
  const signedOut = askKobold(actor, async () => "Run chatgpt:login.");
  assert.match(await signedOut("status", "1"), /chatgpt:login/);
  assert.match(await signedOut("Events?", "1"), /chatgpt:login/);
  assert.deepEqual(calls, []);
  await ask("pause", "2");
  assert.match(await ask("Events?", "3"), /Paused/);
  assert.deepEqual(calls, []);
  assert.equal(
    await client.kobold.getOrCreate([key], { params: access }).paused(),
    true,
  );
  await assert.rejects(client.kobold.getOrCreate([key]).paused());
  await ask("resume", "4");
  await ask("pause", "2");
  assert.equal(
    await ask("status", "5"),
    "Ready.",
    "a redelivered pause is old",
  );
  const { id } = await actor.harness.root();
  const agent = await actor.conversation.agent(id);
  assert.match(agent.instructions ?? "", /You are Kobold Admin,/);
  assert.deepEqual(agent.tools, ["zagrajmy_create_space"]);
  const team = {
    guild: "123",
    channel: "456",
    users: new Set(["789"]),
    roles: new Set<string>(),
  };
  const message = {
    id: "4242",
    guildId: "123",
    channelId: "456",
    author: { id: "789", bot: false },
    content: "<@5> Add a room called Aula",
  };
  for (let delivery = 0; delivery < 2; delivery++) {
    const reply = await handleMention(team, "5", message, ask);
    assert.equal(reply?.content, "Aula");
    assert.equal(modelCalls, 2, "redelivery must not start a model turn");
  }
  assert.deepEqual(calls, ["create_space"]);
  assert.deepEqual(approved, ["create_space"]);

  const release = Promise.withResolvers<void>();
  hold = release.promise;
  const running = ask("Another?", "5000");
  while (modelCalls < 3) await new Promise((r) => setTimeout(r, 20));
  assert.match(await ask("Me too?", "5001"), /still working/);
  assert.match(await ask("pause", "5002"), /Paused/);
  assert.equal(await actor.admit("Late?", "5003"), "paused");
  release.resolve();
  assert.equal(await running, "Aula");
  assert.equal(modelCalls, 3);
});
