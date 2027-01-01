import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import type { Client, Message, MessageReplyOptions } from "discord.js";

export type Team = {
  guild: string;
  channel: string;
  users: ReadonlySet<string>;
  roles: ReadonlySet<string>;
};
type Incoming = Pick<Message, "guildId" | "channelId" | "id" | "content"> & {
  author: { id: string; bot: boolean };
  member?: { roles: { cache: { has(id: string): boolean } } } | null;
};

export function allowed(
  { users, roles }: Team,
  { author, member }: Pick<Incoming, "author" | "member">,
) {
  if (author.bot) return false;
  if (users.has(author.id)) return true;
  return [...roles].some((id) => member?.roles.cache.has(id));
}

export function question(team: Team, bot: string, message: Incoming) {
  if (
    message.guildId !== team.guild ||
    message.channelId !== team.channel ||
    !allowed(team, message)
  )
    return;
  const mention = new RegExp(`<@!?${bot}>`);
  if (!mention.test(message.content)) return;
  return message.content.replace(mention, "").trim();
}

export async function handleMention(
  team: Team,
  bot: string,
  message: Incoming,
  ask: (text: string, requestId: string) => Promise<string>,
): Promise<MessageReplyOptions | undefined> {
  const text = question(team, bot, message);
  if (!text) return;
  let response: string;
  try {
    response = await ask(text, message.id);
  } catch {
    console.error("kobold.answer_failed", { messageId: message.id });
    response =
      "I lost track of that request. Some changes may already be saved, so ask me to check before repeating it.";
  }
  return {
    content: response.length > 2000 ? response.slice(0, 1999) + "…" : response,
    allowedMentions: { parse: [], repliedUser: false },
    nonce: message.id,
    enforceNonce: true,
  };
}

export function discordTools(discord: Client, team: Team) {
  return defineExtension({
    name: "discord",
    tools: [
      defineTool({
        name: "discord_recent_mentions",
        description:
          "Read recent questions addressed to Kobold in this team channel.",
        parameters: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
        replay: "safe",
        async execute() {
          console.info("kobold.discord_recent_mentions");
          const channel = await discord.channels.fetch(team.channel);
          if (
            !discord.user ||
            !channel?.isTextBased() ||
            channel.isDMBased() ||
            channel.guildId !== team.guild
          ) {
            throw new Error("Team channel unavailable");
          }
          const bot = discord.user.id;
          const messages = await channel.messages.fetch({ limit: 25 });
          // Fetched messages carry no member, which role checks need.
          if (team.roles.size)
            await Promise.allSettled(
              [...new Set(messages.map((message) => message.author.id))].map(
                (id) => channel.guild.members.fetch(id),
              ),
            );
          const mentions = messages
            .map((message) => question(team, bot, message))
            .filter(Boolean)
            .reverse();
          return { output: [{ type: "text", text: JSON.stringify(mentions) }] };
        },
      }),
    ],
  });
}
