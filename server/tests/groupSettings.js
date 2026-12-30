// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import mongoose from "mongoose";
import { call, createGroup, find, id } from "./groupHelpers.js";
import {
  befriend,
  connect,
  events,
  getBaseUrl,
  getDatabaseUrl,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

const storage = {
  uploads: 0,
  deleted: [],
  isDown: false,
  deleteError: 0, // The status it answers to deletions
  delay: 0,
};
let server, database, alice, bob, carol, bobSocket, carolSocket, group;

const setPhoto = async (account, group, type = "image/jpeg") => {
  const form = new FormData();
  form.append("avatar", new Blob(["photo"], { type }), "photo.jpg");
  const response = await fetch(
    `${getBaseUrl()}/api/groups/${group.id}/avatar`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${account.token}` },
      body: form,
    },
  );
  return { status: response.status, data: await response.json() };
};
const removePhoto = (account, group) =>
  call(account, "DELETE", `/${group.id}/avatar`);
const rename = (account, group, name) =>
  call(account, "PATCH", `/${group.id}`, { name });
const leave = (account, group) =>
  call(account, "DELETE", `/${group.id}/members/${account.user.id}`);
const mutes = async (account) =>
  (await request("/api/mutes", { token: account.token })).json();
const setMuted = (account, chatId, method = "PUT") =>
  request(`/api/mutes/${chatId}`, { method, token: account.token });

before(async () => {
  server = http.createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray()).toString("latin1");
    if (storage.isDown) {
      return res.writeHead(500).end('{"error":{"message":"down"}}');
    }
    if (!req.url.endsWith("/upload")) {
      if (storage.deleteError) {
        storage.refused += 1;
        res.writeHead(storage.deleteError);
        return res.end('{"error":{"message":"refused"}}');
      }
      const file = body.match(/voiceconnect\/avatars\/photo\d+/)?.[0];
      storage.deleted.push(file);
      return res.end('{"result":"ok"}');
    }
    const publicId = `voiceconnect/avatars/photo${++storage.uploads}`;
    await wait(storage.delay);
    res.end(
      JSON.stringify({
        public_id: publicId,
        secure_url: `https://res.cloudinary.com/test/${publicId}.jpg`,
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  await startServer({
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
    FAKE_CLOUDINARY_URL: `http://127.0.0.1:${server.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeCloudinary.js", import.meta.url)}`,
    DELETION_SWEEP_MS: "300",
    DELETION_SETTLE_MS: "300",
  });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
  [alice, bob, carol] = await Promise.all(
    ["alice", "bobby", "carol"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  await befriend(alice, bob, carol);
  [bobSocket, carolSocket] = await Promise.all([connect(bob), connect(carol)]);
});
beforeEach(async () => {
  group = await createGroup(alice, [bob]);
  await wait(50);
  Object.assign(storage, {
    deleted: [],
    refused: 0,
    isDown: false,
    deleteError: 0,
    delay: 0,
  });
  bobSocket.received.length = 0;
  carolSocket.received.length = 0;
});
after(async () => {
  await database?.close();
  await stopServer();
  server?.close();
});

test("an admin renames a group for everyone", async () => {
  const { status, data } = await rename(alice, group, "  Summer  ");
  assert.equal(status, 200);
  assert.equal(data.name, "Summer");
  assert.equal(data.members.length, 2);
  assert.deepEqual(await waitForEvent(bobSocket, "groups-changed"), {});
  assert.equal((await find(bob, group)).name, "Summer");
  assert.deepEqual(events(carolSocket, "groups-changed"), []);

  // The same name disturbs nobody
  bobSocket.received.length = 0;
  assert.equal((await rename(alice, group, "Summer")).status, 200);
  await wait(50);
  assert.deepEqual(events(bobSocket, "groups-changed"), []);

  assert.equal((await rename(bob, group, "x")).status, 403);
  assert.equal((await rename(carol, group, "x")).status, 404);
  assert.equal((await rename(alice, { id: "nonsense" }, "x")).status, 404);
  for (const name of ["", "  ", "x".repeat(51), undefined, { $ne: 1 }]) {
    assert.equal((await rename(alice, group, name)).status, 400);
  }
  assert.equal((await find(bob, group)).name, "Summer");
});

test("an admin sets, replaces and removes the photo", async () => {
  assert.equal((await find(bob, group)).avatar, undefined);
  const first = await setPhoto(alice, group);
  assert.equal(first.status, 200);
  assert.match(first.data.avatar, /avatars\/photo\d+\.jpg$/);
  assert.ok(!JSON.stringify(first.data).includes("avatarPublicId"));
  assert.deepEqual(await waitForEvent(bobSocket, "groups-changed"), {});
  assert.equal((await find(bob, group)).avatar, first.data.avatar);

  const second = await setPhoto(alice, group);
  assert.notEqual(second.data.avatar, first.data.avatar);
  await wait(50);
  assert.equal(storage.deleted.length, 1);
  assert.ok(first.data.avatar.includes(storage.deleted[0]));

  assert.equal((await removePhoto(bob, group)).status, 403);
  assert.equal((await removePhoto(carol, group)).status, 404);
  const removed = await removePhoto(alice, group);
  assert.equal(removed.status, 200);
  assert.equal(removed.data.avatar, undefined);
  assert.equal((await removePhoto(alice, group)).status, 200); // Again
  await wait(50);
  assert.equal(storage.deleted.length, 2);
});

test("nobody else can store a photo", async () => {
  const { uploads } = storage;
  assert.equal((await setPhoto(bob, group)).status, 403);
  assert.equal((await setPhoto(carol, group)).status, 404);
  assert.equal((await setPhoto(alice, { id: "nonsense" })).status, 404);
  assert.equal((await setPhoto(alice, group, "image/svg+xml")).status, 400);
  assert.equal(storage.uploads, uploads);
});

test("a photo that cannot be used is not kept", async () => {
  // Dismissed as admin while it is on its way
  await call(alice, "PUT", `/${group.id}/members/${bob.user.id}/admin`);
  storage.delay = 400;
  const uploading = setPhoto(bob, group);
  await wait(150);
  await call(alice, "DELETE", `/${group.id}/members/${bob.user.id}/admin`);
  assert.equal((await uploading).status, 403);
  await wait(50);
  assert.equal(storage.deleted.length, 1);
  assert.equal((await find(alice, group)).avatar, undefined);

  storage.isDown = true;
  assert.equal((await setPhoto(alice, group)).status, 500);
  assert.equal((await find(alice, group)).avatar, undefined);
});

test("of several photos at once, only the one in use is kept", async () => {
  storage.delay = 50;
  const answers = await Promise.all(
    [1, 2, 3].map(() => setPhoto(alice, group)),
  );
  assert.ok(answers.every(({ status }) => status === 200));
  await wait(100);
  const { avatar } = await find(bob, group);
  assert.equal(new Set(storage.deleted).size, 2);
  assert.ok(!storage.deleted.some((file) => avatar.includes(`${file}.`)));
});

const until = async (isDone) => {
  for (let i = 0; i < 150 && !(await isDone()); i++) await wait(20);
  assert.ok(await isDone());
};
const countNotes = () => database.collection("unusedphotos").countDocuments();
const isStored = async (group) =>
  (await database
    .collection("groups")
    .countDocuments({ _id: id(group.id) })) === 1;

test("a photo that could not be deleted is deleted later", async () => {
  const first = await setPhoto(alice, group);
  storage.deleteError = 500;
  const second = await setPhoto(alice, group);
  assert.equal((await removePhoto(alice, group)).status, 200);
  const third = await setPhoto(alice, group);
  // Dismissed as admin while it is on its way
  await call(alice, "PUT", `/${group.id}/members/${bob.user.id}/admin`);
  storage.delay = 300;
  const uploading = setPhoto(bob, group);
  await wait(100);
  await call(alice, "DELETE", `/${group.id}/members/${bob.user.id}/admin`);
  assert.equal((await uploading).status, 403);
  await wait(50);
  assert.deepEqual(storage.deleted, []);

  storage.deleteError = 0;
  await until(async () => (await countNotes()) === 0);
  const deleted = new Set(storage.deleted);
  assert.equal(deleted.size, 3);
  for (const { data } of [first, second]) {
    assert.ok([...deleted].some((file) => data.avatar.endsWith(`${file}.jpg`)));
  }
  const { avatar } = await find(bob, group);
  assert.equal(avatar, third.data.avatar);
  assert.ok(![...deleted].some((file) => avatar.endsWith(`${file}.jpg`)));
});

test("a noted photo that is in use stays", async () => {
  const { data } = await setPhoto(alice, group);
  const publicId = data.avatar.match(/voiceconnect.*(?=\.jpg)/)[0];
  await until(async () => (await countNotes()) === 0);
  // As if the database's answer to the change got lost
  await database
    .collection("unusedphotos")
    .insertOne({ publicId, notedAt: new Date(0) });
  await until(async () => (await countNotes()) === 0);
  assert.deepEqual(storage.deleted, []);
});

test("a photo that can never be deleted holds nothing up", async () => {
  await setPhoto(alice, group);
  storage.deleteError = 400;
  await setPhoto(alice, group);
  await until(async () => (await countNotes()) === 0);
  await leave(bob, group);
  await leave(alice, group);
  await until(async () => !(await isStored(group)));
  assert.equal(storage.refused, 2);
});

test("the photo of a group everyone left is erased", async () => {
  const { data } = await setPhoto(alice, group);
  await leave(bob, group);
  storage.isDown = true;
  await leave(alice, group);
  await wait(100);
  assert.deepEqual(storage.deleted, []);
  storage.isDown = false; // The next sweep finishes it
  const filter = { _id: id(group.id) };
  for (let i = 0; i < 100; i++) {
    if (!(await database.collection("groups").countDocuments(filter))) break;
    await wait(20);
  }
  assert.equal(await database.collection("groups").countDocuments(filter), 0);
  assert.ok(data.avatar.includes(storage.deleted[0]));
});

test("people mute and unmute people and groups for themselves", async () => {
  assert.deepEqual(await mutes(bob), []);
  for (const chatId of [group.id, group.id, alice.user.id.toUpperCase()]) {
    assert.equal((await setMuted(bob, chatId)).status, 200);
  }
  assert.deepEqual(await mutes(bob), [group.id, alice.user.id]);
  assert.deepEqual(await mutes(alice), []);
  await waitForEvent(bobSocket, "mutes-changed");
  assert.deepEqual(events(carolSocket, "mutes-changed"), []);
  // Nobody can find out
  for (const account of [alice, bob]) {
    for (const path of ["/api/groups", "/api/users", "/api/users/me"]) {
      const response = await request(path, { token: account.token });
      assert.ok(!/muted/i.test(await response.text()));
    }
  }

  assert.equal((await setMuted(bob, group.id, "DELETE")).status, 200);
  assert.equal((await setMuted(bob, group.id, "DELETE")).status, 200);
  assert.deepEqual(await mutes(bob), [alice.user.id]);
  await setMuted(bob, alice.user.id, "DELETE");

  assert.equal((await setMuted(carol, group.id)).status, 404); // Not a member
  assert.equal((await setMuted(bob, bob.user.id)).status, 404);
  assert.equal((await setMuted(bob, "nonsense")).status, 400);
  assert.equal((await request("/api/mutes")).status, 401);
});

test("someone who is added again starts unmuted", async () => {
  await setMuted(bob, group.id);
  await leave(bob, group);
  await call(alice, "POST", `/${group.id}/members`, {
    memberIds: [bob.user.id],
  });
  assert.deepEqual(await mutes(bob), []);
});

test("a deleted account is forgotten", async () => {
  const gina = await (await signUp("gina1")).json();
  await befriend(gina, bob);
  await setMuted(bob, gina.user.id);
  await request("/api/users/me/delete", {
    token: gina.token,
    body: { password: "secret12" },
  });
  for (let i = 0; i < 100 && (await mutes(bob)).length > 0; i++) await wait(20);
  assert.deepEqual(await mutes(bob), []);
});
