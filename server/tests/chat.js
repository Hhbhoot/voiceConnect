// Run with: npm test
import { test, before, after } from "node:test";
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

let alice, bob, carol, aliceSocket, bobSocket;

const send = (socket, recipient, message) =>
  socket
    .timeout(3000)
    .emitWithAck("send-message", { recipientId: recipient.user.id, message });

const history = async (account, partner, query = "") => {
  const response = await request(
    `/api/chat/${account.user.id}/${partner.user.id}${query}`,
    { token: account.token },
  );
  return { status: response.status, messages: await response.json() };
};

before(async () => {
  await startServer();
  alice = await (await signUp("alice")).json();
  bob = await (await signUp("bobby")).json();
  carol = await (await signUp("carol")).json();
  await befriend(alice, bob, carol);
  aliceSocket = await connect(alice);
  bobSocket = await connect(bob);
});
after(stopServer);

test("the sender is told that a message was saved", async () => {
  const reply = await send(aliceSocket, bob, {
    content: "hello",
    type: "text",
    clientId: "first",
  });
  assert.equal(reply.ok, true);
  assert.equal(reply.message.clientId, "first");
  assert.equal(reply.message.senderId, alice.user.id);
  assert.equal(reply.message.recipientId, bob.user.id);

  await wait(200);
  const received = events(bobSocket, "message");
  // Only the sender may see how far it got
  const { status, ...forRecipient } = reply.message;
  assert.equal(status, "sent");
  assert.deepEqual(received, [forRecipient]);
  const { messages } = await history(bob, alice);
  assert.equal(messages[0].id, reply.message.id);
});

test("a message is never saved under someone else's name", async () => {
  const message = { content: "from bob", type: "text", clientId: "other" };
  const reply = await send(aliceSocket, carol, {
    ...message,
    senderId: bob.user.id,
  });
  assert.equal(reply.ok, false);
  assert.equal((await history(alice, carol)).messages.length, 0);
  const own = await send(aliceSocket, bob, {
    ...message,
    senderId: alice.user.id,
  });
  assert.equal(own.ok, true);
  await wait(200); // Bob's event must not end up in the next test
});

test("retrying does not send the message twice", async () => {
  bobSocket.received.length = 0;
  const message = { content: "once", type: "text", clientId: "retry" };
  const replies = await Promise.all([
    send(aliceSocket, bob, message),
    send(aliceSocket, bob, message),
  ]);
  replies.push(await send(aliceSocket, bob, message));

  assert.ok(replies.every((reply) => reply.ok));
  assert.equal(new Set(replies.map((reply) => reply.message.id)).size, 1);
  await wait(200);
  assert.equal(events(bobSocket, "message").length, 1);
  const { messages } = await history(alice, bob);
  assert.equal(messages.filter((m) => m.content === "once").length, 1);

  // Another sender may use the same id
  const reply = await send(bobSocket, alice, { ...message, content: "mine" });
  assert.equal(reply.message.content, "mine");
});

test("the sender is told why a message was not saved", async () => {
  bobSocket.received.length = 0;
  const tooLong = await send(aliceSocket, bob, { content: "x".repeat(1001) });
  assert.deepEqual(tooLong, {
    ok: false,
    error: "Message cannot exceed 1000 characters",
  });
  for (const message of [{ content: "" }, { type: "text" }, null]) {
    assert.equal((await send(aliceSocket, bob, message)).ok, false);
  }
  const nobody = { user: { id: "0123456789abcdef01234567" } };
  assert.equal(
    (await send(aliceSocket, nobody, { content: "hi" })).error,
    "This user no longer exists",
  );
  await wait(200);
  const received = events(bobSocket, "message");
  assert.equal(received.filter((m) => m.senderId === alice.user.id).length, 0);
});

test("voice messages keep their duration", async () => {
  await send(aliceSocket, bob, {
    content: "voice",
    type: "voice",
    audioUrl: "https://example.com/a.webm",
    duration: 42,
  });
  const { messages } = await history(bob, alice);
  assert.equal(messages.at(-1).attachment.duration, 42);
});

test("older messages load page by page, without gaps or repeats", async () => {
  // Sent together, so that some share the same millisecond
  const sent = Array.from({ length: 120 }, (_, i) => `n${i}`);
  await Promise.all(
    sent.map((content) => send(aliceSocket, carol, { content })),
  );

  const pages = [];
  let query = "?limit=50";
  for (;;) {
    const { messages } = await history(carol, alice, query);
    pages.unshift(messages);
    if (messages.length < 50) break;
    query = `?limit=50&before=${messages[0].id}`;
  }
  assert.deepEqual(
    pages.map((page) => page.length),
    [20, 50, 50],
  );
  const all = pages.flat();
  assert.deepEqual(all.map((m) => m.content).sort(), sent.sort());
  const times = all.map((m) => new Date(m.createdAt).getTime());
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b),
  );
});

test("page requests are checked", async () => {
  const { messages } = await history(carol, alice, "?limit=100000");
  assert.equal(messages.length, 100);
  assert.equal((await history(carol, alice, "?limit=-5")).messages.length, 1);
  assert.equal((await history(carol, alice, "?before=abc")).status, 400);
  // A message from a different conversation
  const other = `?before=${messages[0].id}`;
  assert.equal((await history(bob, alice, other)).status, 400);
});
