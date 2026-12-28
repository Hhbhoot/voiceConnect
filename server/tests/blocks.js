// Run with: npm test
// In every test alice blocks bob. Carol is anyone else.
import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { io } from "socket.io-client";
import {
  befriend,
  connect,
  events,
  getDatabaseUrl,
  request,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

const RING_MS = 1000;
let alice, bob, carol, open, database;
let round = 0;

before(async () => {
  await startServer({ CALL_RING_TIMEOUT_MS: String(RING_MS) });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  await stopServer();
});

// New users for every test, so blocks and calls never overlap
beforeEach(async () => {
  round += 1;
  open = [];
  const create = async (name) => {
    const response = await request("/api/auth/register", {
      ip: `203.0.113.${round}`,
      body: {
        username: `${name}${round}`,
        email: `${name}${round}@example.com`,
        password: "secret12",
        gender: "other",
      },
    });
    const account = await response.json();
    return { ...account, id: account.user.id };
  };
  [alice, bob, carol] = await Promise.all(
    ["alice", "bobby", "carol"].map(create),
  );
  await befriend(alice, bob, carol);
});
afterEach(() => open.forEach((socket) => socket.disconnect()));

const tab = async (account) => {
  const socket = await connect(account);
  open.push(socket);
  return socket;
};

const change = (method, account, id) =>
  request(`/api/blocks/${id}`, { method, token: account?.token });
const block = async (account = alice, partner = bob) =>
  assert.equal((await change("PUT", account, partner.id)).status, 200);
const unblock = async (account = alice, partner = bob) =>
  assert.equal((await change("DELETE", account, partner.id)).status, 200);

const getJson = async (path, account) => {
  const response = await request(path, { token: account.token });
  assert.equal(response.status, 200);
  return response.json();
};
const blockedBy = (account) => getJson("/api/blocks", account);
const history = (account, partner) =>
  getJson(`/api/chat/${account.id}/${partner.id}`, account);
const conversation = async (account, partner) =>
  (await getJson(`/api/conversations/${account.id}`, account)).find(
    (c) => c._id === partner.id,
  );
const contact = async (account, partner) =>
  (await getJson("/api/users", account)).find((u) => u.id === partner.id);
const calls = async (account) => {
  await wait(150); // let the final database write finish
  return getJson(`/api/calls/${account.id}`, account);
};

const send = (socket, recipient, message) =>
  socket.timeout(3000).emitWithAck("send-message", {
    recipientId: recipient.id,
    message: typeof message === "string" ? { content: message } : message,
  });
const contents = (messages) => messages.map((m) => m.content);

const callUser = (socket, target, isVideoCall = false) =>
  socket.emit("call-user", {
    targetUserId: target.id,
    offer: "offer",
    isVideoCall,
  });
const hangUp = (socket, target) =>
  socket.emit("end-call", { targetUserId: target.id });
const unavailable = async (socket) =>
  (await waitForEvent(socket, "call-unavailable")).reason;
const answerCall = async (socket, caller, callerSocket) => {
  await waitForEvent(socket, "incoming-call");
  socket.emit("answer-call", { targetUserId: caller.id, answer: "yes" });
  await waitForEvent(callerSocket, "call-answered");
};
const clear = (...sockets) =>
  sockets.forEach((socket) => (socket.received.length = 0));
const names = (socket) => socket.received.map((e) => e.event);

test("the block list is private and checks its input", async () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    const path = method === "GET" ? "/api/blocks" : `/api/blocks/${bob.id}`;
    assert.equal((await request(path, { method })).status, 401);
  }
  for (const method of ["PUT", "DELETE"]) {
    for (const id of ["nonsense", alice.id, alice.id.toUpperCase()]) {
      const response = await change(method, alice, id);
      assert.equal(response.status, 400, `${method} ${id}`);
      assert.equal(typeof (await response.json()).error, "string");
    }
  }
  assert.equal((await change("PUT", alice, "a".repeat(24))).status, 404);
  await unblock(); // Not blocked: also fine

  // Twice at once, and once more
  await Promise.all([block(), block()]);
  await block();
  await block(carol, alice);
  assert.deepEqual(await blockedBy(alice), [
    { id: bob.id, username: bob.user.username, avatar: bob.user.avatar },
  ]);
  assert.deepEqual(await blockedBy(bob), []);

  await unblock(carol, bob); // Does not touch the block of alice
  assert.equal((await blockedBy(alice)).length, 1);
  await block(alice, carol);
  assert.deepEqual(
    (await blockedBy(alice)).map((p) => p.username),
    [bob.user.username, carol.user.username],
  );
});

