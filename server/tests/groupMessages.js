// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { call, createGroup, find, history, id, send } from "./groupHelpers.js";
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
  waitForEvent,
} from "./helpers.js";

let alice, bob, carol, dave, aliceSocket, bobSocket, carolSocket, daveSocket;
let database, group;

const act = (account, method, message, path = "", body) =>
  call(account, method, `/${group.id}/messages/${message.id}${path}`, body);
const react = (account, message, emoji) =>
  act(account, "PUT", message, "/reaction", { emoji });
const write = async (socket, message) => {
  const { ok, message: sent } = await send(socket, group, message);
  assert.equal(ok, true);
  await wait(30); // Its event comes after the answer
  return sent;
};
const setReceipts = (account, readReceipts) =>
  request("/api/users/me", {
    method: "PATCH",
    token: account.token,
    body: { readReceipts },
  });
const read = async (socket, message) => {
  socket.received.length = 0;
  socket.emit("group-read", { groupId: group.id, messageId: message.id });
  await waitForEvent(socket, "group-read");
};
const clear = () => {
  for (const s of [aliceSocket, bobSocket, carolSocket, daveSocket]) {
    s.received.length = 0;
  }
};

before(async () => {
  await startServer();
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
  [alice, bob, carol, dave] = await Promise.all(
    ["alice", "bobby", "carol", "david"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  await befriend(alice, bob);
  await befriend(alice, carol);
  [aliceSocket, bobSocket, carolSocket, daveSocket] = await Promise.all(
    [alice, bob, carol, dave].map((account) => connect(account)),
  );
});
beforeEach(async () => {
  group = await createGroup(alice, [bob, carol]);
  await wait(50);
  clear();
});
after(async () => {
  await database?.close();
  await stopServer();
});

test("a reply shows the start of the message", async () => {
  const original = await write(aliceSocket, { content: "x".repeat(300) });
  clear();
  const reply = await write(bobSocket, { content: "ok", replyTo: original.id });
  const quote = {
    id: original.id,
    senderId: alice.user.id,
    senderName: "alice",
    type: "text",
    content: "x".repeat(200),
  };
  assert.deepEqual(reply.replyTo, quote);
  const live = await waitForEvent(carolSocket, "group-message");
  assert.deepEqual(live.replyTo, quote);
  assert.deepEqual((await history(carol, group))[1].replyTo, quote);
  assert.equal(events(carolSocket, "group-message").length, 1);

  const other = await createGroup(alice, [bob]);
  for (const replyTo of [
    original.id, // From another group
    randomBytes(12).toString("hex"),
    { $ne: 1 },
  ]) {
    const { ok, message } = await send(aliceSocket, other, { replyTo });
    assert.equal(ok, true);
    assert.equal(message.replyTo, undefined);
  }
});

test("the sender edits a message for everyone", async () => {
  const message = await write(aliceSocket, { content: "helo" });
  const reply = await write(bobSocket, { replyTo: message.id });
  clear();
  const edit = (account, content) =>
    act(account, "PATCH", message, "", { content });
  const { status, data } = await edit(alice, " hello ");
  assert.equal(status, 200);
  assert.equal(data.message.content, "hello");
  assert.equal(data.message.isEdited, true);
  const live = await waitForEvent(bobSocket, "group-message-changed");
  assert.equal(live.content, "hello");
  assert.equal(live.senderName, "alice");
  const [first, second] = await history(carol, group);
  assert.equal(first.isEdited, true);
  assert.equal(second.id, reply.id);
  assert.equal(second.replyTo.content, "hello");

  assert.equal((await edit(bob, "no")).status, 403);
  assert.equal((await edit(dave, "no")).status, 404);
  for (const content of ["", "  ", "x".repeat(1001), { $ne: 1 }, undefined]) {
    assert.equal((await edit(alice, content)).status, 400);
  }
  await database
    .collection("groupmessages")
    .updateOne(
      { _id: id(message.id) },
      { $set: { createdAt: new Date(Date.now() - 16 * 60 * 1000) } },
    );
  await database
    .collection("groups")
    .updateOne(
      { _id: id(group.id) },
      { $set: { "members.$[].joinedAt": new Date(0) } },
    );
  assert.equal((await edit(alice, "late")).status, 403);
  const gif = { type: "image", imageUrl: "https://example.com/a.jpg" };
  const picture = await write(aliceSocket, gif);
  const changed = await act(alice, "PATCH", picture, "", { content: "x" });
  assert.equal(changed.status, 403);
});

test("the sender deletes a message for everyone", async () => {
  const message = await write(aliceSocket, { content: "oops" });
  await react(bob, message, "👍");
  await write(aliceSocket, { content: "reply", replyTo: message.id });
  assert.equal((await find(bob, group)).unreadCount, 2);
  clear();
  assert.equal((await act(bob, "DELETE", message)).status, 403);
  assert.equal((await act(alice, "DELETE", message)).status, 200);
  assert.equal((await act(alice, "DELETE", message)).status, 200); // Again
  const live = await waitForEvent(carolSocket, "group-message-changed");
  assert.equal(live.isDeleted, true);
  assert.equal(live.content, "");
  assert.equal(events(carolSocket, "group-message-changed").length, 1);
  const [deleted, reply] = await history(bob, group);
  assert.equal(deleted.isDeleted, true);
  assert.equal(deleted.content, "");
  assert.equal(deleted.reactions, undefined);
  assert.deepEqual(reply.replyTo, { id: message.id, isDeleted: true });
  assert.equal((await find(bob, group)).unreadCount, 1);
  assert.equal((await react(bob, message, "👍")).status, 404);
  const edit = await act(alice, "PATCH", message, "", { content: "x" });
  assert.equal(edit.status, 404);
  const again = await write(bobSocket, { replyTo: message.id });
  assert.equal(again.replyTo, undefined);
});

test("deleting for oneself changes nothing for the others", async () => {
  const first = await write(aliceSocket, { content: "one", clientId: "c1" });
  const last = await write(aliceSocket, { content: "two" });
  clear();
  assert.equal((await act(bob, "DELETE", last, "/for-me")).status, 200);
  assert.equal((await act(bob, "DELETE", last, "/for-me")).status, 200);
  assert.deepEqual(await waitForEvent(bobSocket, "group-message-removed"), {
    groupId: group.id,
    messageId: last.id,
  });
  const contents = async (account) =>
    (await history(account, group)).map(({ content }) => content);
  assert.deepEqual(await contents(bob), ["one"]);
  assert.deepEqual(await contents(carol), ["one", "two"]);
  assert.ok(
    !JSON.stringify(await history(carol, group)).includes("deletedFor"),
  );
  const seen = await find(bob, group);
  assert.equal(seen.lastMessage.content, "one");
  assert.equal(seen.unreadCount, 1);
  assert.deepEqual(events(aliceSocket, "group-message-removed"), []);
  // The sender cannot find out
  const { data } = await act(alice, "GET", last, "/readers");
  assert.equal(data.others.length, 2);

  // Changes are not sent to them any more
  clear();
  await act(alice, "PATCH", last, "", { content: "three" });
  await waitForEvent(carolSocket, "group-message-changed");
  await wait(50);
  assert.deepEqual(events(bobSocket, "group-message-changed"), []);

  // A retry of a message deleted on another device
  await act(alice, "DELETE", first, "/for-me");
  const retry = await send(aliceSocket, group, { clientId: "c1" });
  assert.deepEqual(retry, { ok: true, message: null });
});

test("everyone has one reaction to a message", async () => {
  const message = await write(aliceSocket);
  clear();
  assert.equal((await react(bob, message, "👍")).status, 200);
  assert.equal((await react(carol, message, "👍")).status, 200);
  const { data } = await react(bob, message, "🎉");
  const emojis = ({ reactions }) =>
    Object.fromEntries(reactions.map((r) => [r.userId, r.emoji]));
  const expected = { [bob.user.id]: "🎉", [carol.user.id]: "👍" };
  assert.deepEqual(emojis(data.message), expected);
  assert.equal(data.message.senderId, alice.user.id);
  assert.equal(data.message.senderName, "alice");
  assert.deepEqual(emojis((await history(alice, group))[0]), expected);
  const live = events(aliceSocket, "group-message-reaction");
  assert.equal(live.length, 3);
  assert.equal(live[0].messageId, message.id);
  assert.equal(live[0].groupId, group.id);
  assert.equal(live[0].reaction.emoji, "👍");

  assert.equal((await act(bob, "DELETE", message, "/reaction")).status, 200);
  const [seen] = await history(carol, group);
  assert.equal(emojis(seen)[bob.user.id], null);
  for (const emoji of ["ab", "", undefined, { $ne: 1 }]) {
    assert.equal((await react(bob, message, emoji)).status, 400);
  }
  assert.equal((await react(dave, message, "👍")).status, 404);
  // Many at once
  await Promise.all([alice, bob, carol].map((a) => react(a, message, "🔥")));
  assert.deepEqual(
    new Set(Object.values(emojis((await history(bob, group))[0]))),
    new Set(["🔥"]),
  );
});

test("everyone agrees on the latest of several reactions at once", async () => {
  for (let round = 0; round < 5; round++) {
    const message = await write(aliceSocket);
    clear();
    const answers = await Promise.all(
      ["👍", "🎉", "🔥", "😀"].map((emoji) => react(bob, message, emoji)),
    );
    assert.ok(answers.every(({ status }) => status === 200));
    await wait(50);
    const live = events(carolSocket, "group-message-reaction");
    const times = live.map(({ reaction }) => reaction.at);
    assert.equal(new Set(times).size, live.length); // No two are equally new
    const latest = live.find(
      ({ reaction }) => reaction.at === times.toSorted().at(-1),
    );
    const stored = (await history(carol, group)).at(-1).reactions;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].emoji, latest.reaction.emoji);
  }
});

