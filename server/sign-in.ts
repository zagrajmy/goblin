import { createClient } from "rivetkit/client";
import type { Kobolds } from "./start";
import { signIn } from "./chatgpt";
import { readInstance, rivetConnection } from "./config";

async function main() {
  const instance = readInstance(process.env);
  const client = createClient<Kobolds>(
    rivetConnection(process.env, process.argv),
  );
  try {
    const login = client.chatgpt.getOrCreate([instance.id], {
      params: instance.access,
    });
    if (process.argv.includes("logout")) {
      await login.clear();
      console.log(
        `Removed ${instance.name}'s ChatGPT login. Revoke app access in ChatGPT settings.`,
      );
      return;
    }
    // Reaches the actor first, so a wrong key or stopped server fails before
    // the browser opens.
    const hostId = await login.hostId();
    const credential = await signIn(
      hostId,
      `Zagrajmy ${instance.name}`,
      (url) => console.log("Continue with ChatGPT in your browser:\n" + url),
    );
    await login.save(credential);
    console.log(`Connected. ${instance.name} now uses your ChatGPT plan.`);
  } finally {
    await client.dispose();
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error && /^(Missing [A-Z_]+$|KOBOLD_)/.test(error.message)
      ? error.message
      : "ChatGPT sign-in failed. Check that Kobold is running with the same KOBOLD_* and RIVET_* values, that port 1455 is free, and that your plan has access.",
  );
  process.exitCode = 1;
});