test("messages of a blocked person reach the blocker nowhere", async () => {
  const [inChat, elsewhere] = [await tab(alice), await tab(alice)];
  const [bobSocket, bobSecond] = [await tab(bob), await tab(bob)];
  await send(bobSocket, alice, "before");
  // Connected and in the chat, but never sent "join"
  const silent = io(inChat.io.uri, {
    auth: { token: alice.token },
    forceNew: true,
    transports: ["websocket"],
  });
  open.push(silent);
  silent.received = [];
  silent.onAny((event, data) => silent.received.push({ event, data }));
  inChat.emit("join-chat", { chatPartnerId: bob.id });
  silent.emit("join-chat", { chatPartnerId: bob.id });
  bobSecond.emit("join-chat", { chatPartnerId: alice.id });
  await waitForEvent(silent, "chat-history");
  const normal = await send(bobSocket, alice, {
    content: "normal",
    clientId: "normal",
  });
  await block();
  await wait(200);
  clear(inChat, elsewhere, silent, bobSecond);

  const messages = [
    { content: "text", type: "text", clientId: "text" },
    {
      content: "Photo",
      type: "image",
      imageUrl: "https://example.com/a.jpg",
      clientId: "image",
    },
    {
      content: "Voice message",
      type: "voice",
      audioUrl: "https://example.com/a.webm",
      duration: 3,
      clientId: "voice",
    },
  ];
  const replies = [];
  for (const message of messages) {
    replies.push(await send(bobSocket, alice, message));
  }
  await wait(200);

  // Bob notices nothing
  for (const reply of replies) {
    assert.equal(reply.ok, true);
    assert.deepEqual(Object.keys(reply), Object.keys(normal));
  }
  assert.deepEqual(
    Object.keys(replies[0].message).sort(),
    Object.keys(normal.message).sort(),
  );
  assert.deepEqual(
    events(bobSecond, "message"),
    replies.map((reply) => reply.message),
  );
  const all = ["before", "normal", "text", "Photo", "Voice message"];
  assert.deepEqual(contents(await history(bob, alice)), all);
  const bobsList = await conversation(bob, alice);
  assert.equal(bobsList.lastMessage.content, "Voice message");
  const bobsData = JSON.stringify([
    replies,
    bobsList,
    await history(bob, alice),
    bobSocket.received,
  ]);
  assert.ok(!bobsData.includes("hiddenFor"));

  // Alice gets nothing
  for (const socket of [inChat, elsewhere, silent]) {
    assert.deepEqual(names(socket), []);
  }
  const visible = ["before", "normal"];
  assert.deepEqual(contents(await history(alice, bob)), visible);
  inChat.emit("join-chat", { chatPartnerId: bob.id });
  const chatHistory = await waitForEvent(inChat, "chat-history");
  assert.deepEqual(contents(chatHistory), visible);
  const alicesList = await conversation(alice, bob);
  assert.equal(alicesList.lastMessage.content, "normal");
  assert.equal(alicesList.lastMessage.hiddenFor, undefined);
  assert.equal(alicesList.unreadCount, 0);
  const page = await request(
    `/api/chat/${alice.id}/${bob.id}?before=${replies[0].message.id}`,
    { token: alice.token },
  );
  assert.equal(page.status, 400);
});

test("a first message while blocked does not start a chat", async () => {
  await block();
  const bobSocket = await tab(bob);
  assert.equal((await send(bobSocket, alice, "hello")).ok, true);
  assert.equal(await conversation(alice, bob), undefined);
  assert.ok(await conversation(bob, alice));
});

