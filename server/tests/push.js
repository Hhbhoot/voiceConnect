// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import ece from "http_ece";
import { generateVAPIDKeys } from "web-push";
import {
  befriend,
  connect,
  events,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

const RING_MS = 1500;
const vapid = generateVAPIDKeys();
const devices = new Map(); // endpoint path -> device
let pushService, alice, bob, carol, aliceSocket;

const createDevice = (status = 201) => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const path = `/fcm/send/${randomBytes(12).toString("hex")}`;
  const device = {
    id: randomBytes(16).toString("hex"),
    status,
    received: [],
    ecdh,
    auth,
    subscription: {
      endpoint: `https://fcm.googleapis.com${path}`,
      keys: {
        p256dh: ecdh.getPublicKey("base64url"),
        auth: auth.toString("base64url"),
      },
    },
  };
  devices.set(path, device);
  return device;
};

const subscribe = (account, device, subscription = device.subscription) =>
  request("/api/push/subscriptions", {
    token: account.token,
    body: { deviceId: device.id, subscription },
  });

// Subscribes a new device for this account
const addDevice = async (account, status) => {
  const device = createDevice(status);
  assert.equal((await subscribe(account, device)).status, 201);
  return device;
};

const waitForPush = async (device, count = 1) => {
  for (let i = 0; i < 150; i++) {
    if (device.received.length >= count) return device.received[count - 1];
    await wait(20);
  }
  assert.fail(`expected ${count} push, got ${device.received.length}`);
};

const sendMessage = (content) =>
  aliceSocket.timeout(3000).emitWithAck("send-message", {
    recipientId: bob.user.id,
    message: { content, type: "text" },
  });
const callBob = () =>
  aliceSocket.emit("call-user", { targetUserId: bob.user.id, offer: "offer" });
const hangUp = async () => {
  aliceSocket.emit("end-call", { targetUserId: bob.user.id });
  await wait(150);
};

before(async () => {
  pushService = http.createServer(async (req, res) => {
    const device = devices.get(req.url);
    const body = Buffer.concat(await req.toArray());
    const data = ece.decrypt(body, {
      version: "aes128gcm",
      privateKey: device.ecdh,
      authSecret: device.auth,
    });
    device.received.push({ ...JSON.parse(data), headers: req.headers });
    res.writeHead(device.status).end();
  });
  pushService.listen(0, "127.0.0.1");
  await once(pushService, "listening");

  await startServer({
    CALL_RING_TIMEOUT_MS: String(RING_MS),
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:test@example.com",
    FAKE_PUSH_URL: `http://127.0.0.1:${pushService.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakePushService.js", import.meta.url)}`,
  });
  alice = await (await signUp("alice")).json();
  carol = await (await signUp("carol")).json();
  aliceSocket = await connect(alice);
});

// A new Bob for every test, with no devices and the app closed
let round = 0;
beforeEach(async () => {
  round += 1;
  aliceSocket.received.length = 0;
  bob = await (await signUp(`bobby${round}`)).json();
  await befriend(alice, bob);
  aliceSocket.received.length = 0;
});

after(async () => {
  await stopServer();
  pushService.close();
});

test("a message reaches every device when the app is closed", async () => {
  const phone = await addDevice(bob);
  const laptop = await addDevice(bob);
  await sendMessage("hello there");
  for (const device of [phone, laptop]) {
    const push = await waitForPush(device);
    assert.equal(push.title, "alice");
    assert.equal(push.body, "hello there");
    assert.equal(push.url, `/chat?user=${alice.user.id}`);
    assert.equal(push.headers.urgency, "high");
    assert.equal(push.headers.topic, alice.user.id);
    assert.match(push.headers.authorization, /^vapid t=/);
  }
});

