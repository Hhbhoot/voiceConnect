// Run with: npm test
// Reactions to messages, and GIFs
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  befriend,
  connect,
  events,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

let alice, bob, carol;
const sockets = {};

const emitMessage = (from, to, message) =>
  sockets[from.user.username].timeout(3000).emitWithAck("send-message", {
    recipientId: to.user.id,
    message: { type: "text", ...message },
  });
const send = async (from, to, message) => {
  const reply = await emitMessage(from, to, message);
  assert.equal(reply.ok, true, reply.error);
  await wait(100);
  return reply.message;
};
const change = async (account, id, emoji) => {
  const response = await request(`/api/messages/${id}/reaction`, {
    token: account?.token,
    method: emoji === null ? "DELETE" : "PUT",
    body: emoji === null ? undefined : { emoji },
  });
  await wait(100);
  return response;
};
const react = async (account, id, emoji) =>
  (await change(account, id, emoji)).status;
const find = async (account, partner, id) => {
  const response = await request(
    `/api/chat/${account.user.id}/${partner.user.id}`,
    { token: account.token },
  );
  return (await response.json()).find((m) => m.id === id);
};
// { username: emoji } as `account` sees them
const seen = async (account, partner, id) => {
  const names = { [alice.user.id]: "alice", [bob.user.id]: "bobby" };
  const { reactions } = await find(account, partner, id);
  return Object.fromEntries(
    (reactions ?? [])
      .filter((r) => r.emoji)
      .map((r) => [names[r.userId], r.emoji]),
  );
};
const setBlock = (account, partner, isBlocked) =>
  request(`/api/blocks/${partner.user.id}`, {
    token: account.token,
    method: isBlocked ? "PUT" : "DELETE",
  });
const news = (account) =>
  events(sockets[account.user.username], "message-reaction");