test("messages sent while blocked stay hidden after unblocking", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  const early = { content: "early", clientId: "early" };
  const hidden = { content: "hidden", clientId: "hidden" };
  const firstEarly = await send(bobSocket, alice, early);
  await block();
  assert.equal(
    (await send(bobSocket, alice, early)).message.id,
    firstEarly.message.id,
  );
  const firstHidden = await send(bobSocket, alice, hidden);
  await unblock();
  await wait(100);
  clear(aliceSocket);

  const retry = await send(bobSocket, alice, hidden);
  assert.equal(retry.ok, true);
  assert.equal(retry.message.id, firstHidden.message.id);
  await wait(200);
  assert.deepEqual(names(aliceSocket), []);
  assert.deepEqual(contents(await history(alice, bob)), ["early"]);
  assert.equal((await conversation(alice, bob)).unreadCount, 1);

  // Opening and reading the chat does not touch the hidden message
  aliceSocket.emit("join-chat", { chatPartnerId: bob.id });
  aliceSocket.emit("mark-messages-read", { senderId: bob.id });
  await waitForEvent(aliceSocket, "messages-read");
  const statuses = (await history(bob, alice)).map((m) => m.status);
  assert.deepEqual(statuses, ["read", "sent"]);

  // Both directions work again
  assert.equal((await send(bobSocket, alice, "again")).ok, true);
  assert.equal((await waitForEvent(aliceSocket, "message")).content, "again");
  clear(bobSocket);
  assert.equal((await send(aliceSocket, bob, "welcome back")).ok, true);
  assert.equal(
    (await waitForEvent(bobSocket, "message")).content,
    "welcome back",
  );
  assert.deepEqual(contents(await history(alice, bob)), [
    "early",
    "again",
    "welcome back",
  ]);
});

test("the blocker cannot message the blocked person", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  const sent = { content: "sent", clientId: "sent" };
  const first = await send(aliceSocket, bob, sent);
  await block();
  await wait(100);
  clear(bobSocket);

  assert.deepEqual(await send(aliceSocket, bob, "no"), {
    ok: false,
    error: "You blocked this person. Unblock them to send messages.",
  });
  // This one had arrived, so a retry must not say that it did not
  const retry = await send(aliceSocket, bob, sent);
  assert.equal(retry.ok, true);
  assert.equal(retry.message.id, first.message.id);

  await wait(200);
  assert.deepEqual(names(bobSocket), []);
  assert.deepEqual(contents(await history(bob, alice)), ["sent"]);
});

test("typing and read receipts do not pass between them", async () => {
  const [aliceSocket, aliceSecond] = [await tab(alice), await tab(alice)];
  const [bobSocket, bobSecond] = [await tab(bob), await tab(bob)];
  await send(bobSocket, alice, "from bob");
  await send(aliceSocket, bob, "from alice");
  await block();
  const join = (socket, partner) =>
    socket.emit("join-chat", { chatPartnerId: partner.id });
  [aliceSocket, aliceSecond].forEach((socket) => join(socket, bob));
  [bobSocket, bobSecond].forEach((socket) => join(socket, alice));
  await wait(300);
  const before = (await history(bob, alice))[0];
  assert.equal(before.status, "sent");
  clear(aliceSocket, aliceSecond, bobSocket, bobSecond);

  for (const event of ["typing", "stop-typing"]) {
    aliceSocket.emit(event, { recipientId: bob.id });
    bobSocket.emit(event, { recipientId: alice.id });
  }
  aliceSocket.emit("mark-messages-read", { senderId: bob.id });
  const response = await request(`/api/chat/${alice.id}/${bob.id}/read`, {
    method: "POST",
    token: alice.token,
  });
  assert.equal(response.status, 200);
  await wait(300);
  for (const socket of [aliceSocket, aliceSecond, bobSocket, bobSecond]) {
    assert.deepEqual(names(socket), []);
  }
  const after = (await history(bob, alice))[0];
  assert.equal(after.status, "sent");
  assert.equal(after.readAt, undefined);
  assert.equal(after.deliveredAt, before.deliveredAt);

  // Bob's own unread count still clears, and only he hears about it
  assert.equal((await conversation(bob, alice)).unreadCount, 1);
  bobSocket.emit("mark-messages-read", { senderId: alice.id });
  await waitForEvent(bobSecond, "messages-read");
  assert.equal((await conversation(bob, alice)).unreadCount, 0);
  assert.deepEqual(names(aliceSocket), []);

  // All of it works again after unblocking
  await unblock();
  bobSocket.emit("typing", { recipientId: alice.id });
  await waitForEvent(aliceSocket, "typing");
  aliceSocket.emit("mark-messages-read", { senderId: bob.id });
  await waitForEvent(bobSocket, "messages-read");
});

