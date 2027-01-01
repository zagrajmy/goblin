import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAccessKey, readChannels, rivetConnection } from "../server/config";

const env = {
  KOBOLD_ACCESS_KEY: "x".repeat(32),
  RIVET_NAMESPACE: "production",
  RIVET_TOKEN: "secret",
  ZAGRAJMY_MCP_TOKEN_ADMIN: "maintainer",
  ZAGRAJMY_MCP_TOKEN_BIG_CON: "organizer",
};
const admin = {
  id: "admin",
  channel: "20",
  mcp: "https://zagrajmy.example/mcp/",
};
const con = {
  id: "big-con",
  channel: "30",
  mcp: "https://con.zagrajmy.example/mcp/organizer/",
  roles: ["7"],
  users: ["8"],
};
const read = (...channels: object[]) =>
  readChannels(
    JSON.stringify({ guild: "10", team: ["1", "2"], channels }),
    env,
  );

test("each channel gets its own token and people", () => {
  const [dev, organizers] = read(admin, con);
  assert.equal(dev!.name, "Kobold Admin");
  assert.deepEqual([...dev!.users], ["1", "2"]);
  assert.deepEqual([...dev!.roles], []);
  assert.equal(dev!.zagrajmy.readToken(), "maintainer");
  assert.equal(organizers!.name, "Kobold Big Con");
  assert.deepEqual([...organizers!.users], ["1", "2", "8"]);
  assert.deepEqual([...organizers!.roles], ["7"]);
  assert.equal(organizers!.zagrajmy.readToken(), "organizer");
});

test("a maintainer channel can't be opened to anyone outside the team", () => {
  assert.throws(() => read({ ...admin, roles: ["7"] }), /only the team/);
  assert.throws(() => read({ ...admin, users: ["8"] }), /only the team/);
});

test("a channel that could mix up people, places or tokens is refused", () => {
  assert.throws(() => read(), /channels/);
  assert.throws(() => read(admin, { ...con, channel: "20" }), /twice/);
  assert.throws(() => read(admin, { ...con, id: "admin" }), /twice/);
  assert.throws(() => read({ ...admin, id: "../admin" }), /id/);
  assert.throws(() => read({ ...con, roles: ["@organizers"] }), /roles/);
  assert.throws(() => read({ ...con, role: ["7"] }), /unknown.*role/);
  assert.throws(() => read({ ...con, mcp: "http://x.example/mcp/" }), /HTTPS/);
  assert.throws(
    () => read({ ...admin, id: "other" }),
    /Missing ZAGRAJMY_MCP_TOKEN_OTHER/,
  );
  assert.throws(() => readChannels("{", env), /KOBOLD_CONFIG/);
});

test("the example config is valid", async () => {
  const text = await readFile("kobold.example.json", "utf8");
  assert.equal(
    readChannels(text, {
      ZAGRAJMY_MCP_TOKEN_ADMIN: "a",
      ZAGRAJMY_MCP_TOKEN_CONVENTION: "b",
    }).length,
    2,
  );
});

test("actors need a long access key", () => {
  assert.equal(readAccessKey(env), env.KOBOLD_ACCESS_KEY);
  assert.throws(
    () => readAccessKey({ KOBOLD_ACCESS_KEY: "short" }),
    /KOBOLD_ACCESS_KEY/,
  );
});

test("Kobold runs on Rivet Cloud unless told to stay local", () => {
  assert.deepEqual(rivetConnection(env, []), {
    endpoint: "https://api.rivet.dev",
    namespace: "production",
    token: "secret",
  });
  assert.throws(
    () => rivetConnection({ ...env, RIVET_TOKEN: " " }, []),
    /Missing RIVET_TOKEN/,
  );
  assert.equal(
    rivetConnection({}, ["--local"]).endpoint,
    "http://127.0.0.1:16428",
  );
});
