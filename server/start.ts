import { readFile } from "node:fs/promises";
import { createRegistry } from "@earendil-works/pi-durable";
import { Client, Events, GatewayIntentBits } from "discord.js";
import { setup, type Registry } from "rivetkit";
import { createClient } from "rivetkit/client";
import { zagrajmyTools } from "../extensions/goblin-zagrajmy/src";
import { approvals, teamPost } from "./approvals";
import { discordTools, handleMention } from "./discord";
import { koboldActor, askKobold } from "./kobold";
import { chatgptActor, chatgptModel, loginKey } from "./chatgpt";
import {
  readAccessKey,
  readChannels,
  required,
  rivetConnection,
} from "./config";

const koboldId = "1586547614994927872";

type KoboldActor = ReturnType<typeof koboldActor>;

export type Kobolds = Registry<
  Record<`kobold-${string}`, KoboldActor> & {
    chatgpt: ReturnType<typeof chatgptActor>;
  }
>;

async function start() {
  const { env } = process;
  const access = readAccessKey(env);
  const connection = rivetConnection(env, process.argv);
  const local = process.argv.includes("--local");
  const channels = readChannels(
    await readFile(env.KOBOLD_CONFIG?.trim() || "kobold.json", "utf8"),
    env,
  );
  const botToken = required(env, "DISCORD_TOKEN");
  const apiKey = env.OPENAI_API_KEY?.trim();
  const model = apiKey
    ? { model: "openai/gpt-5-mini", apiKeys: { openai: apiKey } }
    : chatgptModel(access);
  const discord = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
  });

  // Each channel gets its own actor type, so one channel's tools and token are
  // never registered where another channel's conversation runs.
  const kobolds: Record<`kobold-${string}`, KoboldActor> = {};
  const offline = new Set<string>();
  const pending = new Map(
    channels.map((channel) => [
      channel.channel,
      approvals(channel, teamPost(discord, channel)),
    ]),
  );
  await Promise.all(
    channels.map(async (channel) => {
      const tools = createRegistry();
      tools.install(discordTools(discord, channel));
      try {
        const { confirm } = pending.get(channel.channel)!;
        tools.install(
          (await zagrajmyTools(channel.zagrajmy, confirm)).extension,
        );
      } catch {
        console.error("kobold.zagrajmy_unavailable", { instance: channel.id });
        offline.add(channel.id);
      }
      kobolds[`kobold-${channel.id}`] = koboldActor(
        tools,
        { name: channel.name, access },
        model,
      );
    }),
  );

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
    use: { ...kobolds, chatgpt: chatgptActor(access) },
  });
  await registry.startAndWait();
  const client = createClient<Kobolds>(connection);
  const login = client.chatgpt.getOrCreate(loginKey, { params: access });
  const teams = new Map(
    channels.map((channel) => {
      const actor = client[`kobold-${channel.id}`]!.getOrCreate(
        [channel.guild, channel.channel],
        { params: access },
      );
      const ask = askKobold(actor, async () => {
        if (offline.has(channel.id))
          return "I couldn't reach Zagrajmy when I started. Check this channel's token, then restart me.";
        if (!apiKey && !(await login.list()).length)
          return "ChatGPT isn't connected. Run aube run chatgpt:login.";
      });
      return [channel.channel, { channel, ask }];
    }),
  );

  discord.on(Events.MessageCreate, async (message) => {
    try {
      if (discord.user?.id !== koboldId) return;
      const team = teams.get(message.channelId);
      if (!team) return;
      const reply = await handleMention(
        team.channel,
        discord.user.id,
        message,
        team.ask,
      );
      if (reply) await message.reply(reply);
    } catch {
      console.error("kobold.request_failed", { messageId: message.id });
    }
  });
  discord.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (!interaction.isButton() || !interaction.inCachedGuild()) return;
      await pending.get(interaction.channelId)?.click(interaction);
    } catch {
      console.error("kobold.click_failed", { interactionId: interaction.id });
    }
  });
  discord.once(Events.ClientReady, (client) => {
    if (client.user.id !== koboldId) {
      console.error("Expected Kobold's Discord bot token");
      process.exit(1);
    }
    console.info("kobold.ready", {
      instances: channels.map((channel) => channel.id),
      offline: [...offline],
      rivet: local ? "local" : "cloud",
      billing: apiKey ? "api_key" : "chatgpt",
    });
  });
  await discord.login(botToken);
}

start().catch((error) => {
  const message = error instanceof Error ? error.message : "";
  console.error(
    /^(Missing [A-Z0-9_]+$|KOBOLD_)/.test(message)
      ? message
      : message.startsWith("ENOENT")
        ? "No Kobold config. Copy kobold.example.json to kobold.json or set KOBOLD_CONFIG."
        : "Kobold startup failed. Check the server environment and service connectivity.",
  );
  process.exit(1);
});