// Status of a message, by content, in the history of `account`
const seenBy = async (account, partner, content) => {
  const message = (await history(account, partner)).find(
    (m) => m.content === content,
  );
  const { status, readAt, deliveredAt } = message;
  return { status, readAt, deliveredAt };
};
const leaksHiddenStatus = (data) =>
  JSON.stringify(data).includes("hiddenStatus");

test("the blocker never learns that the blocked person read", async () => {
  const [aliceSocket, aliceSecond] = [await tab(alice), await tab(alice)];
  const [bobSocket, bobSecond] = [await tab(bob), await tab(bob)];
  await send(aliceSocket, bob, "second");
  const sent = await seenBy(alice, bob, "second");
  assert.equal(sent.status, "sent");
  await block();
  await wait(100);
  clear(aliceSocket, aliceSecond, bobSocket, bobSecond);

  assert.equal((await conversation(bob, alice)).unreadCount, 1);
  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  const bobHistory = await waitForEvent(bobSocket, "chat-history");
  bobSocket.emit("mark-messages-read", { senderId: alice.id });
  assert.deepEqual(await waitForEvent(bobSecond, "messages-read"), {
    conversationId: alice.id,
    userId: bob.id,
  });
  const response = await request(`/api/chat/${bob.id}/${alice.id}/read`, {
    method: "POST",
    token: bob.token,
  });
  assert.equal(response.status, 200);
  assert.equal((await conversation(bob, alice)).unreadCount, 0);

  // Alice sees it as sent, in her history, her chat and her chat list
  assert.deepEqual(await seenBy(alice, bob, "second"), sent);
  aliceSocket.emit("join-chat", { chatPartnerId: bob.id });
  const aliceHistory = await waitForEvent(aliceSocket, "chat-history");
  const { status, readAt, deliveredAt } = aliceHistory.find(
    (m) => m.content === "second",
  );
  assert.deepEqual({ status, readAt, deliveredAt }, sent);
  assert.equal((await conversation(alice, bob)).lastMessage.status, "sent");
  await wait(200);
  for (const socket of [aliceSocket, aliceSecond]) {
    assert.deepEqual(events(socket, "messages-read"), []);
  }

  // Neither of them is told what was hidden
  for (const [account, partner] of [
    [bob, alice],
    [alice, bob],
  ]) {
    assert.equal(leaksHiddenStatus(await history(account, partner)), false);
    const list = await getJson(`/api/conversations/${account.id}`, account);
    assert.equal(leaksHiddenStatus(list), false);
  }
  assert.equal(leaksHiddenStatus(bobHistory), false);
  assert.equal(leaksHiddenStatus(aliceHistory), false);
  for (const socket of [aliceSocket, aliceSecond, bobSocket, bobSecond]) {
    assert.equal(leaksHiddenStatus(socket.received), false);
  }

  // After unblocking it stays as it looked during the block
  await unblock();
  clear(bobSocket, bobSecond);
  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  bobSocket.emit("mark-messages-read", { senderId: alice.id });
  await waitForEvent(bobSecond, "messages-read");
  assert.deepEqual(await seenBy(alice, bob, "second"), sent);
  assert.equal((await conversation(bob, alice)).unreadCount, 0);

  // Read receipts work again for new messages
  const { id } = (await send(aliceSocket, bob, "third")).message;
  clear(aliceSocket, bobSecond);
  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  bobSocket.emit("mark-messages-read", { senderId: alice.id });
  assert.deepEqual(await waitForEvent(aliceSocket, "messages-read"), {
    conversationId: bob.id,
    userId: bob.id,
    messageIds: [id],
  });
  assert.equal((await seenBy(alice, bob, "third")).status, "read");
  assert.deepEqual(await seenBy(alice, bob, "second"), sent);
});

