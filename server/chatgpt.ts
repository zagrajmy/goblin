import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  ModelRuntime,
  readStoredCredential,
} from "@earendil-works/pi-coding-agent";
import type { PiCredentialSource, PiModelOptions } from "@rivet-dev/pi";

export function personalOperator(
  ids: string | undefined,
  apiKey: string | undefined,
) {
  if (apiKey) throw new Error("Unset OPENAI_API_KEY for personal mode");
  if (!ids || !/^\d+$/.test(ids))
    throw new Error("Set DISCORD_OPERATOR_IDS to your single Discord user ID");
  return ids;
}

async function installationId(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "host-id");
  try {
    await writeFile(path, randomUUID(), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
  }
  return (await readFile(path, "utf8")).trim();
}

export class ChatGPT {
  private readonly path: string;

  constructor(
    operator: string,
    private readonly dir = join(homedir(), ".config", "zagrajmy", "kobold"),
  ) {
    this.path = join(dir, personalOperator(operator, undefined) + ".json");
  }

  private runtime() {
    return ModelRuntime.create({
      authPath: this.path,
      modelsPath: null,
      refreshOnCreate: false,
    });
  }

  async login(showUrl: (url: string) => void) {
    if (
      process.env.PI_OAUTH_CALLBACK_HOST &&
      process.env.PI_OAUTH_CALLBACK_HOST !== "127.0.0.1"
    ) {
      throw new Error("ChatGPT requires a loopback callback");
    }
    const hostId = await installationId(this.dir);
    const runtime = await this.runtime();
    await runtime.login(
      "openai",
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
      { agentName: "Zagrajmy Kobold", getDeviceId: () => hostId },
    );
  }

  async logout() {
    await (await this.runtime()).logout("openai");
  }

  async model(key: string[]): Promise<PiModelOptions> {
    const source = this.source();
    await source.read("openai");
    return {
      model: "openai/gpt-6-sol",
      credentials(c) {
        if (
          key.length !== c.key.length ||
          key.some((part, i) => part !== c.key[i])
        ) {
          throw new Error("ChatGPT login belongs to another conversation");
        }
        return source;
      },
    };
  }

  source(): PiCredentialSource {
    const read = async (provider: string) => {
      if (provider !== "openai") return;
      const saved = readStoredCredential(provider, this.path);
      if (saved?.type !== "oauth") throw new Error("Run npm run chatgpt:login");
      return { type: saved.type, access: saved.access, expires: saved.expires };
    };
    return {
      list: async () =>
        readStoredCredential("openai", this.path)?.type === "oauth"
          ? [{ providerId: "openai", type: "oauth" }]
          : [],
      read,
      refresh: async (provider) => {
        if (!(await read(provider))) return;
        try {
          const runtime = await this.runtime();
          await runtime.getAuth(provider, { minOAuthValidityMs: 600_000 });
        } catch {
          throw new Error("ChatGPT refresh failed; run npm run chatgpt:login");
        }
        return read(provider);
      },
    };
  }
}
