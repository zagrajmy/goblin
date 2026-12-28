import { randomUUID } from "node:crypto";
import { createRegistry } from "@earendil-works/pi-durable";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { setup } from "rivetkit";
import { createClient } from "rivetkit/client";
import { organizerTools, readConfig } from "../extensions/goblin-zagrajmy/src";
import { discordTools, handleMention, type Team } from "./discord";
import { koboldActor, askKobold } from "./kobold";

const koboldId = "1586547614994927872";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function start() {
  const team: Team = {
    guild: required("DISCORD_GUILD_ID"),
    channel: required("DISCORD_CHANNEL_ID"),
    operators: new Set(
      required("DISCORD_OPERATOR_IDS")
        .split(",")
        .map((id) => id.trim()),
    ),
  };
  const botToken = required("DISCORD_TOKEN");
  const connection = {
    endpoint: "https://api.rivet.dev/",
    namespace: required("RIVET_NAMESPACE"),
    token: required("RIVET_TOKEN"),
  };
  const openai = required("OPENAI_API_KEY");
  const discord = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
  });
  const tools = createRegistry();
  tools.install((await organizerTools(readConfig(process.env))).extension);
  tools.install(discordTools(discord, team));

  // SAFETY: only this gateway process may invoke the built-in Pi actions.
  const access = randomUUID();
  const registry = setup({
    ...connection,
    use: {
      kobold: koboldActor(tools, access, {
        model: "openai/gpt-5-mini",
        apiKeys: { openai },
      }),
    },
  });
  await registry.startAndWait();
  const client = createClient<typeof registry>(connection);
  const actor = client.kobold.getOrCreate([team.guild, team.channel], {
    params: access,
  });

  const ask = askKobold(actor);

  discord.on(Events.MessageCreate, async (message) => {
    try {
      if (discord.user?.id !== koboldId) return;
      const reply = await handleMention(team, discord.user.id, message, ask);
      if (reply) await message.reply(reply);
    } catch {
      console.error("kobold.request_failed", { messageId: message.id });
    }
  });
  discord.once(Events.ClientReady, (client) => {
    if (client.user.id !== koboldId) {
      console.error("Expected Kobold's Discord bot token");
      process.exit(1);
    }
    console.info("kobold.ready");
  });
  await discord.login(botToken);
}

start().catch((error) => {
  console.error(
    error instanceof Error && /^Missing [A-Z_]+$/.test(error.message)
      ? error.message
      : "Kobold startup failed. Check the server environment and service connectivity.",
  );
  process.exit(1);
});
