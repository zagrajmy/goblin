import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ChatGPT, personalOperator } from "../server/chatgpt";

test("personal mode rejects shared Discord access and ambiguous billing", () => {
  assert.equal(personalOperator("123", undefined), "123");
  for (const ids of ["", "123,456", "../123"])
    assert.throws(() => personalOperator(ids, undefined));
  assert.throws(() => personalOperator("123", "paid"), /OPENAI_API_KEY/);
});

test("loopback sign-in, restart, rotating refresh and logout stay local to one operator", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "kobold-oauth-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const localFetch = globalThis.fetch;
  const grants: string[] = [];
  const scope =
    "openid offline_access resource.invoke chatgpt.tokens.use.direct";
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      assert.equal(
        String(input),
        "https://auth.openai.com/api/accounts/oauth/token",
      );
      const body = new URLSearchParams(String(init.body));
      const grant = body.get("grant_type")!;
      grants.push(grant);
      if (grant === "authorization_code") {
        assert.equal(body.get("code"), "fixture-code");
        assert.ok(body.get("code_verifier"));
      } else assert.equal(body.get("refresh_token"), "refresh-1");
      return Response.json({
        id_token: "fixture",
        access_token: `access-${grants.length}`,
        refresh_token: `refresh-${grants.length}`,
        expires_in: grants.length === 1 ? 200 : 3600,
        scope,
      });
    },
  );
  const hosts = new Set<string>();
  const login = async (auth: ChatGPT) => {
    const url = Promise.withResolvers<string>();
    const pending = auth.login(url.resolve);
    const query = new URL(
      await Promise.race([url.promise, pending.then(() => "")]),
    ).searchParams;
    assert.equal(query.get("code_challenge_method"), "S256");
    hosts.add(query.get("ext_agent_host_id")!);
    const redirect = new URL(query.get("redirect_uri")!);
    assert.equal(redirect.origin, "http://127.0.0.1:1455");
    redirect.search = new URLSearchParams({
      client_id: "fixture-client",
      code: "fixture-code",
      state: query.get("state")!,
    }).toString();
    assert.equal((await localFetch(redirect)).status, 200);
    await pending;
  };
  await login(new ChatGPT("123", dir));
  const restart = new ChatGPT("123", dir);
  assert.equal((await stat(join(dir, "123.json"))).mode & 0o077, 0);
  const source = restart.source();
  assert.equal(await source.read("anthropic"), undefined);
  await assert.rejects(
    new ChatGPT("456", dir).source().read("openai"),
    /login/,
  );
  const token = await source.refresh("openai");
  assert.ok(token && token.type === "oauth");
  assert.equal(token.access, "access-2");
  assert.ok(!("refresh" in token));
  assert.deepEqual(
    await new ChatGPT("123", dir).source().read("openai"),
    token,
  );
  assert.deepEqual(grants, ["authorization_code", "refresh_token"]);
  await restart.logout();
  await assert.rejects(source.read("openai"), /login/);
  await login(restart);
  assert.equal(hosts.size, 1);
  assert.match([...hosts][0]!, /^urn:uuid:/);
});