test("a message comes with the number of unread messages", async () => {
  await befriend(carol, bob);
  const carolSocket = await connect(carol);
  await carolSocket.timeout(3000).emitWithAck("send-message", {
    recipientId: bob.user.id,
    message: { content: "from carol", type: "text" },
  });
  const phone = await addDevice(bob);
  await sendMessage("one");
  assert.equal((await waitForPush(phone)).unreadCount, 2);

  // Those of blocked people do not count
  await request(`/api/blocks/${carol.user.id}`, {
    method: "PUT",
    token: bob.token,
  });
  await sendMessage("two");
  assert.equal((await waitForPush(phone, 2)).unreadCount, 2);
  carolSocket.disconnect();
});

test("groups notify everyone but the sender", async () => {
  const phone = await addDevice(bob);
  const own = await addDevice(alice);
  const created = await request("/api/groups", {
    token: alice.token,
    body: { name: "Weekend", memberIds: [bob.user.id] },
  });
  const { id } = await created.json();
  const added = await waitForPush(phone);
  assert.equal(added.title, "Weekend");
  assert.equal(added.body, "alice added you to this group");

  await sendMessage("private");
  await waitForPush(phone, 2);
  await aliceSocket.timeout(3000).emitWithAck("send-group-message", {
    groupId: id,
    message: { content: "hello all", type: "text" },
  });
  const push = await waitForPush(phone, 3);
  assert.equal(push.title, "Weekend");
  assert.equal(push.body, "alice: hello all");
  assert.equal(push.url, `/group?id=${id}`);
  assert.equal(push.unreadCount, 2); // With the private one
  await wait(200);
  assert.equal(own.received.length, 0);
  await request(`/api/push/subscriptions/${own.id}`, {
    method: "DELETE",
    token: alice.token,
  });
});

test("muted people and groups send nothing and do not count", async () => {
  await befriend(carol, bob);
  const carolSocket = await connect(carol);
  const created = await request("/api/groups", {
    token: alice.token,
    body: { name: "Noisy", memberIds: [bob.user.id] },
  });
  const { id: groupId } = await created.json();
  const setMuted = (id, method) =>
    request(`/api/mutes/${id}`, { method, token: bob.token });
  await setMuted(alice.user.id, "PUT");
  await setMuted(groupId, "PUT");

  const phone = await addDevice(bob);
  const writeInGroup = () =>
    aliceSocket.timeout(3000).emitWithAck("send-group-message", {
      groupId,
      message: { content: "in the group", type: "text" },
    });
  const writeAsCarol = () =>
    carolSocket.timeout(3000).emitWithAck("send-message", {
      recipientId: bob.user.id,
      message: { content: "from carol", type: "text" },
    });
  await sendMessage("muted");
  await writeInGroup();
  // Reactions of muted people neither
  const { message } = await (await connect(bob))
    .timeout(3000)
    .emitWithAck("send-message", {
      recipientId: alice.user.id,
      message: { content: "to alice", type: "text" },
    });
  await request(`/api/messages/${message.id}/reaction`, {
    method: "PUT",
    token: alice.token,
    body: { emoji: "👍" },
  });
  await wait(200);
  await writeAsCarol();
  const push = await waitForPush(phone);
  assert.equal(push.body, "from carol");
  assert.equal(push.unreadCount, 1);

  // Calls still ring
  await callBob();
  assert.equal((await waitForPush(phone, 2)).type, "call");
  await hangUp();
  const { length } = phone.received;

  await setMuted(groupId, "DELETE");
  await writeInGroup();
  const next = await waitForPush(phone, length + 1);
  assert.equal(next.body, "alice: in the group");
  assert.equal(next.unreadCount, 3); // Both in the group, and Carol's
  carolSocket.disconnect();
});

