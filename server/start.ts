import { createRegistry } from "@earendil-works/pi-durable";
import type { PiModelOptions } from "@rivet-dev/pi";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { setup, type Registry } from "rivetkit";
import { createClient } from "rivetkit/client";
import { zagrajmyTools, readConfig } from "../extensions/goblin-zagrajmy/src";
import { discordTools, handleMention, type Team } from "./discord";
import { koboldActor, askKobold } from "./kobold";
import { chatgptActor, chatgptModel } from "./chatgpt";
import { readInstance, required, rivetConnection } from "./config";

const koboldId = "1586547614994927872";

export type Kobolds = Registry<{
  kobold: ReturnType<typeof koboldActor>;
  chatgpt: ReturnType<typeof chatgptActor>;
}>;

async function start() {
  const { env } = process;
  const instance = readInstance(env);
  const connection = rivetConnection(env, process.argv);
  const local = process.argv.includes("--local");
  const team: Team = {
    guild: required(env, "DISCORD_GUILD_ID"),
    channel: required(env, "DISCORD_CHANNEL_ID"),
    operators: new Set(
      required(env, "DISCORD_OPERATOR_IDS")
        .split(",")
        .map((id) => id.trim()),
    ),
  };
  const botToken = required(env, "DISCORD_TOKEN");
  const apiKey = env.OPENAI_API_KEY?.trim();
  const model: PiModelOptions = apiKey
    ? { model: "openai/gpt-5-mini", apiKeys: { openai: apiKey } }
    : chatgptModel(instance);
  const discord = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
  });
  const tools = createRegistry();
  tools.install((await zagrajmyTools(readConfig(env))).extension);
  tools.install(discordTools(discord, team));

  const registry = setup({
    ...(local
      ? {
          startEngine: true,
          engineHost: "127.0.0.1",
          enginePort: 16428,
          namespace: connection.namespace,
          token: connection.token,
        }
      : connection),
    use: {
      kobold: koboldActor(tools, instance, model),
      chatgpt: chatgptActor(instance.access),
    },
  });
  await registry.startAndWait();
  const client = createClient<Kobolds>(connection);
  const params = instance.access;
  const actor = client.kobold.getOrCreate(
    [instance.id, team.guild, team.channel],
    { params },
  );
  const login = client.chatgpt.getOrCreate([instance.id], { params });
  const ask = askKobold(
    actor,
    async () => !!apiKey || (await login.list()).length > 0,
  );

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
    console.info("kobold.ready", {
      instance: instance.id,
      rivet: local ? "local" : "cloud",
      billing: apiKey ? "api_key" : "chatgpt",
    });
  });
  await discord.login(botToken);
}

start().catch((error) => {
  console.error(
    error instanceof Error && /^(Missing [A-Z_]+$|KOBOLD_)/.test(error.message)
      ? error.message
      : "Kobold startup failed. Check the server environment and service connectivity.",
  );
  process.exit(1);
});