test("the blocker never learns that the blocked person opened the chat", async () => {
  const aliceSocket = await tab(alice);
  const [bobSocket, bobSecond] = [await tab(bob), await tab(bob)];
  await send(aliceSocket, bob, "first");
  const sent = await seenBy(alice, bob, "first");
  await block();

  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  await waitForEvent(bobSocket, "chat-history");
  assert.deepEqual(await seenBy(alice, bob, "first"), sent);
  assert.equal((await conversation(bob, alice)).unreadCount, 1);

  // After unblocking, opening and reading it leaves it as it looked
  await unblock();
  clear(bobSocket, bobSecond);
  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  bobSocket.emit("mark-messages-read", { senderId: alice.id });
  await waitForEvent(bobSecond, "messages-read");
  assert.deepEqual(await seenBy(alice, bob, "first"), sent);
  assert.equal((await conversation(bob, alice)).unreadCount, 0);

  await send(aliceSocket, bob, "third");
  clear(aliceSocket);
  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  bobSocket.emit("mark-messages-read", { senderId: alice.id });
  await waitForEvent(aliceSocket, "messages-read");
  assert.equal((await seenBy(alice, bob, "third")).status, "read");
  assert.deepEqual(await seenBy(alice, bob, "first"), sent);
});

test("blocking clears the unread count in all tabs of the blocker", async () => {
  const [first, second] = [await tab(alice), await tab(alice)];
  const bobSocket = await tab(bob);
  await send(bobSocket, alice, "one");
  await send(bobSocket, alice, "two");
  assert.equal((await conversation(alice, bob)).unreadCount, 2);
  clear(bobSocket);

  await block();
  for (const socket of [first, second]) {
    await waitForEvent(socket, "blocks-changed");
    assert.deepEqual(await waitForEvent(socket, "messages-read"), {
      conversationId: bob.id,
      userId: alice.id,
    });
  }
  assert.equal((await conversation(alice, bob)).unreadCount, 0);
  const statuses = (await history(bob, alice)).map((m) => m.status);
  assert.deepEqual(statuses, ["sent", "sent"]);

  clear(first, second);
  await unblock();
  await waitForEvent(first, "blocks-changed");
  await waitForEvent(second, "blocks-changed");
  assert.equal((await conversation(alice, bob)).unreadCount, 2);
  await wait(100);
  // Bob only sees the status change
  assert.deepEqual(names(bobSocket), ["user-offline", "user-online"]);
});

test("a blocked person always sees the blocker as offline", async () => {
  const aliceSocket = await tab(alice);
  const [bobSocket, carolSocket] = [await tab(bob), await tab(carol)];
  await send(bobSocket, alice, "hello");
  assert.equal((await contact(bob, alice)).isOnline, true);
  clear(bobSocket, carolSocket);

  await block();
  assert.deepEqual(await waitForEvent(bobSocket, "user-offline"), {
    id: alice.id,
    lastSeen: null,
  });
  clear(bobSocket);
  await block(); // Again: nothing new for bob
  await wait(200);
  assert.deepEqual(names(bobSocket), []);

  // Connected, but never sent "join"
  const silent = io(aliceSocket.io.uri, {
    auth: { token: bob.token },
    forceNew: true,
    transports: ["websocket"],
  });
  open.push(silent);
  silent.received = [];
  silent.onAny((event, data) => silent.received.push({ event, data }));
  await new Promise((resolve) => silent.on("connect", resolve));
  clear(bobSocket);

  aliceSocket.disconnect();
  assert.equal((await waitForEvent(carolSocket, "user-offline")).id, alice.id);
  await tab(alice);
  await waitForEvent(carolSocket, "user-online");
  await wait(200);
  const statusEvents = (socket) =>
    socket.received.filter(
      (e) => e.event.startsWith("user-") && e.data.id === alice.id,
    );
  assert.deepEqual(statusEvents(bobSocket), []);
  assert.deepEqual(statusEvents(silent), []);

  const seen = await contact(bob, alice);
  assert.equal(seen.isOnline, false);
  assert.equal(seen.online, false);
  assert.ok(!("lastSeen" in seen));
  const { user } = await conversation(bob, alice);
  assert.equal(user.isOnline, false);
  assert.ok(!("lastSeen" in user));
  bobSocket.emit("join-chat", { chatPartnerId: alice.id });
  const chats = [
    await waitForEvent(bobSocket, "chat-history"),
    await history(bob, alice),
  ];
  assert.ok(!JSON.stringify(chats).includes('"isOnline":true'));
  assert.equal((await contact(carol, alice)).isOnline, true);

  // The blocked person is gone from the contacts, not the other way around
  assert.equal(await contact(alice, bob), undefined);
  assert.ok(await contact(alice, carol));

  clear(bobSocket);
  await unblock();
  assert.equal((await waitForEvent(bobSocket, "user-online")).id, alice.id);
  assert.equal((await contact(bob, alice)).isOnline, true);
  assert.ok((await contact(bob, alice)).lastSeen);
  assert.ok(await contact(alice, bob));
});

