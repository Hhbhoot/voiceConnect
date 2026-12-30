// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import mongoose from "mongoose";
import {
  befriend,
  connect,
  events,
  getBaseUrl,
  getDatabaseUrl,
  request,
  signUpWithCode,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

const emails = [];
let alice, bob, carol, email, storage, storageStatus, database;
let deletedFiles = [];
let uploadDelay = 0;
let round = 0;

const create = (username) =>
  signUpWithCode(emails, username, { ip: `203.0.113.${round}` });
const remove = (account, password = "secret12") =>
  request("/api/users/me/delete", { token: account.token, body: { password } });
const send = (socket, partner, message) =>
  socket.timeout(3000).emitWithAck("send-message", {
    recipientId: partner.user.id,
    message: { type: "text", content: "hi", ...message },
  });
const getJson = async (path, account) => {
  const response = await request(path, { token: account.token });
  assert.equal(response.status, 200);
  return response.json();
};
const photo = (account, name) => ({
  type: "image",
  imageUrl: `https://res.cloudinary.com/test/image/upload/v1/voiceconnect/chat/${account.user.id}/${name}.jpg`,
});
const id = (account) => new mongoose.Types.ObjectId(account.user.id);
const count = (collection, filter) =>
  database.collection(collection).countDocuments(filter);
const waitUntil = async (check) => {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await wait(20);
  }
  assert.fail("timed out");
};
const isFinished = async (account) =>
  (await count("deletions", { user: id(account) })) === 0;

before(async () => {
  storage = http.createServer(async (req, res) => {
    const raw = Buffer.concat(await req.toArray()).toString("latin1");
    if (req.method === "POST" && req.url.endsWith("/upload")) {
      await wait(uploadDelay);
      const url = "https://res.cloudinary.com/new.jpg";
      return res.end(
        JSON.stringify({ public_id: "avatars/new", secure_url: url }),
      );
    }
    const body = raw.includes("form-data") ? raw : decodeURIComponent(raw);
    if (storageStatus !== 200 || body.includes("refused")) {
      return res
        .writeHead(body.includes("refused") ? 400 : storageStatus)
        .end('{"error":{"message":"down"}}');
    }
    const file = `${req.method} ${req.url} ${body}`;
    deletedFiles.push(file);
    // The first answer for a folder says that there is more
    const isFirst = deletedFiles.filter((f) => f === file).length === 1;
    res.end(JSON.stringify({ result: "ok", deleted: {}, partial: isFirst }));
  });
  email = http.createServer(async (req, res) => {
    emails.push(JSON.parse(Buffer.concat(await req.toArray()).toString()));
    res.end("{}");
  });
  for (const server of [storage, email]) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  }
  const load = (name) => `--import ${new URL(name, import.meta.url)}`;
  await startServer({
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
    FAKE_CLOUDINARY_URL: `http://127.0.0.1:${storage.address().port}`,
    BREVO_API_KEY: "test-key",
    EMAIL_FROM: "VoiceConnect <no-reply@app.example>",
    FAKE_EMAIL_URL: `http://127.0.0.1:${email.address().port}`,
    NODE_OPTIONS: `${load("./fakeCloudinary.js")} ${load("./fakeEmailService.js")}`,
    DELETION_SETTLE_MS: "300",
    DELETION_SWEEP_MS: "200",
  });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  await stopServer();
  storage?.close();
  email?.close();
});

beforeEach(async () => {
  round += 1;
  storageStatus = 200;
  deletedFiles = [];
  const people = [`alice${round}`, `bobby${round}`, `carol${round}`];
  [alice, bob, carol] = await Promise.all(people.map(create));
  await befriend(alice, bob, carol);
});

