// Run with: npm test
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import mongoose from "mongoose";
import {
  befriend,
  connect,
  events,
  getDatabaseUrl,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

let alice, bob, carol, fake, database;
const sockets = {};
const destroyed = [];

const send = async (from, to, message) => {
  const reply = await sockets[from.user.username]
    .timeout(3000)
    .emitWithAck("send-message", {
      recipientId: to.user.id,
      message: { type: "text", ...message },
    });
  assert.equal(reply.ok, true, reply.error);
  await wait(100);
  return reply.message;
};
const call = async (account, method, path, body) => {
  const options = { token: account?.token, method, body };
  const response = await request(`/api/messages/${path}`, options);
  await wait(100);
  return response.status;
};
const edit = (account, id, content) => call(account, "PATCH", id, { content });
const remove = (account, id) => call(account, "DELETE", id);
const removeForMe = (account, id) => call(account, "DELETE", `${id}/for-me`);
const history = async (account, partner) =>
  (
    await request(`/api/chat/${account.user.id}/${partner.user.id}`, {
      token: account.token,
    })
  ).json();
const find = async (account, partner, id) =>
  (await history(account, partner)).find((m) => m.id === id);
const conversation = async (account, partner) =>
  (
    await (
      await request(`/api/conversations/${account.user.id}`, {
        token: account.token,
      })
    ).json()
  ).find((c) => c._id === partner.user.id);
const setBlock = (account, partner, isBlocked) =>
  request(`/api/blocks/${partner.user.id}`, {
    token: account.token,
    method: isBlocked ? "PUT" : "DELETE",
  });
const changes = (account, event = "message-changed") =>
  events(sockets[account.user.username], event);

before(async () => {
  fake = http.createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray()).toString("latin1");
    destroyed.push(`${req.url} ${body}`);
    res.end(JSON.stringify({ result: "ok" }));
  });
  fake.listen(0, "127.0.0.1");
  await once(fake, "listening");
  await startServer({
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
    FAKE_CLOUDINARY_URL: `http://127.0.0.1:${fake.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeCloudinary.js", import.meta.url)}`,
  });
  [alice, bob, carol] = await Promise.all(
    ["alice", "bobby", "carol"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  await befriend(alice, bob, carol);
  for (const account of [alice, bob, carol]) {
    sockets[account.user.username] = await connect(account);
  }
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  fake?.close();
  await stopServer();
});
beforeEach(() =>
  Object.values(sockets).forEach((s) => (s.received.length = 0)),
);

test("both see an edited message", async () => {
  const { id } = await send(alice, bob, { content: "helo" });
  assert.equal(await edit(alice, id, " hello "), 200);
  for (const account of [alice, bob]) {
    const [event] = changes(account);
    assert.equal(event.id, id);
    assert.equal(event.content, "hello");
    assert.equal(event.isEdited, true);
  }
  assert.equal(changes(bob)[0].status, undefined, "only for the sender");
  const seen = await find(bob, alice, id);
  assert.equal(seen.content, "hello");
  assert.equal(seen.isEdited, true);
  assert.equal((await conversation(bob, alice)).lastMessage.content, "hello");
  assert.equal(changes(carol).length, 0);
});

test("only the sender can edit, only text, and only for 15 minutes", async () => {
  const { id } = await send(alice, bob, { content: "mine" });
  assert.equal(await edit(null, id, "x"), 401);
  assert.equal(await edit(bob, id, "x"), 403);
  assert.equal(await edit(carol, id, "x"), 404);
  assert.equal(await edit(alice, "nonsense", "x"), 404);
  assert.equal(await edit(alice, id, "  "), 400);
  assert.equal(await edit(alice, id, "x".repeat(1001)), 400);
  assert.equal(await edit(alice, id, { $ne: 1 }), 400);
  const photo = await send(alice, bob, {
    type: "image",
    content: "Photo",
    imageUrl: "https://example.com/x.jpg",
  });
  assert.equal(await edit(alice, photo.id, "x"), 403);
  await database
    .collection("messages")
    .updateOne(
      { _id: new mongoose.Types.ObjectId(id) },
      { $set: { createdAt: new Date(Date.now() - 16 * 60 * 1000) } },
    );
  assert.equal(await edit(alice, id, "x"), 403);
  assert.equal((await find(bob, alice, id)).content, "mine");
});