test("the order of contacts does not show who is online", async () => {
  const order = async () => {
    const users = await getJson("/api/users", bob);
    return users
      .filter((u) => [alice.id, carol.id].includes(u.id))
      .map((u) => u.id);
  };
  await block(alice, bob);
  await block(carol, bob);
  const aliceSocket = await tab(alice);
  const first = await order();
  aliceSocket.disconnect();
  await tab(carol);
  assert.deepEqual(await order(), first);
  // People without a visible status come last
  const users = await getJson("/api/users", bob);
  assert.deepEqual(
    users.slice(-2).map((u) => u.id),
    first,
  );
});

test("calls of a blocked person ring for nobody", async () => {
  const [aliceSocket, aliceSecond] = [await tab(alice), await tab(alice)];
  const [bobSocket, carolSocket] = [await tab(bob), await tab(carol)];
  await block();
  await wait(100);
  clear(aliceSocket, aliceSecond);

  const callAlice = async (isVideoCall) => {
    clear(bobSocket);
    const start = Date.now();
    callUser(bobSocket, alice, isVideoCall);
    await wait(RING_MS - 200);
    assert.deepEqual(events(bobSocket, "call-unavailable"), []);
    assert.equal(await unavailable(bobSocket), "no-answer");
    assert.ok(Date.now() - start >= RING_MS);
  };

  await callAlice(false);
  await callAlice(true);
  // Opening the app while it rings shows nothing
  callUser(bobSocket, alice);
  await wait(100);
  const opened = await tab(alice);
  hangUp(bobSocket, alice);
  await wait(100);
  for (const socket of [aliceSocket, aliceSecond, opened]) {
    assert.deepEqual(events(socket, "incoming-call"), []);
    assert.deepEqual(events(socket, "call-ended"), []);
  }

  // In a call with someone else
  callUser(carolSocket, alice);
  await answerCall(aliceSocket, carol, carolSocket);
  clear(aliceSocket, carolSocket);
  await callAlice(false);
  assert.deepEqual(events(aliceSocket, "call-ended"), []);
  assert.deepEqual(events(carolSocket, "call-ended"), []);
  hangUp(carolSocket, alice);
  await waitForEvent(aliceSocket, "call-ended");

  // Offline without a device
  [aliceSocket, aliceSecond, opened].forEach((s) => s.disconnect());
  await wait(100);
  await callAlice(false);

  const bobsCalls = await calls(bob);
  assert.equal(bobsCalls.length, 5);
  assert.ok(bobsCalls.every((call) => call.status === "missed"));
  assert.ok(!JSON.stringify(bobsCalls).includes("hiddenFor"));
  const statsOfAlice = async () =>
    (await getJson(`/api/users/stats/${alice.id}`, alice)).calls;
  assert.equal((await calls(alice)).length, 1); // With carol
  assert.equal((await statsOfAlice()).totalCalls, 1);
  assert.equal((await statsOfAlice()).missedCalls, 0);

  await unblock();
  assert.equal((await calls(alice)).length, 1);
  assert.equal((await statsOfAlice()).totalCalls, 1);
});