test("nothing is left of a deleted account", async () => {
  const [aliceSocket, bobSocket] = [await connect(alice), await connect(bob)];
  const carolSocket = await connect(carol);
  await send(aliceSocket, bob, photo(alice, "mine"));
  await send(bobSocket, alice, photo(bob, "his"));
  await send(bobSocket, carol, photo(bob, "other"));
  await request(`/api/blocks/${bob.user.id}`, {
    token: alice.token,
    method: "PUT",
  });
  await request("/api/push/subscriptions", {
    token: alice.token,
    body: {
      deviceId: "a".repeat(32),
      subscription: {
        endpoint: `https://fcm.googleapis.com/fcm/send/${round}`,
        keys: { p256dh: "abc", auth: "abc" },
      },
    },
  });
  await database
    .collection("users")
    .updateOne({ _id: id(alice) }, { $set: { avatarPublicId: "avatars/a" } });
  bobSocket.received.length = 0;

  assert.equal((await remove(alice)).status, 200);
  assert.equal((await request("/api/users", alice)).status, 401);
  assert.equal((await request("/api/auth/login", loginOf(alice))).status, 401);
  // Everyone who had them in a list loads it again
  await waitForEvent(bobSocket, "contacts-changed");
  await waitForEvent(carolSocket, "contacts-changed");

  await waitUntil(() => isFinished(alice));
  const user = id(alice);
  for (const [collection, a, b] of [
    ["users", "_id"],
    ["pushsubscriptions", "user"],
    ["contacts", "requester", "recipient"],
    ["blocks", "blocker", "blocked"],
    ["messages", "sender", "recipient"],
  ]) {
    const filter = { $or: [{ [a]: user }, { [b ?? a]: user }] };
    assert.equal(await count(collection, filter), 0, collection);
  }
  // Disconnected on every device
  await waitUntil(() => !aliceSocket.connected);

  // Their files, and those they were sent. Nobody else's.
  const files = deletedFiles.join("\n");
  for (const type of ["image", "video"]) {
    const requests = deletedFiles.filter(
      (f) =>
        f.startsWith(`DELETE /v1_1/test/resources/${type}/upload`) &&
        f.includes(`prefix=voiceconnect/chat/${alice.user.id}/`),
    );
    assert.ok(requests.length >= 2, `${type}: stopped before the end`);
  }
  assert.ok(files.includes("avatars/a"));
  assert.ok(files.includes(`chat/${bob.user.id}/his`));
  assert.ok(!files.includes("other"));
  assert.ok(!files.includes(`prefix=voiceconnect/chat/${bob.user.id}`));

  // The chat of the others is as it was
  const chats = await getJson(`/api/conversations/${bob.user.id}`, bob);
  assert.deepEqual(
    chats.map((chat) => chat._id),
    [carol.user.id],
  );
  assert.deepEqual(
    (await getJson("/api/users", bob)).map((person) => person.id),
    [carol.user.id],
  );
  const sent = emails.filter(({ to }) =>
    to.includes(`alice${round}@example.com`),
  );
  assert.equal(sent.filter((m) => /was deleted/.test(m.subject)).length, 1);
});

const loginOf = ({ user }, password = "secret12") => ({
  ip: `203.0.113.${round}`,
  body: { email: `${user.username}@example.com`, password },
});

test("only with the right password", async () => {
  assert.equal(
    (await request("/api/users/me/delete", { body: {} })).status,
    401,
  );
  for (const password of ["wrong-one", "", undefined, { $ne: 1 }, "x\0"]) {
    const response = await remove(alice, password ?? null);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /password/i);
  }
  assert.equal((await request("/api/users", alice)).status, 200);
  assert.ok(await isFinished(alice));
});

test("guessing the password is limited", async () => {
  for (let i = 0; i < 10; i++) await remove(alice, "wrong-one");
  assert.equal((await remove(alice)).status, 429);
});

