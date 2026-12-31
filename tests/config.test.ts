import assert from "node:assert/strict";
import test from "node:test";
import { readInstance, rivetConnection } from "../server/config";

const env = {
  KOBOLD_INSTANCE: "admin",
  KOBOLD_ACCESS_KEY: "x".repeat(32),
  RIVET_NAMESPACE: "production",
  RIVET_TOKEN: "secret",
};

test("an instance needs a plain name and a long access key", () => {
  assert.deepEqual(readInstance(env), {
    id: "admin",
    name: "Kobold Admin",
    access: env.KOBOLD_ACCESS_KEY,
  });
  assert.equal(
    readInstance({ ...env, KOBOLD_INSTANCE: "big-con" }).name,
    "Kobold Big Con",
  );
  for (const change of [
    { KOBOLD_INSTANCE: "" },
    { KOBOLD_INSTANCE: "../admin" },
    { KOBOLD_ACCESS_KEY: "short" },
  ])
    assert.throws(() => readInstance({ ...env, ...change }), /KOBOLD_/);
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