before(async () => {
  await startServer();
  [alice, bob, carol] = await Promise.all(
    ["alice", "bobby", "carol"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  await befriend(alice, bob, carol);
  for (const account of [alice, bob, carol]) {
    sockets[account.user.username] = await connect(account);
  }
});
after(stopServer);
beforeEach(() =>
  Object.values(sockets).forEach((s) => (s.received.length = 0)),
);

test("both see a reaction, a change of it, and that it is taken back", async () => {
  const { id } = await send(alice, bob, { content: "hi" });
  const response = await change(bob, id, "👍");
  assert.equal(response.status, 200);
  const { message } = await response.json();
  assert.equal(message.reactions[0].emoji, "👍");
  for (const account of [alice, bob]) {
    const [{ messageId, reaction }] = news(account);
    assert.equal(messageId, id);
    assert.equal(reaction.userId, bob.user.id);
    assert.equal(reaction.emoji, "👍");
  }
  assert.equal(news(carol).length, 0);

  await react(alice, id, "❤️");
  await react(bob, id, "👨‍👩‍👧‍👦");
  const both = { alice: "❤️", bobby: "👨‍👩‍👧‍👦" };
  assert.deepEqual(await seen(alice, bob, id), both);
  assert.deepEqual(await seen(bob, alice, id), both);
  const times = news(alice)
    .filter(({ reaction }) => reaction.userId === bob.user.id)
    .map(({ reaction }) => reaction.at);
  assert.ok(times[1] > times[0]);

  assert.equal(await react(bob, id, null), 200);
  assert.equal(await react(bob, id, null), 200, "already done");
  assert.equal(news(alice).at(-1).reaction.emoji, null);
  assert.equal(news(alice).length, 4);
  assert.deepEqual(await seen(alice, bob, id), { alice: "❤️" });
});

test("two reactions at the same time are both kept", async () => {
  const { id } = await send(alice, bob, { content: "race" });
  await Promise.all([react(alice, id, "😂"), react(bob, id, "🙏")]);
  assert.deepEqual(await seen(bob, alice, id), { alice: "😂", bobby: "🙏" });
});

test("only the two of them can react, and only with one emoji", async () => {
  const { id } = await send(alice, bob, { content: "ours" });
  assert.equal(await react(null, id, "👍"), 401);
  assert.equal(await react(carol, id, "👍"), 404);
  assert.equal(await react(bob, "nonsense", "👍"), 404);
  for (const emoji of ["x", "", "👍👍", "👍 hi", "1", { $ne: 1 }, undefined]) {
    assert.equal(await react(bob, id, emoji), 400, JSON.stringify(emoji));
  }
  for (const emoji of ["🇮🇳", "👍🏽", "❤️", "⚽"]) {
    assert.equal(await react(bob, id, emoji), 200, emoji);
  }
});

test("a deleted message has no reactions", async () => {
  const { id } = await send(alice, bob, { content: "oops" });
  await react(bob, id, "😮");
  await request(`/api/messages/${id}`, {
    token: alice.token,
    method: "DELETE",
  });
  assert.equal((await find(bob, alice, id)).reactions, undefined);
  assert.equal(await react(bob, id, "👍"), 404);
});

test("an edit keeps the reactions", async () => {
  const { id } = await send(alice, bob, { content: "one" });
  await react(bob, id, "👍");
  await request(`/api/messages/${id}`, {
    token: alice.token,
    method: "PATCH",
    body: { content: "two" },
  });
  const [changed] = events(sockets.alice, "message-changed");
  assert.equal(changed.reactions[0].emoji, "👍");
  assert.deepEqual(await seen(bob, alice, id), { bobby: "👍" });
});

test("reactions of a blocked person stay unseen, and they cannot tell", async () => {
  const { id } = await send(alice, bob, { content: "before" });
  await react(alice, id, "👍");
  await setBlock(bob, alice, true);
  const hidden = await send(alice, bob, { content: "while blocked" });
  Object.values(sockets).forEach((s) => (s.received.length = 0));

  assert.equal(await react(alice, id, "💩"), 200);
  assert.equal(await react(alice, id, "🖕"), 200);
  assert.equal(await react(alice, hidden.id, "👍"), 200);
  assert.equal(news(alice).length, 3);
  assert.equal(news(bob).length, 0);
  assert.deepEqual(await seen(alice, bob, id), { alice: "🖕" });
  assert.deepEqual(await seen(bob, alice, id), { alice: "👍" });
  assert.equal(await react(bob, id, "👍"), 403, "blocked by themselves");
  for (const [a, b] of [
    [alice, bob],
    [bob, alice],
  ]) {
    const data = JSON.stringify(await find(a, b, id));
    assert.ok(!/hidden|shown/.test(data));
  }
  const conversations = await (
    await request(`/api/conversations/${bob.user.id}`, { token: bob.token })
  ).text();
  assert.ok(!conversations.includes("🖕"));

  // Also after unblocking, until there is a new one
  await setBlock(bob, alice, false);
  assert.deepEqual(await seen(bob, alice, id), { alice: "👍" });
  assert.equal(await react(alice, id, "🖕"), 200);
  assert.deepEqual(await seen(bob, alice, id), { alice: "🖕" });
});

test("a GIF arrives with its size", async () => {
  const gif = {
    type: "gif",
    content: "GIF",
    gifUrl: "https://static.klipy.com/ii/abc/14/af/x.webp",
    width: 498,
    height: 280,
  };
  const { id } = await send(alice, bob, gif);
  const [event] = events(sockets.bobby, "message");
  assert.equal(event.gifUrl, gif.gifUrl);
  assert.equal(event.width, 498);
  const { attachment } = await find(bob, alice, id);
  assert.equal(attachment.url, gif.gifUrl);
  assert.equal(attachment.height, 280);
});

test("only GIFs of the GIF service are accepted", async () => {
  for (const gifUrl of [
    undefined,
    "nonsense",
    "javascript:alert(1)",
    "http://static.klipy.com/x.webp",
    "https://example.com/x.webp",
    "https://static.klipy.com.example.com/x.webp",
    "https://example.com/static.klipy.com/x.webp",
    "https://static.klipy.com@example.com/x.webp",
    { $ne: 1 },
  ]) {
    const message = { type: "gif", content: "GIF", gifUrl };
    const reply = await emitMessage(alice, bob, message);
    assert.equal(reply.ok, false, JSON.stringify(gifUrl));
    assert.ok(!reply.retry);
  }
  assert.equal(events(sockets.bobby, "message").length, 0);
});