test("the sender sees who has read a message", async () => {
  const first = await write(aliceSocket, { content: "1" });
  await wait(5);
  const second = await write(aliceSocket, { content: "2" });
  const readers = async (message, account = alice) => {
    const { status, data } = await act(account, "GET", message, "/readers");
    assert.equal(status, 200);
    return data;
  };
  assert.deepEqual(await readers(first), {
    areReceiptsOff: false,
    readBy: [],
    others: [bob.user.id, carol.user.id],
  });
  await read(bobSocket, first);
  assert.deepEqual((await readers(first)).readBy, [bob.user.id]);
  assert.deepEqual((await readers(second)).readBy, []);
  await read(carolSocket, second);
  assert.deepEqual((await readers(first)).others, []);
  assert.deepEqual((await readers(second)).readBy, [carol.user.id]);

  assert.equal((await act(bob, "GET", first, "/readers")).status, 403);
  assert.equal((await act(dave, "GET", first, "/readers")).status, 404);
  for (const account of [alice, bob]) {
    const text = JSON.stringify(await find(account, group));
    assert.ok(!/readBy|lastRead/.test(text));
  }
});

test("senders are told when their messages are read, unless it is hidden", async () => {
  const told = (socket) => events(socket, "group-messages-read").length;
  const byAlice = await write(aliceSocket);
  clear();
  await read(bobSocket, byAlice);
  assert.deepEqual(await waitForEvent(aliceSocket, "group-messages-read"), {
    groupId: group.id, // Not who, or what: the app asks for that
  });
  assert.equal(told(bobSocket) + told(carolSocket) + told(daveSocket), 0);

  // Known already
  clear();
  bobSocket.emit("group-read", { groupId: group.id, messageId: byAlice.id });
  await wait(100);
  assert.equal(told(aliceSocket), 0);

  // Only whose messages were read now
  const byCarol = await write(carolSocket);
  clear();
  await read(bobSocket, byCarol);
  await waitForEvent(carolSocket, "group-messages-read");
  assert.equal(told(aliceSocket), 0);

  const hidden = await write(aliceSocket);
  await setReceipts(bob, false);
  clear();
  await read(bobSocket, hidden);
  await wait(100);
  assert.equal(told(aliceSocket), 0);
  await setReceipts(bob, true);
});

