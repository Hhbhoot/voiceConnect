// Sent, delivered and read. Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  befriend,
  connect,
  events,
  request,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

let count = 0;

before(() => startServer());
after(stopServer);

// Two new people for every test, from an address of their own because signing
// up is limited
const people = async () => {
  count += 1;
  const ip = `10.0.0.${count}`;
  const accounts = await Promise.all(
    [`alice${count}`, `bobby${count}`].map(async (username) => {
      const body = {
        username,
        email: `${username}@example.com`,
        password: "secret12",
        gender: "other",
      };
      return (await request("/api/auth/register", { ip, body })).json();
    }),
  );
  await befriend(...accounts);
  return accounts;
};

const send = async (socket, recipient, content) => {
  const { message } = await socket.timeout(3000).emitWithAck("send-message", {
    recipientId: recipient.user.id,
    message: { content },
  });
  return message;
};

const getJson = async (path, account) =>
  (await request(path, { token: account.token })).json();

// The message as `account` sees it in the chat
const seenBy = async (account, partner, { id }) =>
  (
    await getJson(`/api/chat/${account.user.id}/${partner.user.id}`, account)
  ).find((m) => m.id === id);

const unread = async (account) =>
  (await getJson(`/api/conversations/${account.user.id}`, account))[0]
    .unreadCount;

const setReceipts = (account, readReceipts) =>
  request("/api/users/me", {
    method: "PATCH",
    token: account.token,
    body: { readReceipts },
  });

const received = (socket, sender) =>
  socket.emit("message-received", { senderId: sender.user.id });
const read = (socket, sender) =>
  socket.emit("mark-messages-read", { senderId: sender.user.id });

test("a message goes from sent to delivered to read, once each", async () => {
  const [alice, bob] = await people();
  const [phone, laptop] = [await connect(alice), await connect(alice)];
  const [bobSocket, bobSecond] = [await connect(bob), await connect(bob)];

  const message = await send(phone, bob, "hello");
  assert.equal(message.status, "sent");
  await wait(150);
  // Being online is not enough: the app has to confirm it
  assert.equal((await seenBy(alice, bob, message)).status, "sent");
  assert.equal((await seenBy(alice, bob, message)).deliveredAt, undefined);

  received(bobSocket, alice);
  received(bobSecond, alice);
  const event = {
    conversationId: bob.user.id,
    userId: bob.user.id,
    messageIds: [message.id],
  };
  assert.deepEqual(await waitForEvent(phone, "messages-delivered"), event);
  assert.deepEqual(await waitForEvent(laptop, "messages-delivered"), event);
  assert.equal((await seenBy(alice, bob, message)).status, "delivered");
  assert.equal(await unread(bob), 1);

  read(bobSocket, alice);
  assert.deepEqual(await waitForEvent(phone, "messages-read"), event);
  assert.equal((await seenBy(alice, bob, message)).status, "read");
  assert.equal(await unread(bob), 0);

  read(bobSocket, alice);
  received(bobSocket, alice);
  await wait(200);
  assert.equal(events(phone, "messages-read").length, 1);
  assert.equal((await seenBy(alice, bob, message)).status, "read");
});

test("messages are delivered when the person comes online", async () => {
  const [alice, bob] = await people();
  const [carol] = await people();
  await befriend(carol, bob);
  const aliceSocket = await connect(alice);
  const carolSocket = await connect(carol);
  const fromAlice = [
    await send(aliceSocket, bob, "one"),
    await send(aliceSocket, bob, "two"),
  ];
  const fromCarol = await send(carolSocket, bob, "three");

  await connect(bob);
  const toAlice = await waitForEvent(aliceSocket, "messages-delivered");
  assert.deepEqual(
    toAlice.messageIds.sort(),
    fromAlice.map((m) => m.id).sort(),
  );
  const toCarol = await waitForEvent(carolSocket, "messages-delivered");
  assert.deepEqual(toCarol.messageIds, [fromCarol.id]);
});

test("reading through the API tells the sender too", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const bobSocket = await connect(bob);
  const message = await send(aliceSocket, bob, "hello");
  const response = await request(
    `/api/chat/${bob.user.id}/${alice.user.id}/read`,
    { method: "POST", token: bob.token },
  );
  assert.equal(response.status, 200);
  const { messageIds } = await waitForEvent(aliceSocket, "messages-read");
  assert.deepEqual(messageIds, [message.id]);
  // The reader's other tabs clear their unread count
  await waitForEvent(bobSocket, "messages-read");
});