test("a message deleted for everyone leaves nothing behind", async () => {
  const { id } = await send(alice, bob, { content: "secret" });
  assert.equal(await remove(bob, id), 403);
  assert.equal(await remove(carol, id), 404);
  const unread = (await conversation(bob, alice)).unreadCount;
  assert.equal(await remove(alice, id), 200);

  for (const account of [alice, bob]) {
    assert.equal(changes(account)[0].isDeleted, true);
    assert.equal(changes(account)[0].content, "");
  }
  const seen = await find(bob, alice, id);
  assert.equal(seen.isDeleted, true);
  assert.equal(seen.content, "");
  const { lastMessage, unreadCount } = await conversation(bob, alice);
  assert.equal(lastMessage.isDeleted, true);
  assert.equal(unreadCount, unread - 1);
  const stored = await database
    .collection("messages")
    .findOne({ _id: new mongoose.Types.ObjectId(id) });
  assert.ok(!JSON.stringify(stored).includes("secret"));
  assert.equal(await edit(alice, id, "back"), 404);
  assert.equal(await remove(alice, id), 200, "already done in another tab");
});

test("only the sender's own files are deleted with a message", async () => {
  const address = (user, file) =>
    `https://res.cloudinary.com/test/image/upload/v1/voiceconnect/${user}/${file}`;
  const photo = (imageUrl) => ({ type: "image", content: "Photo", imageUrl });
  destroyed.length = 0;
  for (const url of [
    address(`chat/${bob.user.id}`, "bobs.jpg"),
    address("avatars", "face.jpg"),
    address(`chat/${alice.user.id}/../${bob.user.id}`, "bobs.jpg"),
  ]) {
    assert.equal(
      await remove(alice, (await send(alice, bob, photo(url))).id),
      200,
    );
  }
  assert.deepEqual(destroyed, []);
  const own = await send(
    alice,
    bob,
    photo(address(`chat/${alice.user.id}`, "own_1.jpg")),
  );
  assert.equal(await remove(alice, own.id), 200);
  assert.equal(destroyed.length, 1);
  assert.ok(destroyed[0].startsWith("/v1_1/test/image/destroy"));
  assert.ok(destroyed[0].includes("own_1"));
  assert.equal((await find(bob, alice, own.id)).attachment?.url, undefined);
});

test("deleting for oneself does not change it for the other", async () => {
  const { id } = await send(alice, bob, { content: "keep" });
  const before = await find(alice, bob, id);
  assert.equal(await removeForMe(carol, id), 404);
  assert.equal(await removeForMe(bob, id), 200);
  assert.deepEqual(changes(bob, "message-removed"), [
    { messageId: id, conversationId: alice.user.id },
  ]);
  assert.equal(changes(alice, "message-removed").length, 0);
  assert.equal(await find(bob, alice, id), undefined);
  assert.deepEqual(await find(alice, bob, id), before);
  // Later changes do not bring it back
  sockets.bobby.received.length = 0;
  assert.equal(await edit(alice, id, "changed"), 200);
  assert.equal(changes(bob).length, 0);
  assert.equal(await find(bob, alice, id), undefined);
});

test("the sender cannot tell from the ticks", async () => {
  const sent = [];
  for (const content of ["r1", "r2", "r3"]) {
    sent.push((await send(alice, bob, { content })).id);
  }
  assert.equal(await removeForMe(bob, sent[1]), 200);
  assert.equal(await removeForMe(bob, sent[1]), 200, "already done");
  sockets.bobby.emit("mark-messages-read", { senderId: alice.user.id });
  await wait(300);
  const messages = await history(alice, bob);
  const statuses = sent.map((id) => messages.find((m) => m.id === id).status);
  assert.deepEqual(statuses, ["read", "read", "read"]);
});

test("a retry does not bring back a deleted message", async () => {
  const message = { content: "gone", clientId: "gone" };
  const { id } = await send(alice, bob, message);
  assert.equal(await removeForMe(alice, id), 200);
  assert.equal(await send(alice, bob, message), null);
});

