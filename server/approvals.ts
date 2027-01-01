import { randomUUID } from "node:crypto";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ButtonInteraction,
  type Client,
  type MessageCreateOptions,
} from "discord.js";
import { allowed, type Team } from "./discord";

const patience = 10 * 60_000;

type Answer = "approved" | "rejected" | "expired" | "cancelled";
type Click = Pick<ButtonInteraction, "customId" | "channelId"> & {
  user: { id: string; bot: boolean };
  message: { content: string };
  member: Parameters<typeof allowed>[1]["member"];
  reply(options: { content: string; flags: "Ephemeral" }): Promise<unknown>;
  update(options: {
    content: string;
    components: [];
    allowedMentions: { parse: [] };
  }): Promise<unknown>;
};
type Post = (
  message: MessageCreateOptions,
) => Promise<{ edit(message: { components: [] }): Promise<unknown> }>;

// Escapes characters that render as nothing or reorder the text around them.
function visible(args: Record<string, unknown>) {
  return JSON.stringify(args, null, 2).replace(
    /[\p{Cf}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`,
  );
}

export function approvalMessage(
  id: string,
  tool: string,
  args: Record<string, unknown>,
) {
  const details = visible(args);
  const inline = details.length <= 1500 && !details.includes("```");
  return {
    content: inline
      ? `Approve \`${tool}\`?\n\`\`\`json\n${details}\n\`\`\``
      : `Approve \`${tool}\`? Read the attached file first.`,
    files: inline
      ? []
      : [new AttachmentBuilder(Buffer.from(details), { name: `${tool}.json` })],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`approved:${id}`)
          .setLabel("Approve")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`rejected:${id}`)
          .setLabel("Reject")
          .setStyle(ButtonStyle.Secondary),
      ),
    ],
    allowedMentions: { parse: [] },
  } satisfies MessageCreateOptions;
}

export function teamPost(discord: Client, team: Team): Post {
  return async (message) => {
    const channel = await discord.channels.fetch(team.channel);
    if (
      !channel?.isSendable() ||
      channel.isDMBased() ||
      channel.guildId !== team.guild
    )
      throw new Error("Team channel unavailable");
    return channel.send(message);
  };
}

/** Holds each change until someone this channel obeys clicks a button. */
export function approvals(team: Team, post: Post, wait = patience) {
  const waiting = new Map<string, (answer: Answer) => void>();

  async function confirm(
    tool: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) {
    const id = randomUUID();
    const answer = Promise.withResolvers<Answer>();
    waiting.set(id, answer.resolve);
    let timer: NodeJS.Timeout | undefined;
    const cancel = () => answer.resolve("cancelled");
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      signal?.throwIfAborted();
      const message = await post(approvalMessage(id, tool, args));
      timer = setTimeout(() => answer.resolve("expired"), wait);
      const result = await answer.promise;
      console.info("kobold.approval", { tool, result });
      if (result === "expired" || result === "cancelled")
        await message.edit({ components: [] }).catch(() => undefined);
      signal?.throwIfAborted();
      if (result !== "approved")
        throw new Error(
          result === "rejected"
            ? `Someone rejected ${tool}. Nothing changed. Don't try it again unless asked.`
            : `Nobody approved ${tool} in time. Nothing changed.`,
        );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      waiting.delete(id);
    }
  }

  async function click(interaction: Click) {
    const { user, member, customId, channelId, message } = interaction;
    if (channelId !== team.channel || !allowed(team, { author: user, member }))
      return interaction.reply({
        content: "You can't approve Kobold's changes here.",
        flags: "Ephemeral",
      });
    const [verdict, id = ""] = customId.split(":");
    const resolve = waiting.get(id);
    if (!resolve || (verdict !== "approved" && verdict !== "rejected"))
      return interaction.reply({
        content: "This request is no longer waiting. Ask Kobold again.",
        flags: "Ephemeral",
      });
    waiting.delete(id);
    resolve(verdict);
    console.info("kobold.approval_click", { verdict, userId: user.id });
    return interaction.update({
      content: `${message.content}\n${verdict === "approved" ? "Approved" : "Rejected"} by <@${user.id}>.`,
      components: [],
      allowedMentions: { parse: [] },
    });
  }

  return { confirm, click };
}