test("others can call the blocker during a call of a blocked person", async () => {
  const [aliceSocket, carolSocket] = [await tab(alice), await tab(carol)];
  await block();
  for (const { leave, answerFirst } of [
    { leave: (socket) => hangUp(socket, alice) },
    { leave: (socket) => socket.disconnect() },
    // Times out. Carol's call would as well, so it is answered before.
    { leave: (socket) => unavailable(socket), answerFirst: true },
  ]) {
    const bobSocket = await tab(bob);
    clear(aliceSocket, carolSocket);
    callUser(bobSocket, alice);
    await wait(100);
    callUser(carolSocket, alice);
    await waitForEvent(aliceSocket, "incoming-call");
    if (answerFirst) await answerCall(aliceSocket, carol, carolSocket);
    await leave(bobSocket);
    await wait(100);
    if (!answerFirst) await answerCall(aliceSocket, carol, carolSocket);
    assert.deepEqual(events(aliceSocket, "call-ended"), []);
    assert.deepEqual(events(carolSocket, "call-ended"), []);
    hangUp(carolSocket, alice);
    await waitForEvent(aliceSocket, "call-ended");
    bobSocket.disconnect();
  }

  // The blocker can call others too
  const bobSocket = await tab(bob);
  clear(aliceSocket, carolSocket);
  callUser(bobSocket, alice);
  await wait(100);
  callUser(aliceSocket, carol);
  await waitForEvent(carolSocket, "incoming-call");
});

test("a blocked caller is busy while it rings, and free afterwards", async () => {
  const [bobSocket, carolSocket] = [await tab(bob), await tab(carol)];
  await block();
  callUser(bobSocket, alice);
  await wait(100);
  callUser(carolSocket, bob);
  assert.equal(await unavailable(carolSocket), "busy");
  // Also for a second call of his own
  const second = await tab(bob);
  callUser(second, alice);
  assert.equal(await unavailable(second), "busy");

  hangUp(bobSocket, alice);
  clear(carolSocket);
  callUser(carolSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  hangUp(carolSocket, bob);
  await waitForEvent(bobSocket, "call-ended");

  // Hanging up during the lookup of the block
  callUser(bobSocket, alice);
  hangUp(bobSocket, alice);
  clear(bobSocket, carolSocket);
  callUser(carolSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  hangUp(carolSocket, bob);
  await wait(100);
  clear(bobSocket);
  callUser(bobSocket, alice);
  await wait(RING_MS / 2);
  assert.deepEqual(events(bobSocket, "call-unavailable"), []);

  assert.deepEqual(await calls(alice), []);
  const toAlice = (await calls(bob)).filter((c) => c.recipient.id === alice.id);
  assert.equal(toAlice.length, 4);
});

test("hanging up at once leaves nobody reserved", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  const carolSocket = await tab(carol);
  // Nobody is blocked here, and alice is being called by carol
  callUser(carolSocket, alice);
  await waitForEvent(aliceSocket, "incoming-call");
  callUser(bobSocket, alice);
  hangUp(bobSocket, alice);
  await wait(200);
  assert.deepEqual(events(aliceSocket, "call-ended"), []);
  hangUp(carolSocket, alice);
  await waitForEvent(aliceSocket, "call-ended");

  clear(aliceSocket);
  callUser(bobSocket, alice);
  hangUp(bobSocket, alice);
  await wait(100);
  callUser(carolSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  hangUp(carolSocket, bob);
  callUser(carolSocket, alice);
  await waitForEvent(aliceSocket, "incoming-call");
  assert.equal(
    (await calls(bob)).filter((c) => c.status === "missed").length,
    3,
  );
});

test("two calls at the same moment cannot both ring", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  const carolSocket = await tab(carol);
  callUser(bobSocket, alice);
  callUser(carolSocket, alice);
  await waitForEvent(aliceSocket, "incoming-call");
  await wait(200);
  assert.equal(events(aliceSocket, "incoming-call").length, 1);
  const reasons = [bobSocket, carolSocket].flatMap((socket) =>
    events(socket, "call-unavailable").map((e) => e.reason),
  );
  assert.deepEqual(reasons, ["busy"]);
});

test("the blocker cannot call the blocked person", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  await block();
  await wait(100);
  clear(bobSocket);
  callUser(aliceSocket, bob);
  assert.equal(await unavailable(aliceSocket), "blocked");
  await wait(200);
  assert.deepEqual(names(bobSocket), []);
  assert.deepEqual(await calls(alice), []);
  assert.deepEqual(await calls(bob), []);

  // When both blocked each other, the caller's own block decides
  await block(bob, alice);
  clear(bobSocket);
  callUser(bobSocket, alice);
  assert.equal(await unavailable(bobSocket), "blocked");

  await unblock(bob, alice);
  await unblock();
  clear(aliceSocket, bobSocket);
  callUser(aliceSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  hangUp(aliceSocket, bob);
  await waitForEvent(bobSocket, "call-ended");
  callUser(bobSocket, alice);
  await waitForEvent(aliceSocket, "incoming-call");
});

test("blocking ends a call between the two", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  const carolSocket = await tab(carol);
  const situations = [
    { from: [bobSocket, bob], to: [aliceSocket, alice], answered: true },
    { from: [bobSocket, bob], to: [aliceSocket, alice], answered: false },
    { from: [aliceSocket, alice], to: [bobSocket, bob], answered: false },
  ];
  for (const { from, to, answered } of situations) {
    clear(aliceSocket, bobSocket);
    callUser(from[0], to[1]);
    await waitForEvent(to[0], "incoming-call");
    if (answered) await answerCall(to[0], from[1], from[0]);
    await block();
    await waitForEvent(aliceSocket, "call-ended");
    await waitForEvent(bobSocket, "call-ended");
    assert.equal((await calls(alice))[0].status, answered ? "ended" : "failed");

    for (const socket of [aliceSocket, bobSocket]) {
      clear(carolSocket);
      callUser(socket, carol);
      await waitForEvent(carolSocket, "incoming-call");
      hangUp(socket, carol);
      await waitForEvent(carolSocket, "call-ended");
    }
    await unblock();
  }
});