test("a hidden edit keeps the earlier one", async () => {
  const { id } = await send(alice, bob, { content: "one" });
  await edit(alice, id, "two");
  const { editedAt } = await find(bob, alice, id);
  await setBlock(bob, alice, true);
  await edit(alice, id, "three");
  await setBlock(bob, alice, false);
  const seen = await find(bob, alice, id);
  assert.equal(seen.content, "two");
  assert.equal(seen.isEdited, true);
  assert.equal(seen.editedAt, editedAt);
});

test("a reply shows the message it refers to", async () => {
  const first = await send(alice, bob, { content: "lunch?" });
  const reply = await send(bob, alice, { content: "yes", replyTo: first.id });
  const quote = {
    id: first.id,
    senderId: alice.user.id,
    type: "text",
    content: "lunch?",
  };
  assert.deepEqual(reply.replyTo, quote);
  assert.deepEqual(events(sockets.alice, "message").at(-1).replyTo, quote);
  assert.deepEqual((await find(alice, bob, reply.id)).replyTo, quote);

  await edit(alice, first.id, "dinner?");
  assert.equal((await find(bob, alice, reply.id)).replyTo.content, "dinner?");
  await remove(alice, first.id);
  assert.deepEqual((await find(bob, alice, reply.id)).replyTo, {
    id: first.id,
    isDeleted: true,
  });
});

test("a reply cannot quote a message from another chat", async () => {
  const secret = await send(alice, carol, { content: "about bob" });
  for (const replyTo of [secret.id, "nonsense", { $ne: null }]) {
    const reply = await send(bob, alice, { content: "hm", replyTo });
    assert.equal(reply.replyTo, undefined);
  }
});

test("nothing from a blocked person arrives, and they cannot tell", async () => {
  const old = await send(alice, bob, { content: "friendly" });
  await setBlock(bob, alice, true);
  const hidden = await send(alice, bob, { content: "while blocked" });
  Object.values(sockets).forEach((s) => (s.received.length = 0));

  assert.equal(await edit(alice, old.id, "nasty"), 200);
  assert.equal(await edit(alice, old.id, "nastier"), 200);
  assert.equal(await edit(alice, hidden.id, "nasty too"), 200);
  assert.equal(changes(alice).length, 3);
  assert.equal(changes(bob).length, 0);
  assert.equal(await edit(bob, hidden.id, "x"), 404, "does not exist for bob");

  const own = await find(alice, bob, old.id);
  assert.equal(own.content, "nastier");
  assert.equal(own.isEdited, true);
  const seen = await find(bob, alice, old.id);
  assert.equal(seen.content, "friendly");
  assert.equal(seen.isEdited, false);
  assert.equal(seen.editedAt, undefined);
  const { lastMessage } = await conversation(bob, alice);
  assert.equal(lastMessage.content, "friendly");
  for (const data of [
    await history(alice, bob),
    await history(bob, alice),
    changes(alice),
    await conversation(alice, bob),
    { lastMessage },
  ]) {
    assert.ok(!/hiddenFor|deletedFor|ForRecipient/.test(JSON.stringify(data)));
  }

  // Also after unblocking, and in replies
  await setBlock(bob, alice, false);
  const reply = await send(alice, bob, { content: "so?", replyTo: old.id });
  assert.equal(reply.replyTo.content, "nastier");
  assert.equal((await find(bob, alice, reply.id)).replyTo.content, "friendly");
  const second = await send(alice, bob, { content: "?", replyTo: hidden.id });
  assert.deepEqual(events(sockets.bobby, "message").at(-1).replyTo, {
    id: hidden.id,
    isDeleted: true,
  });
  assert.equal(second.replyTo.content, "nasty too");

  // Someone the user blocked cannot be written to
  await setBlock(alice, bob, true);
  assert.equal(await edit(alice, old.id, "again"), 403);
  await setBlock(alice, bob, false);
  assert.equal(await edit(alice, old.id, "sorry"), 200);
  assert.equal((await find(bob, alice, old.id)).content, "sorry");
});