test("a first reaction in a group notifies the sender once", async () => {
  const phone = await addDevice(alice);
  const created = await request("/api/groups", {
    token: alice.token,
    body: { name: "Weekend", memberIds: [bob.user.id] },
  });
  const { id } = await created.json();
  const { message } = await aliceSocket
    .timeout(3000)
    .emitWithAck("send-group-message", {
      groupId: id,
      message: { content: "party!", type: "text" },
    });
  const react = (account, emoji) =>
    request(`/api/groups/${id}/messages/${message.id}/reaction`, {
      method: "PUT",
      token: account.token,
      body: { emoji },
    });
  await react(bob, "🎉");
  await react(bob, "👍");
  await react(alice, "👍"); // To the own message
  const push = await waitForPush(phone);
  assert.equal(push.title, "Weekend");
  assert.equal(push.body, `${bob.user.username} reacted 🎉 to "party!"`);
  assert.equal(push.url, `/group?id=${id}`);
  await wait(200);
  assert.equal(phone.received.length, 1);
  await request(`/api/push/subscriptions/${phone.id}`, {
    method: "DELETE",
    token: alice.token,
  });
});

test("a first reaction notifies the sender once", async () => {
  const phone = await addDevice(bob);
  const bobSocket = await connect(bob);
  const { message } = await bobSocket
    .timeout(3000)
    .emitWithAck("send-message", {
      recipientId: alice.user.id,
      message: { content: "party!", type: "text" },
    });
  bobSocket.disconnect();
  const react = (method, body) =>
    request(`/api/messages/${message.id}/reaction`, {
      method,
      token: alice.token,
      body,
    });
  await react("PUT", { emoji: "🎉" });
  const push = await waitForPush(phone);
  assert.equal(push.title, "alice");
  assert.equal(push.body, 'Reacted 🎉 to "party!"');
  await react("DELETE");
  await react("PUT", { emoji: "👍" });
  await wait(200);
  assert.equal(phone.received.length, 1);
});

test("long messages are shortened without cutting emoji", async () => {
  const phone = await addDevice(bob);
  await sendMessage("😀".repeat(300));
  assert.equal((await waitForPush(phone)).body, `${"😀".repeat(120)}…`);
});

test("only devices not showing the app are notified", async () => {
  const phone = await addDevice(bob);
  const laptop = await addDevice(bob);
  const socket = await connect(bob, bob.user, {
    deviceId: laptop.id,
    visible: true,
  });
  await sendMessage("one");
  await waitForPush(phone);
  assert.equal(laptop.received.length, 0);

  // The laptop's tab goes to the background
  socket.emit("visibility", { visible: false });
  await wait(50);
  await sendMessage("two");
  assert.equal((await waitForPush(laptop)).body, "two");
  socket.disconnect();
});

test("a call rings a closed app and can be answered from it", async () => {
  const phone = await addDevice(bob);
  const tablet = await addDevice(bob);
  callBob();
  const push = await waitForPush(phone);
  assert.equal(push.type, "call");
  assert.equal(push.title, "alice is calling");
  assert.equal(events(aliceSocket, "call-unavailable").length, 0);

  // Tapping the notification opens the app
  const socket = await connect(bob, bob.user, {
    deviceId: phone.id,
    visible: true,
  });
  const call = await waitForEvent(socket, "incoming-call");
  assert.equal(call.offer, "offer");
  assert.equal(events(socket, "incoming-call").length, 1);
  socket.emit("answer-call", { targetUserId: alice.user.id, answer: "yes" });
  await waitForEvent(aliceSocket, "call-answered");

  // The other device stops ringing
  assert.equal((await waitForPush(tablet, 2)).type, "call-over");
  assert.equal(phone.received.length, 1);
  socket.disconnect();
  await hangUp();
});

test("an unanswered call becomes a missed call notification", async () => {
  const phone = await addDevice(bob);
  callBob();
  const ringing = await waitForPush(phone);
  await hangUp();
  const missed = await waitForPush(phone, 2);
  assert.equal(missed.type, "missed-call");
  assert.equal(missed.title, "Missed call from alice");
  // Same tag and topic, so it replaces the ringing notification
  assert.equal(missed.tag, ringing.tag);
  assert.equal(missed.headers.topic, ringing.headers.topic);

  callBob();
  assert.equal((await waitForPush(phone, 3)).type, "call");
  assert.equal((await waitForPush(phone, 4)).type, "missed-call");
  const { reason } = await waitForEvent(aliceSocket, "call-unavailable");
  assert.equal(reason, "no-answer");
});