test("whether a read is shown is decided when it happens", async () => {
  const readers = async (message) =>
    (await act(alice, "GET", message, "/readers")).data.readBy;
  const block = (method) =>
    request(`/api/blocks/${alice.user.id}`, { method, token: bob.token });

  // Neither turning them on, nor opening it again, nor newer messages tell
  // anything about before
  const whileOff = await write(aliceSocket);
  await setReceipts(bob, false);
  await read(bobSocket, whileOff);
  assert.equal((await find(bob, group)).unreadCount, 0);
  await setReceipts(bob, true);
  bobSocket.emit("group-read", { groupId: group.id, messageId: whileOff.id });
  await wait(50);
  const shown = await write(aliceSocket);
  await read(bobSocket, shown);
  assert.deepEqual(await readers(whileOff), []);
  assert.deepEqual(await readers(shown), [bob.user.id]);

  // It works both ways
  await setReceipts(alice, false);
  assert.deepEqual((await act(alice, "GET", shown, "/readers")).data, {
    areReceiptsOff: true,
    readBy: [],
    others: [bob.user.id, carol.user.id],
  });
  const senderOff = await write(aliceSocket);
  await read(bobSocket, senderOff);
  await setReceipts(alice, true);
  assert.deepEqual(await readers(senderOff), []);

  // A block does not show itself by what was read before
  await block("PUT");
  assert.deepEqual(await readers(shown), [bob.user.id]);
  const whileBlocked = await write(aliceSocket);
  await read(bobSocket, whileBlocked);
  await block("DELETE");
  const last = await write(aliceSocket);
  await read(bobSocket, last);
  assert.deepEqual(await readers(whileBlocked), []);
  assert.deepEqual(await readers(last), [bob.user.id]);
});

test("reading tells each sender about their own messages only", async () => {
  await setReceipts(carol, false);
  const byAlice = await write(aliceSocket);
  const byCarol = await write(carolSocket);
  const byBob = await write(bobSocket);
  await read(bobSocket, byBob);
  await setReceipts(carol, true);
  const readBy = async (account, message) =>
    (await act(account, "GET", message, "/readers")).data.readBy;
  assert.deepEqual(await readBy(alice, byAlice), [bob.user.id]);
  assert.deepEqual(await readBy(carol, byCarol), []);
  assert.deepEqual(await readBy(bob, byBob), []);
});

test("someone who joined later is not among the readers", async () => {
  await call(alice, "DELETE", `/${group.id}/members/${carol.user.id}`);
  const message = await write(aliceSocket);
  await wait(5);
  await call(alice, "POST", `/${group.id}/members`, {
    memberIds: [carol.user.id],
  });
  const { data } = await act(alice, "GET", message, "/readers");
  assert.deepEqual(data.others, [bob.user.id]);
  clear();
  await react(bob, message, "👍");
  await act(alice, "PATCH", message, "", { content: "new text" });
  await waitForEvent(bobSocket, "group-message-changed");
  await wait(50);
  assert.deepEqual(events(carolSocket, "group-message-changed"), []);
  assert.deepEqual(events(carolSocket, "group-message-reaction"), []);
});