test("nobody can confirm messages of others", async () => {
  const [alice, bob] = await people();
  const [mallory] = await people();
  const aliceSocket = await connect(alice);
  const mallorySocket = await connect(mallory);
  const message = await send(aliceSocket, bob, "hello");
  received(mallorySocket, alice);
  read(mallorySocket, alice);
  for (const data of [null, {}, { senderId: { $ne: null } }]) {
    mallorySocket.emit("message-received", data);
    mallorySocket.emit("mark-messages-read", data);
  }
  await wait(200);
  assert.equal((await seenBy(alice, bob, message)).status, "sent");
});

for (const who of ["reader", "sender"]) {
  test(`reads stay hidden while the ${who} has read receipts off`, async () => {
    const [alice, bob] = await people();
    const aliceSocket = await connect(alice);
    const [bobSocket, bobSecond] = [await connect(bob), await connect(bob)];
    const account = who === "reader" ? bob : alice;
    assert.equal((await setReceipts(account, false)).status, 200);

    const hidden = await send(aliceSocket, bob, "hidden");
    received(bobSocket, alice);
    await waitForEvent(aliceSocket, "messages-delivered");
    const before = await seenBy(alice, bob, hidden);
    read(bobSocket, alice);
    await waitForEvent(bobSecond, "messages-read");

    // Bob has no unread messages. For Alice nothing at all has changed.
    assert.equal(await unread(bob), 0);
    assert.equal(before.status, "delivered");
    assert.deepEqual(await seenBy(alice, bob, hidden), before);
    assert.deepEqual(events(aliceSocket, "messages-read"), []);
    assert.equal(
      JSON.stringify([
        aliceSocket.received,
        bobSocket.received,
        await seenBy(bob, alice, hidden),
      ]).includes("hiddenStatus"),
      false,
    );

    // Turned on again: only for messages read from now on
    await setReceipts(account, true);
    const visible = await send(aliceSocket, bob, "visible");
    read(bobSocket, alice);
    const { messageIds } = await waitForEvent(aliceSocket, "messages-read");
    assert.deepEqual(messageIds, [visible.id]);
    assert.deepEqual(await seenBy(alice, bob, hidden), before);
  });
}

test("a blocked person's app does not reveal anything", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const message = await send(aliceSocket, bob, "hello");
  const before = await seenBy(alice, bob, message);
  const block = (method) =>
    request(`/api/blocks/${bob.user.id}`, { method, token: alice.token });
  assert.equal((await block("PUT")).status, 200);

  const bobSocket = await connect(bob); // Comes online during the block
  received(bobSocket, alice);
  read(bobSocket, alice);
  await waitForEvent(bobSocket, "messages-read");
  await block("DELETE");
  received(bobSocket, alice);
  read(bobSocket, alice);
  await wait(200);
  assert.deepEqual(await seenBy(alice, bob, message), before);
  assert.deepEqual(events(aliceSocket, "messages-delivered"), []);
  // Blocking clears Alice's own unread count, which is not about Bob reading
  const reads = events(aliceSocket, "messages-read");
  assert.ok(reads.every(({ userId }) => userId === alice.user.id));
  assert.equal(await unread(bob), 0);
});

test("someone who blocked the sender confirms nothing", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const message = await send(aliceSocket, bob, "hello");
  await request(`/api/blocks/${alice.user.id}`, {
    method: "PUT",
    token: bob.token,
  });
  const during = await send(aliceSocket, bob, "during");
  const bobSocket = await connect(bob);
  received(bobSocket, alice);
  read(bobSocket, alice);
  await wait(200);
  assert.equal((await seenBy(alice, bob, message)).status, "sent");
  assert.equal((await seenBy(alice, bob, during)).status, "sent");
  assert.deepEqual(events(aliceSocket, "messages-delivered"), []);
});

test("the switch is saved, private and checked", async () => {
  const [alice, bob] = await people();
  const bobSocket = await connect(bob);
  const me = () => getJson("/api/users/me", alice);
  assert.equal((await me()).readReceipts, true);
  assert.equal((await setReceipts(alice, "no")).status, 400);
  await setReceipts(alice, false);
  assert.equal((await me()).readReceipts, false);
  assert.equal((await me()).username, alice.user.username);

  await wait(150);
  assert.deepEqual(events(bobSocket, "user-updated"), []);
  const users = await getJson("/api/users", bob);
  assert.equal(JSON.stringify(users).includes("readReceipts"), false);
});

