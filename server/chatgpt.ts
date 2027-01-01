import { randomUUID } from "node:crypto";
import {
  createModels,
  InMemoryCredentialStore,
  type Credential,
} from "@earendil-works/pi-ai";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { PiModelOptions, PiProviderCredential } from "@rivet-dev/pi";
import { actor, UserError, type Registry } from "rivetkit";
import { db, type RawAccess } from "rivetkit/db";
import { privateOnly } from "./config";

const provider = "openai";

/** Every channel shares one ChatGPT login. */
export const loginKey = ["kobold"];

// Pi rejects a refreshed token that expires within five minutes.
const minValidityMs = 10 * 60_000;

/** Runs the browser sign-in on this machine and returns the login. */
export function signIn(
  hostId: string,
  agentName: string,
  showUrl: (url: string) => void,
) {
  const models = createModels({ credentials: new InMemoryCredentialStore() });
  models.setProvider(openaiProvider());
  return models.login(
    provider,
    "oauth",
    {
      signal: AbortSignal.timeout(600_000),
      notify(event) {
        if (event.type === "auth_url") showUrl(event.url);
      },
      // SAFETY: accept only the SDK's loopback callback, never a pasted code.
      prompt: ({ signal }) =>
        new Promise<string>((_, reject) => {
          const cancel = () => reject(new Error("ChatGPT sign-in cancelled"));
          if (!signal || signal.aborted) cancel();
          else signal.addEventListener("abort", cancel, { once: true });
        }),
    },
    { agentName, getDeviceId: () => hostId },
  );
}

async function load(sql: RawAccess) {
  const [row] = await sql.execute<{ credential: string }>(
    "SELECT credential FROM login WHERE id = 1",
  );
  return row && (JSON.parse(row.credential) as Credential);
}

async function store(sql: RawAccess, credential: Credential) {
  await sql.execute(
    "INSERT OR REPLACE INTO login (id, credential) VALUES (1, ?)",
    JSON.stringify(credential),
  );
}

function withoutRefreshToken(
  credential: Credential | undefined,
): PiProviderCredential | undefined {
  if (credential?.type !== "oauth") return credential;
  const { refresh: _refresh, ...shared } = credential;
  return shared;
}

async function renew(credential: Credential) {
  const credentials = new InMemoryCredentialStore();
  await credentials.modify(provider, async () => credential);
  const runtime = await ModelRuntime.create({
    credentials,
    modelsPath: null,
    refreshOnCreate: false,
  });
  await runtime.getAuth(provider, { minOAuthValidityMs: minValidityMs });
  return credentials.read(provider);
}

/** Owns Kobold's ChatGPT login. The refresh token never leaves it. */
export function chatgptActor(access: string) {
  return actor({
    db: db({
      onMigrate: async (sql) => {
        await sql.execute(
          "CREATE TABLE IF NOT EXISTS login (id INTEGER PRIMARY KEY CHECK (id = 1), credential TEXT NOT NULL)",
        );
      },
    }),
    createState: () => ({ hostId: randomUUID() }),
    createVars: () => ({ last: Promise.resolve() as Promise<unknown> }),
    onBeforeConnect: privateOnly(access),
    actions: {
      hostId: (c) => c.state.hostId,
      list: async (c) => {
        const saved = await load(c.db);
        return saved ? [{ providerId: provider, type: saved.type }] : [];
      },
      read: async (c, id: string) =>
        id === provider ? withoutRefreshToken(await load(c.db)) : undefined,
      save: (c, credential: Credential) =>
        inTurn(c.vars, () => store(c.db, credential)),
      clear: (c) =>
        inTurn(c.vars, async () => {
          await c.db.execute("DELETE FROM login");
        }),
      refresh: async (c, id: string) => {
        if (id !== provider) return;
        return inTurn(c.vars, async () => {
          const saved = await load(c.db);
          if (!saved) return;
          try {
            const renewed = await renew(saved);
            if (!renewed) throw new Error("No login after refresh");
            await store(c.db, renewed);
            return withoutRefreshToken(renewed);
          } catch {
            console.error("kobold.chatgpt_refresh_failed");
            throw new UserError(
              "ChatGPT refresh failed. Run aube run chatgpt:login.",
            );
          }
        });
      },
    },
  });
}

/** Runs an agent on the login the `chatgpt` actor holds. */
export function chatgptModel(access: string, key = loginKey): PiModelOptions {
  return {
    model: "openai/gpt-6-sol",
    credentials: (c) =>
      c
        .client<Registry<{ chatgpt: ReturnType<typeof chatgptActor> }>>()
        .chatgpt.getOrCreate(key, { params: access }),
  };
}

// SAFETY: refresh tokens rotate, so two overlapping refreshes would spend the
// same one and lose the login. Actor actions can interleave.
function inTurn<T>(vars: { last: Promise<unknown> }, work: () => Promise<T>) {
  const result = vars.last.then(work, work);
  vars.last = result.catch(() => undefined);
  return result;
}