test("blocking does not touch calls with other people", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  const carolSocket = await tab(carol);
  callUser(aliceSocket, carol);
  await answerCall(carolSocket, alice, aliceSocket);
  await block();
  await wait(200);
  assert.deepEqual(events(aliceSocket, "call-ended"), []);
  assert.deepEqual(events(carolSocket, "call-ended"), []);

  // Blocking again or unblocking does not end a call that looks normal to bob
  callUser(bobSocket, alice);
  await wait(100);
  await block();
  await unblock();
  await wait(100);
  assert.deepEqual(events(bobSocket, "call-ended"), []);
  assert.equal(await unavailable(bobSocket), "no-answer");
});

test("a call that starts while blocking does not slip through", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  for (let i = 0; i < 15; i++) {
    clear(aliceSocket, bobSocket);
    const blocking = block();
    await wait(i);
    callUser(bobSocket, alice);
    await blocking;
    await wait(100);
    // Either it never rang, or it stopped
    const ringing = names(aliceSocket).filter((name) =>
      ["incoming-call", "call-ended"].includes(name),
    );
    assert.notEqual(ringing.at(-1), "incoming-call");
    hangUp(bobSocket, alice);
    await unblock();
  }
});

test("messages and calls from before this feature are shown", async () => {
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  await send(bobSocket, alice, "old");
  callUser(bobSocket, alice);
  await waitForEvent(aliceSocket, "incoming-call");
  hangUp(bobSocket, alice);
  await calls(alice);
  for (const name of ["messages", "calls"]) {
    await database
      .collection(name)
      .updateMany({}, { $unset: { hiddenFor: "" } });
  }
  assert.deepEqual(contents(await history(alice, bob)), ["old"]);
  assert.equal((await conversation(alice, bob)).unreadCount, 1);
  assert.equal((await calls(alice)).length, 1);
  const stats = await getJson(`/api/users/stats/${alice.id}`, alice);
  assert.equal(stats.calls.totalCalls, 1);
});
