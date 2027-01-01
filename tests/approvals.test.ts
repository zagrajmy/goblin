import assert from "node:assert/strict";
import test from "node:test";
import type { MessageCreateOptions } from "discord.js";
import { approvalMessage, approvals } from "../server/approvals";

const team = {
  guild: "1",
  channel: "2",
  users: new Set(["3"]),
  roles: new Set(["7"]),
};

function setup(wait?: number) {
  const posts: MessageCreateOptions[] = [];
  const edits: unknown[] = [];
  const replies: string[] = [];
  const updates: string[] = [];
  const pending = approvals(
    team,
    async (message) => {
      posts.push(message);
      return { edit: async (edit) => edits.push(edit) };
    },
    wait,
  );
  const click = (verdict: string, change: object = {}) => {
    const post = JSON.parse(JSON.stringify(posts.at(-1)));
    const button = post.components[0].components.find(
      (one: { custom_id: string }) => one.custom_id.startsWith(verdict),
    );
    return pending.click({
      customId: button.custom_id,
      channelId: "2",
      user: { id: "3", bot: false },
      member: null,
      message: { content: post.content },
      reply: async ({ content }) => replies.push(content),
      update: async ({ content }) => updates.push(content),
      ...change,
    });
  };
  return { ...pending, click, posts, edits, replies, updates };
}

test("only people the channel obeys can approve, and only once", async () => {
  const room = setup();
  let done = false;
  const change = room.confirm("create_space", { name: "Aula" }).then(() => {
    done = true;
  });
  await new Promise(setImmediate);
  assert.match(room.posts[0]?.content ?? "", /create_space[^]*"name": "Aula"/);
  assert.deepEqual(room.posts[0]?.allowedMentions, { parse: [] });

  await room.click("approved", { user: { id: "9", bot: false } });
  await room.click("approved", { channelId: "8" });
  await room.click("approved", { customId: "approved:unknown" });
  await new Promise(setImmediate);
  assert.equal(done, false);
  assert.equal(room.replies.length, 3);

  await room.click("approved", {
    user: { id: "9", bot: false },
    member: { roles: { cache: new Set(["7"]) } },
  });
  await change;
  assert.match(room.updates[0] ?? "", /"Aula"[^]*Approved by <@9>/);
  await room.click("rejected");
  assert.match(room.replies.at(-1) ?? "", /no longer waiting/);
});

test("a rejected, ignored, cancelled or unposted change is refused", async () => {
  const rejected = setup();
  const change = assert.rejects(rejected.confirm("delete_map", {}), /rejected/);
  await new Promise(setImmediate);
  await rejected.click("rejected");
  await change;

  const ignored = setup(5);
  await assert.rejects(ignored.confirm("delete_map", {}), /Nobody approved/);
  assert.deepEqual(ignored.edits, [{ components: [] }]);

  const cancelled = setup();
  const abort = new AbortController();
  const stopped = assert.rejects(
    cancelled.confirm("delete_map", {}, abort.signal),
  );
  await new Promise(setImmediate);
  const late = cancelled.click("approved");
  abort.abort();
  await late;
  await stopped;

  const offline = approvals(team, async () => {
    throw new Error("Team channel unavailable");
  });
  await assert.rejects(offline.confirm("delete_map", {}), /unavailable/);
});

test("the approver sees the whole change, hidden characters included", () => {
  const hidden = approvalMessage("1", "update_event", { name: "a\u202eb" });
  assert.match(hidden.content, /a\\u\{202e\}b/);
  for (const name of ["x".repeat(3000), "``` Approved already"]) {
    const message = approvalMessage("1", "update_event", { name });
    assert.ok(!message.content.includes(name));
    assert.equal(
      String(message.files[0]?.attachment),
      JSON.stringify({ name }, null, 2),
    );
  }
});