test("files are deleted later if the storage does not answer", async () => {
  const [aliceSocket, bobSocket] = [await connect(alice), await connect(bob)];
  await send(aliceSocket, bob);
  await send(bobSocket, alice, photo(bob, "late"));
  storageStatus = 500;
  assert.equal((await remove(alice)).status, 200);
  await waitUntil(
    async () => (await count("messages", { sender: id(alice) })) === 0,
  );
  await wait(600); // Longer than the time after which it would be finished
  assert.equal(await isFinished(alice), false);

  storageStatus = 200;
  await waitUntil(() => isFinished(alice));
  assert.ok(deletedFiles.join("\n").includes(`chat/${bob.user.id}/late`));
});

test("a deletion that was interrupted is finished", async () => {
  const socket = await connect(bob);
  await send(socket, carol);
  // As if the server had stopped right after saving that it has to be done
  await database
    .collection("deletions")
    .insertOne({ user: id(bob), createdAt: new Date(0) });
  await waitUntil(() => isFinished(bob));
  assert.equal((await request("/api/users", bob)).status, 401);
  assert.equal(await count("messages", { sender: id(bob) }), 0);
});

test("messages saved in the same moment are deleted too", async () => {
  assert.equal((await remove(alice)).status, 200);
  await database
    .collection("messages")
    .insertOne({ sender: id(bob), recipient: id(alice), content: "late" });
  await waitUntil(() => isFinished(alice));
  assert.equal(await count("messages", { recipient: id(alice) }), 0);
});

test("a call ends, and stays in the history of the other person", async () => {
  const [aliceSocket, bobSocket] = [await connect(alice), await connect(bob)];
  aliceSocket.emit("call-user", { targetUserId: bob.user.id, offer: "o" });
  await waitForEvent(bobSocket, "incoming-call");
  bobSocket.emit("answer-call", { targetUserId: alice.user.id, answer: "a" });
  await waitForEvent(aliceSocket, "call-answered");
  assert.equal((await remove(alice)).status, 200);
  await waitForEvent(bobSocket, "call-ended");
  await waitUntil(() => isFinished(alice));
  const [call] = await getJson(`/api/calls/${bob.user.id}`, bob);
  assert.equal(call.caller, null);
  assert.deepEqual(events(bobSocket, "call-unavailable"), []);
});

test("the name and the address are free again", async () => {
  await remove(alice);
  const again = await create(alice.user.username);
  assert.ok(again.token);
  assert.notEqual(again.user.id, alice.user.id);
  assert.deepEqual(await getJson("/api/users", again), []);
});

test("accounts from before token versions can be deleted", async () => {
  await database
    .collection("users")
    .updateOne({ _id: id(alice) }, { $unset: { tokenVersion: 1 } });
  assert.equal((await remove(alice)).status, 200);
});

test("nobody can keep an account from being erased", async () => {
  const bobSocket = await connect(bob);
  const long = await send(bobSocket, alice, photo(bob, "x".repeat(1000)));
  assert.equal(long.ok, false);
  await send(bobSocket, alice, photo(bob, "refused"));
  await send(bobSocket, alice, photo(bob, "fine"));
  await send(bobSocket, alice, photo(bob, "shared"));
  await send(bobSocket, carol, photo(bob, "shared"));
  await remove(alice);
  await waitUntil(() => isFinished(alice));
  const files = deletedFiles.join("\n");
  assert.ok(files.includes("/fine"));
  assert.ok(!files.includes("/shared"), "still used in another chat");
  assert.equal(await count("messages", { recipient: id(alice) }), 0);
  assert.equal(await count("messages", { recipient: id(carol) }), 1);
});

test("a photo that is uploaded meanwhile is deleted too", async () => {
  const form = new FormData();
  form.append("avatar", new Blob(["x"], { type: "image/jpeg" }), "a.jpg");
  uploadDelay = 700;
  const upload = fetch(`${getBaseUrl()}/api/users/me/avatar`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${alice.token}` },
    body: form,
  });
  await wait(100);
  assert.equal((await remove(alice)).status, 200);
  assert.equal((await upload).status, 500);
  await waitUntil(() => deletedFiles.join("\n").includes("avatars/new"));
});