test("a read during a block stays hidden if it was delivered before", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const bobSocket = await connect(bob);
  const message = await send(aliceSocket, bob, "hello");
  received(bobSocket, alice);
  await waitForEvent(aliceSocket, "messages-delivered");
  const before = await seenBy(alice, bob, message);
  await request(`/api/blocks/${bob.user.id}`, {
    method: "PUT",
    token: alice.token,
  });
  read(bobSocket, alice);
  await waitForEvent(bobSocket, "messages-read");
  assert.equal(await unread(bob), 0);
  assert.deepEqual(await seenBy(alice, bob, message), before);
  const reads = events(aliceSocket, "messages-read");
  assert.ok(reads.every(({ userId }) => userId === alice.user.id));
});

test("a hidden read counts without a confirmation before it", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const bobSocket = await connect(bob);
  await setReceipts(bob, false);
  const message = await send(aliceSocket, bob, "hello");
  read(bobSocket, alice);
  await waitForEvent(bobSocket, "messages-read");
  assert.equal(await unread(bob), 0);
  assert.equal((await seenBy(alice, bob, message)).status, "delivered");
});

test("the recipient cannot tell a block or the switch from their data", async () => {
  // The complete data of a reader, with ids and times left out
  const readerData = async (prepare) => {
    const [alice, bob] = await people();
    const aliceSocket = await connect(alice);
    const message = await send(aliceSocket, bob, "hello");
    await prepare(alice, bob);
    const bobSocket = await connect(bob);
    received(bobSocket, alice);
    read(bobSocket, alice);
    await waitForEvent(bobSocket, "messages-read");
    bobSocket.emit("join-chat", { chatPartnerId: alice.user.id });
    const [joined] = await waitForEvent(bobSocket, "chat-history");
    const [chat] = await getJson(`/api/conversations/${bob.user.id}`, bob);
    return [joined, await seenBy(bob, alice, message), chat.lastMessage].map(
      (data) => Object.keys(data).sort(),
    );
  };
  const normal = await readerData(() => {});
  for (const fields of normal) {
    for (const field of ["status", "readAt", "deliveredAt", "updatedAt"]) {
      assert.equal(fields.includes(field), false, field);
    }
  }
  assert.deepEqual(
    await readerData((alice) => setReceipts(alice, false)),
    normal,
  );
  assert.deepEqual(
    await readerData((alice, bob) =>
      request(`/api/blocks/${bob.user.id}`, {
        method: "PUT",
        token: alice.token,
      }),
    ),
    normal,
  );
});

test("a message arriving during a read is not lost from the unread count", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const bobSocket = await connect(bob);
  for (let i = 0; i < 40; i++) {
    await send(aliceSocket, bob, `before ${i}`);
    bobSocket.received.length = 0;
    read(bobSocket, alice);
    await wait(i % 10);
    await send(aliceSocket, bob, `during ${i}`);
    await waitForEvent(bobSocket, "messages-read");
    await wait(30);
    // The app counts new messages, and clears or reloads the count when read
    const position = (isIt) => bobSocket.received.findIndex(isIt);
    const arrived = position(({ data }) => data.content === `during ${i}`);
    const cleared = position(({ event }) => event === "messages-read");
    const { hasNewer } = bobSocket.received[cleared].data;
    if (!hasNewer) {
      const count = arrived > cleared ? 1 : 0;
      assert.equal(
        await unread(bob),
        count,
        JSON.stringify(bobSocket.received),
      );
    }
    read(bobSocket, alice);
    await wait(30);
  }
});

test("the sender is only told what was really recorded", async () => {
  const [alice, bob] = await people();
  const aliceSocket = await connect(alice);
  const devices = [await connect(bob), await connect(bob), await connect(bob)];
  for (let i = 0; i < 25; i++) {
    await Promise.all(
      [1, 2, 3].map((n) => send(aliceSocket, bob, `${i}.${n}`)),
    );
    devices.forEach((device) => read(device, alice));
    await wait(i % 6);
    const change = setReceipts(bob, i % 2 === 1);
    devices.forEach((device) => read(device, alice));
    await change;
  }
  await wait(500);
  const told = new Set(
    events(aliceSocket, "messages-read").flatMap((e) => e.messageIds),
  );
  const messages = await getJson(
    `/api/chat/${alice.user.id}/${bob.user.id}?limit=100`,
    alice,
  );
  assert.equal(messages.length, 75);
  for (const { id, status } of messages) {
    assert.equal(told.has(id), status === "read");
  }
});