test("without a reachable device the user is offline", async () => {
  const removed = await addDevice(bob, 410); // Browser was uninstalled
  callBob();
  const { reason } = await waitForEvent(aliceSocket, "call-unavailable");
  assert.equal(reason, "offline");

  // The server forgets devices that are gone
  await sendMessage("anyone?");
  await wait(200);
  assert.equal(removed.received.length, 1);
});

const changeBlock = async (method) => {
  const { status } = await request(`/api/blocks/${alice.user.id}`, {
    method,
    token: bob.token,
  });
  assert.equal(status, 200);
};

test("a blocked person causes no notifications", async () => {
  const phone = await addDevice(bob);
  await changeBlock("PUT");
  assert.equal((await sendMessage("hello?")).ok, true);
  callBob();
  await wait(100);
  await hangUp();
  callBob();
  const { reason } = await waitForEvent(aliceSocket, "call-unavailable");
  assert.equal(reason, "no-answer");
  await wait(300);
  assert.equal(phone.received.length, 0);

  await changeBlock("DELETE");
  await sendMessage("hello again");
  assert.equal((await waitForPush(phone)).body, "hello again");
  callBob();
  assert.equal((await waitForPush(phone, 2)).type, "call");
  await hangUp();
});

test("blocking the caller stops the ringing on every device", async () => {
  const phone = await addDevice(bob);
  callBob();
  assert.equal((await waitForPush(phone)).type, "call");
  await wait(100);
  await changeBlock("PUT");
  await waitForEvent(aliceSocket, "call-ended");
  const push = await waitForPush(phone, 2);
  assert.equal(push.type, "call-over");
  assert.equal(push.silent, true);
  await wait(300);
  assert.equal(phone.received.length, 2);
});

test("devices can be turned off, only by their owner", async () => {
  const phone = await addDevice(bob);
  const remove = (token) =>
    request(`/api/push/subscriptions/${phone.id}`, { method: "DELETE", token });
  assert.equal((await remove()).status, 401);
  await remove(alice.token);
  await sendMessage("still on");
  await waitForPush(phone);

  assert.equal((await remove(bob.token)).status, 200);
  await sendMessage("off");
  await wait(200);
  assert.equal(phone.received.length, 1);
});

test("a shared browser only notifies the last person who used it", async () => {
  const shared = await addDevice(bob);
  assert.equal((await subscribe(alice, shared)).status, 201);
  await sendMessage("for bob only");
  await wait(200);
  assert.equal(shared.received.length, 0);
  await request(`/api/push/subscriptions/${shared.id}`, {
    method: "DELETE",
    token: alice.token,
  });
});

test("only real push services are accepted", async () => {
  const device = createDevice();
  for (const endpoint of [
    "http://fcm.googleapis.com/fcm/send/x",
    "https://localhost/x",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com.example/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user@fcm.googleapis.com/x",
    "not a url",
  ]) {
    const { status } = await subscribe(bob, device, {
      ...device.subscription,
      endpoint,
    });
    assert.equal(status, 400, endpoint);
  }
  assert.equal((await request("/api/push/key")).status, 401);
  const key = await request("/api/push/key", { token: bob.token });
  assert.deepEqual(await key.json(), { publicKey: vapid.publicKey });
});

test("a contact request and the answer to it notify", async () => {
  const [bobPhone, carolPhone] = [await addDevice(bob), await addDevice(carol)];
  await befriend(carol, bob);
  const asked = await waitForPush(bobPhone);
  assert.equal(asked.title, "carol");
  assert.equal(asked.body, "Wants to add you as a contact");
  assert.equal(asked.url, "/dashboard");
  assert.equal(asked.unreadCount, undefined);
  const accepted = await waitForPush(carolPhone);
  assert.equal(accepted.title, `bobby${round}`);
  assert.equal(accepted.body, "Accepted your contact request");
  await wait(150);
  assert.equal(bobPhone.received.length, 1);
});
