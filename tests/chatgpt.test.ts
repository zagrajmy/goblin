import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setup } from "rivetkit";
import { createClient } from "rivetkit/client";
import { createRegistry } from "@earendil-works/pi-durable";
import { chatgptActor, chatgptModel, signIn } from "../server/chatgpt";
import { koboldActor } from "../server/kobold";

const tokenUrl = "https://auth.openai.com/api/accounts/oauth/token";
const minutes = 60_000;

test("a laptop sign-in is kept and refreshed by one private actor", async (t) => {
  const realFetch = globalThis.fetch;
  const grants: string[] = [];
  const modelCalls: (string | null)[] = [];
  let refused = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("https://api.openai.com/")) {
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : {}),
        );
        modelCalls.push(headers.get("authorization"));
        return Response.json({ error: { message: "stop" } }, { status: 400 });
      }
      if (url !== tokenUrl) return realFetch(input, init);
      const body = new URLSearchParams(String(init?.body));
      if (refused) return new Response("invalid_grant", { status: 400 });
      const grant = body.get("grant_type")!;
      if (grant === "refresh_token") {
        assert.equal(body.get("refresh_token"), `refresh-${grants.length}`);
      } else {
        assert.equal(body.get("code"), "fixture-code");
        assert.ok(body.get("code_verifier"));
      }
      grants.push(grant);
      return Response.json({
        id_token: "fixture",
        access_token: `access-${grants.length}`,
        refresh_token: `refresh-${grants.length}`,
        expires_in: grants.length === 1 ? 200 : 3600,
        scope:
          "openid offline_access resource.invoke chatgpt.tokens.use.direct",
      });
    },
  );

  const access = randomUUID();
  const key = [randomUUID()];
  const instance = { name: "Kobold Admin", access };
  const registry = setup({
    use: {
      chatgpt: chatgptActor(access),
      kobold: koboldActor(
        createRegistry(),
        instance,
        chatgptModel(access, key),
      ),
    },
    engineHost: "127.0.0.1",
    enginePort: 16430,
    startEngine: true,
    noWelcome: true,
  });
  t.after(() => registry.shutdown());
  await registry.startAndWait();
  const client = createClient<typeof registry>({
    endpoint: "http://127.0.0.1:16430",
    namespace: "default",
    token: "default",
  });
  t.after(() => client.dispose());
  const login = client.chatgpt.getOrCreate(key, { params: access });

  assert.deepEqual(await login.list(), []);
  assert.equal(await login.read("openai"), undefined);

  const hostId = await login.hostId();
  assert.equal(await login.hostId(), hostId);
  const credential = await signIn(hostId, "Kobold Admin", async (link) => {
    const query = new URL(link).searchParams;
    assert.equal(query.get("agent_name_hint"), "Kobold Admin");
    assert.equal(query.get("ext_agent_host_id"), `urn:uuid:${hostId}`);
    assert.equal(query.get("code_challenge_method"), "S256");
    const redirect = new URL(query.get("redirect_uri")!);
    redirect.search = new URLSearchParams({
      client_id: "fixture-client",
      code: "fixture-code",
      state: query.get("state")!,
    }).toString();
    assert.equal((await realFetch(redirect)).status, 200);
  });
  assert.ok(credential.type === "oauth");
  await login.save(credential);

  assert.deepEqual(await login.list(), [
    { providerId: "openai", type: "oauth" },
  ]);
  const saved = await login.read("openai");
  assert.ok(saved?.type === "oauth");
  assert.equal(saved.access, "access-1");
  assert.ok(!("refresh" in saved));
  assert.equal(await login.read("anthropic"), undefined);

  const refreshed = await Promise.all([
    login.refresh("openai"),
    login.refresh("openai"),
    login.refresh("openai"),
  ]);
  for (const token of refreshed) {
    assert.ok(token?.type === "oauth");
    assert.equal(token.access, "access-2");
    assert.ok(token.expires > Date.now() + 5 * minutes);
    assert.ok(!("refresh" in token));
  }
  assert.deepEqual(grants, ["authorization_code", "refresh_token"]);

  const kobold = client.kobold.getOrCreate([randomUUID()], { params: access });
  const answer = await kobold.prompt("Hi", { requestId: "1" });
  assert.notEqual(answer.status, "done");
  assert.deepEqual([...new Set(modelCalls)], ["Bearer access-2"]);

  const outsider = client.chatgpt.getOrCreate(key);
  await assert.rejects(outsider.read("openai"));
  await assert.rejects(outsider.save(credential));

  await login.save({ ...credential, expires: 0 });
  refused = true;
  await assert.rejects(login.refresh("openai"), /chatgpt:login/);

  await login.clear();
  assert.deepEqual(await login.list(), []);
  assert.equal(await login.refresh("openai"), undefined);
});
