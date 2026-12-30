// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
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
  waitForEvent,
} from "./helpers.js";

let alice, bob, carol, dave, aliceSocket, bobSocket, carolSocket, daveSocket;
let database;

const create = (account, people, body) =>
  request("/api/groups", {
    token: account.token,
    body: {
      name: "Weekend",
      memberIds: people.map(({ user }) => user.id),
      ...body,
    },
  });
const createGroup = async (...args) => {
  const response = await create(...args);
  assert.equal(response.status, 201);
  return response.json();
};
const send = (socket, group, message) =>
  socket.timeout(3000).emitWithAck("send-group-message", {
    groupId: group.id,
    message: { type: "text", content: "hi", ...message },
  });
const getJson = async (account, path) => {
  const response = await request(path, { token: account.token });
  assert.equal(response.status, 200);
  return response.json();
};
const groupsOf = (account) => getJson(account, "/api/groups");
const history = (account, group, query = "") =>
  getJson(account, `/api/groups/${group.id}/messages${query}`);
const find = async (account, group) =>
  (await groupsOf(account)).find(({ id }) => id === group.id);
const id = (value) => new mongoose.Types.ObjectId(value);

before(async () => {
  await startServer();
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
  [alice, bob, carol, dave] = await Promise.all(
    ["alice", "bobby", "carol", "david"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  // Bob and Carol do not know each other, and nobody knows Dave
  await befriend(alice, bob);
  await befriend(alice, carol);
  [aliceSocket, bobSocket, carolSocket, daveSocket] = await Promise.all(
    [alice, bob, carol, dave].map((account) => connect(account)),
  );
});
beforeEach(() => {
  for (const s of [aliceSocket, bobSocket, carolSocket, daveSocket]) {
    s.received.length = 0;
  }
});
after(async () => {
  await database?.close();
  await stopServer();
});

test("a group can be created with contacts, who are told", async () => {
  const group = await createGroup(alice, [bob, carol], { name: "  Trip  " });
  assert.equal(group.name, "Trip");
  assert.equal(group.createdBy, alice.user.id);
  assert.equal(group.unreadCount, 0);
  assert.deepEqual(
    group.members.map(({ username, isAdmin }) => [username, isAdmin]),
    [
      ["alice", true],
      ["bobby", false],
      ["carol", false],
    ],
  );
  assert.deepEqual(Object.keys(group.members[0]).sort(), [
    "avatar",
    "id",
    "isAdmin",
    "username",
  ]);

  const added = { id: group.id, name: "Trip", by: "alice" };
  assert.deepEqual(await waitForEvent(bobSocket, "groups-changed"), { added });
  assert.deepEqual(await waitForEvent(aliceSocket, "groups-changed"), {});
  assert.deepEqual(events(daveSocket, "groups-changed"), []);
  assert.deepEqual(await find(bob, group), group);
  assert.equal(await find(dave, group), undefined);
});

test("names and members are checked", async () => {
  const cases = [
    [{ name: "   " }, 400],
    [{ name: "x".repeat(51) }, 400],
    [{ name: "😀".repeat(26) }, 400],
    [{ name: { $ne: 1 } }, 400],
    [{ memberIds: [] }, 400],
    [{ memberIds: "all" }, 400],
    [{ memberIds: ["nobody"] }, 400],
    [{ memberIds: [{ $ne: null }] }, 400],
    [{ memberIds: [alice.user.id] }, 400],
    [{ memberIds: Array(50).fill(bob.user.id) }, 400],
    [{ memberIds: [bob.user.id, dave.user.id] }, 403],
    [{ memberIds: [randomBytes(12).toString("hex")] }, 403],
  ];
  const count = (await groupsOf(alice)).length;
  for (const [body, status] of cases) {
    const response = await create(alice, [bob], body);
    assert.equal(response.status, status, JSON.stringify(body));
  }
  assert.equal((await groupsOf(alice)).length, count);
  assert.equal((await request("/api/groups")).status, 401);
});

test("creating a group again after a lost answer gives the same group", async () => {
  const options = { clientId: "create-once" };
  const [first, second] = await Promise.all([
    create(alice, [bob], options).then((r) => r.json()),
    create(alice, [bob], options).then((r) => r.json()),
  ]);
  assert.equal(first.id, second.id);
  const third = await create(alice, [bob], options);
  assert.equal(third.status, 200);
  assert.equal((await third.json()).id, first.id);
  assert.equal(events(bobSocket, "groups-changed").length, 1);
});

test("nobody can add someone who blocked them, or whom they blocked", async () => {
  const [erin, frank] = await Promise.all(
    ["erin1", "frank"].map(async (name) => (await signUp(name)).json()),
  );
  await befriend(erin, frank);
  await request(`/api/blocks/${frank.user.id}`, {
    method: "PUT",
    token: erin.token,
  });
  const answers = await Promise.all([
    create(erin, [frank]).then((r) => r.json()),
    create(frank, [erin]).then((r) => r.json()),
  ]);
  assert.equal(answers[0].error, answers[1].error);
  assert.deepEqual(answers[1].refused, [erin.user.id]);
  assert.deepEqual(await groupsOf(erin), []);
});

test("messages reach all members, also people who are not contacts", async () => {
  const group = await createGroup(alice, [bob, carol]);
  const reply = await send(bobSocket, group, { clientId: "b1" });
  assert.equal(reply.ok, true);
  assert.equal(reply.message.clientId, "b1");
  assert.equal(reply.message.senderName, "bobby");
  await wait(150);
  for (const socket of [aliceSocket, bobSocket, carolSocket]) {
    assert.deepEqual(events(socket, "group-message"), [reply.message]);
    // Apps from before there were groups would take it for a private message
    assert.deepEqual(events(socket, "message"), []);
  }
  assert.deepEqual(events(daveSocket, "group-message"), []);
  assert.deepEqual(await history(carol, group), [reply.message]);
  assert.deepEqual((await find(carol, group)).lastMessage, reply.message);
  const conversations = await getJson(
    carol,
    `/api/conversations/${carol.user.id}`,
  );
  assert.deepEqual(conversations, []);
});

test("a retry does not send a message twice", async () => {
  const group = await createGroup(alice, [bob]);
  const [first, second] = await Promise.all([
    send(aliceSocket, group, { clientId: "retry" }),
    send(aliceSocket, group, { clientId: "retry" }),
  ]);
  assert.equal(first.message.id, second.message.id);
  await wait(150);
  assert.equal(events(bobSocket, "group-message").length, 1);
});

test("the id of a message in another group is not taken for a retry", async () => {
  const first = await createGroup(alice, [bob]);
  const second = await createGroup(bob, [alice]);
  await send(aliceSocket, first, { clientId: "same" });
  const reply = await send(aliceSocket, second, { clientId: "same" });
  assert.equal(reply.ok, false);
  assert.equal(reply.retry, undefined);
  // Without an id, nothing is a retry
  for (let i = 0; i < 2; i++) {
    const { ok } = await send(aliceSocket, second, { clientId: "" });
    assert.equal(ok, true);
  }
  assert.equal((await history(bob, second)).length, 2);
});

test("messages of the same millisecond are not all read at once", async () => {
  const group = await createGroup(bob, [alice]);
  for (const content of ["1", "2", "3"]) {
    await send(aliceSocket, group, { content });
  }
  await database
    .collection("groupmessages")
    .updateMany({ group: id(group.id) }, { $set: { createdAt: new Date() } });
  const messages = await history(bob, group);
  for (const [index, left] of [2, 1, 0].entries()) {
    bobSocket.emit("group-read", {
      groupId: group.id,
      messageId: messages[index].id,
    });
    await wait(100);
    assert.equal((await find(bob, group)).unreadCount, left);
  }
});

test("photos, voice messages and GIFs", async () => {
  const group = await createGroup(alice, [bob]);
  const photo = {
    type: "image",
    imageUrl: "https://x.test/a.jpg",
    caption: "c",
  };
  const voice = {
    type: "voice",
    audioUrl: "https://x.test/a.webm",
    duration: 3,
  };
  const gif = {
    type: "gif",
    gifUrl: "https://static.klipy.com/a.gif",
    width: 10,
    height: 20,
  };
  for (const message of [photo, voice, gif]) {
    const { ok, message: saved } = await send(aliceSocket, group, message);
    assert.equal(ok, true);
    assert.deepEqual({ ...saved, ...message }, saved);
  }
  const bad = await send(aliceSocket, group, {
    type: "gif",
    gifUrl: "https://evil.test/a.gif",
  });
  assert.equal(bad.ok, false);
});

test("wrong messages are refused", async () => {
  const group = await createGroup(alice, [bob]);
  for (const [groupId, message] of [
    [group.id, undefined],
    [{ $ne: null }, { content: "x" }],
    [group.id, { content: "   " }],
    [group.id, { content: "x".repeat(1001) }],
    [group.id, { content: "x", type: "system" }],
    [group.id, { content: "x", type: "image", imageUrl: { toString: 1 } }],
    [
      group.id,
      { content: "x", type: "image", imageUrl: "u", caption: "c".repeat(1001) },
    ],
    [group.id, { content: "x", senderId: bob.user.id }],
  ]) {
    const reply = await aliceSocket
      .timeout(3000)
      .emitWithAck("send-group-message", { groupId, message });
    assert.equal(reply.ok, false);
    assert.equal(reply.retry, undefined);
  }
  assert.deepEqual(await history(alice, group), []);
});

test("others cannot read, write or mark as read", async () => {
  const group = await createGroup(alice, [bob]);
  const { message } = await send(aliceSocket, group);
  const reply = await send(daveSocket, group);
  assert.deepEqual(reply, { ok: false, error: "You are not in this group" });
  for (const groupId of [
    group.id,
    "nothing",
    randomBytes(12).toString("hex"),
  ]) {
    const response = await request(`/api/groups/${groupId}/messages`, {
      token: dave.token,
    });
    assert.equal(response.status, 404);
  }
  daveSocket.emit("group-read", { groupId: group.id, messageId: message.id });
  daveSocket.emit("group-read");
  daveSocket.emit("group-read", { groupId: { $ne: 1 }, messageId: 1 });
  await wait(150);
  assert.deepEqual(events(daveSocket, "group-read"), []);
  assert.equal((await find(bob, group)).unreadCount, 1);
});

test("unread messages are counted per member, up to what they have seen", async () => {
  const group = await createGroup(alice, [bob, carol]);
  const sent = [];
  for (const content of ["1", "2", "3"]) {
    sent.push((await send(aliceSocket, group, { content })).message);
    await wait(5);
  }
  assert.equal((await find(alice, group)).unreadCount, 0);
  assert.equal((await find(bob, group)).unreadCount, 3);

  const read = (index) =>
    bobSocket.emit("group-read", {
      groupId: group.id,
      messageId: sent[index].id,
    });
  read(1);
  assert.deepEqual(await waitForEvent(bobSocket, "group-read"), {
    groupId: group.id,
    unreadCount: 1,
  });
  read(0); // Late news does not make them unread again
  await wait(150);
  assert.equal((await find(bob, group)).unreadCount, 1);
  assert.equal((await find(carol, group)).unreadCount, 3);
  assert.deepEqual(events(aliceSocket, "group-read"), []);
});

test("earlier messages are loaded page by page", async () => {
  const group = await createGroup(alice, [bob]);
  for (const content of ["1", "2", "3", "4", "5"]) {
    await send(aliceSocket, group, { content });
  }
  const contents = (messages) => messages.map(({ content }) => content);
  const last = await history(bob, group, "?limit=2");
  assert.deepEqual(contents(last), ["4", "5"]);
  const earlier = await history(bob, group, `?limit=2&before=${last[0].id}`);
  assert.deepEqual(contents(earlier), ["2", "3"]);

  const other = await createGroup(alice, [bob]);
  const response = await request(
    `/api/groups/${other.id}/messages?before=${last[0].id}`,
    { token: bob.token },
  );
  assert.equal(response.status, 400);
});

test("members do not see what was written before they joined", async () => {
  const group = await createGroup(alice, [bob]);
  const { message: before } = await send(aliceSocket, group, { content: "a" });
  await wait(20);
  await database
    .collection("groups")
    .updateOne(
      { _id: id(group.id), "members.user": id(bob.user.id) },
      { $set: { "members.$.joinedAt": new Date() } },
    );
  let seen = await find(bob, group);
  assert.equal(seen.lastMessage, undefined);
  assert.equal(seen.unreadCount, 0);
  await wait(5);
  await send(aliceSocket, group, { content: "b" });
  assert.deepEqual(
    (await history(bob, group)).map(({ content }) => content),
    ["b"],
  );
  assert.equal((await find(bob, group)).unreadCount, 1);
  const response = await request(
    `/api/groups/${group.id}/messages?before=${before.id}`,
    { token: bob.token },
  );
  assert.equal(response.status, 400);
});

test("the group with the latest news comes first", async () => {
  const older = await createGroup(alice, [bob]);
  const newer = await createGroup(alice, [bob]);
  assert.equal((await groupsOf(bob))[0].id, newer.id);
  await send(aliceSocket, older);
  assert.equal((await groupsOf(bob))[0].id, older.id);
});

test("people in one group can still write there after a block", async () => {
  const group = await createGroup(alice, [bob]);
  await request(`/api/blocks/${bob.user.id}`, {
    method: "PUT",
    token: alice.token,
  });
  const reply = await send(bobSocket, group);
  assert.equal(reply.ok, true);
  await waitForEvent(aliceSocket, "group-message");
  await request(`/api/blocks/${bob.user.id}`, {
    method: "DELETE",
    token: alice.token,
  });
});

test("members who are not contacts see a new name", async () => {
  await createGroup(alice, [bob, carol]);
  const response = await request("/api/users/me", {
    method: "PATCH",
    token: bob.token,
    body: { username: "robert" },
  });
  assert.equal(response.status, 200);
  const changed = await waitForEvent(carolSocket, "user-updated");
  assert.equal(changed.username, "robert");
  assert.deepEqual(events(daveSocket, "user-updated"), []);
});

test("deleting an account leaves the groups and erases the messages", async () => {
  const gina = await (await signUp("gina1")).json();
  await befriend(gina, alice);
  await befriend(gina, dave);
  const group = await createGroup(gina, [alice, dave]);
  const ginaSocket = await connect(gina);
  await send(ginaSocket, group, { content: "from gina" });
  await send(aliceSocket, group, { content: "from alice" });
  aliceSocket.received.length = 0;

  const response = await request("/api/users/me/delete", {
    token: gina.token,
    body: { password: "secret12" },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await waitForEvent(aliceSocket, "groups-changed"), {
    deletedUser: gina.user.id,
  });
  const left = await find(alice, group);
  assert.deepEqual(
    left.members.map(({ username, isAdmin }) => [username, isAdmin]),
    [
      ["alice", true], // The group keeps an admin
      ["david", false],
    ],
  );
  assert.deepEqual(
    (await history(dave, group)).map(({ content }) => content),
    ["from alice"],
  );
});

test("the number of new groups per hour is limited", async () => {
  const jane = await (await signUp("jane1")).json();
  await befriend(jane, dave);
  const answers = [];
  for (let i = 0; i < 21; i++) {
    answers.push((await create(jane, [dave])).status);
  }
  assert.deepEqual(answers, [...Array(20).fill(201), 429]);
  // Not for one that exists already
  await database
    .collection("groups")
    .updateOne({ createdBy: id(jane.user.id) }, { $set: { clientId: "last" } });
  const retry = await create(jane, [dave], { clientId: "last" });
  assert.equal(retry.status, 200);
});

test("a group without members is erased", async () => {
  const [hugo, ivan] = await Promise.all(
    ["hugo1", "ivan1"].map(async (name) => (await signUp(name)).json()),
  );
  await befriend(hugo, ivan);
  const group = await createGroup(hugo, [ivan]);
  for (const account of [hugo, ivan]) {
    await request("/api/users/me/delete", {
      token: account.token,
      body: { password: "secret12" },
    });
  }
  for (let i = 0; i < 100; i++) {
    const filter = { _id: id(group.id) };
    if (!(await database.collection("groups").countDocuments(filter))) return;
    await wait(20);
  }
  assert.fail("the group is still there");
});
