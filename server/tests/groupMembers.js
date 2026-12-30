// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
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

let alice, bob, carol, dave, sockets, storage, database;
let deletedFiles = [];
let isStorageDown = false;

const add = (account, group, people) =>
  call(account, "POST", `/${group.id}/members`, {
    memberIds: people.map(({ user }) => user.id),
  });
const remove = (account, group, person) =>
  call(account, "DELETE", `/${group.id}/members/${person.user.id}`);
const setAdmin = (account, group, person, method = "PUT") =>
  call(account, method, `/${group.id}/members/${person.user.id}/admin`);
const membersOf = async (account, group) =>
  (await find(account, group)).members.map(({ username, isAdmin }) =>
    isAdmin ? `${username}*` : username,
  );
const block = (account, person, method = "PUT") =>
  request(`/api/blocks/${person.user.id}`, { method, token: account.token });
const waitUntil = async (check) => {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await wait(20);
  }
  assert.fail("timed out");
};
const photo = (account, name) => ({
  type: "image",
  imageUrl: `https://res.cloudinary.com/test/image/upload/v1/voiceconnect/chat/${account.user.id}/${name}.jpg`,
});

before(async () => {
  storage = http.createServer(async (req, res) => {
    const raw = Buffer.concat(await req.toArray()).toString("latin1");
    if (isStorageDown) {
      return res.writeHead(500).end('{"error":{"message":"down"}}');
    }
    deletedFiles.push(
      raw.includes("form-data") ? raw : decodeURIComponent(raw),
    );
    res.end('{"result":"ok"}');
  });
  storage.listen(0, "127.0.0.1");
  await once(storage, "listening");
  await startServer({
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
    FAKE_CLOUDINARY_URL: `http://127.0.0.1:${storage.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeCloudinary.js", import.meta.url)}`,
    DELETION_SWEEP_MS: "300",
  });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
  [alice, bob, carol, dave] = await Promise.all(
    ["alice", "bobby", "carol", "david"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  // Bob knows Dave, Alice does not
  await befriend(alice, bob);
  await befriend(alice, carol);
  await befriend(bob, dave);
  const all = await Promise.all(
    [alice, bob, carol, dave].map((a) => connect(a)),
  );
  sockets = { alice: all[0], bob: all[1], carol: all[2], dave: all[3] };
});
beforeEach(() => {
  for (const socket of Object.values(sockets)) socket.received.length = 0;
  deletedFiles = [];
});
after(async () => {
  await database?.close();
  await stopServer();
  storage?.close();
});

test("an admin adds contacts, who see nothing from before", async () => {
  const group = await createGroup(alice, [bob]);
  const { message: old } = await send(sockets.alice, group, { content: "old" });
  await wait(10);
  sockets.bob.received.length = 0;
  const { status, data } = await add(alice, group, [carol, bob]);
  assert.equal(status, 200);
  assert.equal(data.members.length, 3);
  assert.deepEqual(await waitForEvent(sockets.carol, "groups-changed"), {
    added: { id: group.id, name: "Weekend", by: "alice" },
  });
  assert.deepEqual(await waitForEvent(sockets.bob, "groups-changed"), {});
  assert.deepEqual(await history(carol, group), []);
  const seen = await find(carol, group);
  assert.equal(seen.lastMessage, undefined);
  assert.equal(seen.unreadCount, 0);

  // Nor through a reply, live or loaded, nor by its id
  const content = "answer";
  await send(sockets.bob, group, { content, replyTo: old.id });
  const live = await waitForEvent(sockets.carol, "group-message");
  assert.deepEqual(live.replyTo, { id: old.id, isDeleted: true });
  const [loaded] = await history(carol, group);
  assert.deepEqual(loaded.replyTo, { id: old.id, isDeleted: true });
  const forAlice = events(sockets.alice, "group-message").at(-1);
  assert.equal(forAlice.replyTo.content, "old");
  assert.equal(forAlice.replyTo.senderName, "alice");
  const path = `/${group.id}/messages/${old.id}/reaction`;
  assert.equal((await call(carol, "PUT", path, { emoji: "👍" })).status, 404);
  const own = await send(sockets.carol, group, { replyTo: old.id });
  assert.equal(own.ok, true);
  assert.equal(own.message.replyTo, undefined);
});

test("only admins change who is in a group", async () => {
  const group = await createGroup(alice, [bob, carol]);
  for (const [account, status] of [
    [bob, 403],
    [dave, 404],
  ]) {
    assert.equal((await add(account, group, [dave])).status, status);
    assert.equal((await remove(account, group, carol)).status, status);
    assert.equal((await setAdmin(account, group, carol)).status, status);
    const dismissed = await setAdmin(account, group, alice, "DELETE");
    assert.equal(dismissed.status, status);
  }
  assert.deepEqual(await membersOf(alice, group), ["alice*", "bobby", "carol"]);
  const { status } = await add(dave, { id: "nothing" }, [bob]);
  assert.equal(status, 404);
});

test("only contacts without a block can be added", async () => {
  const group = await createGroup(alice, [bob]);
  const stranger = await add(alice, group, [dave, carol]);
  assert.equal(stranger.status, 403);
  assert.deepEqual(stranger.data.refused, [dave.user.id]);
  for (const [a, b] of [
    [alice, carol],
    [carol, alice],
  ]) {
    await block(a, b);
    assert.equal((await add(alice, group, [carol])).status, 403);
    await block(a, b, "DELETE");
  }
  for (const memberIds of [undefined, [], "all", [{ $ne: 1 }], ["x"]]) {
    const path = `/${group.id}/members`;
    assert.equal((await call(alice, "POST", path, { memberIds })).status, 400);
  }
  assert.deepEqual(await membersOf(alice, group), ["alice*", "bobby"]);
});

test("a group never gets more than 50 people", async () => {
  const group = await createGroup(alice, [bob]);
  const fill = (count) =>
    database.collection("groups").updateOne(
      { _id: id(group.id) },
      {
        $push: {
          members: {
            $each: Array.from({ length: count }, () => ({
              user: id(randomBytes(12).toString("hex")),
              isAdmin: false,
              joinedAt: new Date(),
            })),
          },
        },
      },
    );
  await fill(47); // 49 now
  await setAdmin(alice, group, bob);
  // Both at once, with room for one
  const answers = await Promise.all([
    add(alice, group, [carol]),
    add(bob, group, [dave]),
  ]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 400]);
  const { members } = await database
    .collection("groups")
    .findOne({ _id: id(group.id) });
  assert.equal(members.length, 50);
});

test("two people added at the same moment are both in, once", async () => {
  const group = await createGroup(alice, [bob]);
  await setAdmin(alice, group, bob);
  const answers = await Promise.all([
    add(alice, group, [carol]),
    add(alice, group, [carol]),
    add(bob, group, [dave]),
  ]);
  assert.deepEqual(
    answers.map(({ status }) => status),
    [200, 200, 200],
  );
  const names = await membersOf(alice, group);
  assert.deepEqual(names.sort(), ["alice*", "bobby*", "carol", "david"]);
});

test("an admin removes someone, who can no longer do anything", async () => {
  const group = await createGroup(alice, [bob, carol]);
  const { message } = await send(sockets.bob, group, { content: "by bob" });
  await wait(30); // Its event comes after the answer
  for (const socket of Object.values(sockets)) socket.received.length = 0;
  assert.equal((await remove(alice, group, bob)).status, 200);
  assert.deepEqual(await waitForEvent(sockets.bob, "groups-changed"), {
    removed: { id: group.id, name: "Weekend", by: "alice" },
  });
  assert.deepEqual(await waitForEvent(sockets.carol, "groups-changed"), {});
  assert.equal(await find(bob, group), undefined);
  await send(sockets.alice, group, { content: "secret" });
  await wait(100);
  assert.deepEqual(events(sockets.bob, "group-message"), []);
  assert.equal((await send(sockets.bob, group)).ok, false);
  const path = `/${group.id}/messages`;
  assert.equal((await call(bob, "GET", path)).status, 404);
  const own = `${path}/${message.id}`;
  const edit = await call(bob, "PATCH", own, { content: "x" });
  assert.equal(edit.status, 404);
  assert.equal((await call(bob, "DELETE", own)).status, 404);
  // The others keep what Bob wrote
  const [first] = await history(carol, group);
  assert.deepEqual([first.senderName, first.content], ["bobby", "by bob"]);
  // Again, on another device
  assert.equal((await remove(alice, group, bob)).status, 200);

  // Back again: like someone new
  await wait(5);
  assert.equal((await add(alice, group, [bob])).status, 200);
  assert.deepEqual(await history(bob, group), []);
});

test("whoever made a group cannot look into it after leaving", async () => {
  const options = { clientId: "made-once" };
  const group = await createGroup(alice, [bob], options);
  await setAdmin(alice, group, bob);
  await remove(bob, group, alice);
  await send(sockets.bob, group, { content: "secret" });
  const response = await request("/api/groups", {
    token: alice.token,
    body: { name: "Weekend", memberIds: [bob.user.id], ...options },
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: "This group was already created",
  });
});

test("nothing reaches someone who is removed at the same moment", async () => {
  const group = await createGroup(alice, [bob, carol]);
  for (let round = 0; round < 5; round++) {
    const sending = Array.from({ length: 15 }, () =>
      send(sockets.carol, group, { content: "x" }),
    );
    let isOut = false;
    let late = 0;
    const count = ({ groupId }) => {
      if (isOut && groupId === group.id) late++;
    };
    await remove(alice, group, bob);
    await wait(30); // Those on their way when the answer was sent
    isOut = true;
    sockets.bob.on("group-message", count);
    await Promise.all([...sending, send(sockets.carol, group)]);
    await wait(50);
    sockets.bob.off("group-message", count);
    assert.equal(late, 0);
    await add(alice, group, [bob]);
  }
});

test("a photo that is also used elsewhere stays", async () => {
  const [group, other] = await Promise.all([
    createGroup(alice, [bob]),
    createGroup(alice, [bob]),
  ]);
  const { message } = await send(sockets.alice, group, photo(alice, "both"));
  const { message: second } = await send(
    sockets.alice,
    other,
    photo(alice, "both"),
  );
  await call(alice, "DELETE", `/${group.id}/messages/${message.id}`);
  await wait(100);
  assert.deepEqual(deletedFiles, []);
  await call(alice, "DELETE", `/${other.id}/messages/${second.id}`);
  await waitUntil(() => deletedFiles.length === 1);
});

test("admins can make others admins and dismiss them", async () => {
  const group = await createGroup(alice, [bob, carol]);
  const made = await setAdmin(alice, group, bob);
  assert.equal(made.status, 200);
  assert.equal(made.data.members[1].isAdmin, true);
  assert.deepEqual(await waitForEvent(sockets.bob, "groups-changed"), {
    added: { id: group.id, name: "Weekend", by: "alice" },
  });
  await wait(50);
  assert.deepEqual(events(sockets.bob, "groups-changed").at(-1), {
    madeAdmin: { id: group.id, name: "Weekend" },
  });
  assert.equal((await setAdmin(bob, group, alice, "DELETE")).status, 200);
  assert.deepEqual(await membersOf(bob, group), ["alice", "bobby*", "carol"]);
  assert.equal((await setAdmin(alice, group, carol)).status, 403);
  assert.equal((await setAdmin(bob, group, bob, "DELETE")).status, 400);
  assert.equal((await setAdmin(bob, group, dave)).status, 404);
  assert.equal((await setAdmin(bob, group, { user: { id: "x" } })).status, 400);
});

test("two admins who dismiss each other leave one admin", async () => {
  for (let i = 0; i < 8; i++) {
    const group = await createGroup(alice, [bob]);
    await setAdmin(alice, group, bob);
    await Promise.all([
      setAdmin(alice, group, bob, "DELETE"),
      setAdmin(bob, group, alice, "DELETE"),
    ]);
    const admins = (await membersOf(alice, group)).filter((m) => /\*/.test(m));
    assert.equal(admins.length, 1);
    // Keeps the number of new groups per hour low
    await database.collection("groups").deleteOne({ _id: id(group.id) });
  }
});

test("everyone can leave, and there is always an admin", async () => {
  const group = await createGroup(bob, [alice, dave]);
  assert.equal((await remove(bob, group, bob)).status, 200);
  assert.equal(await find(bob, group), undefined);
  assert.deepEqual(await membersOf(alice, group), ["alice*", "david"]);
  await wait(50);
  assert.deepEqual(events(sockets.alice, "groups-changed").at(-1), {
    madeAdmin: { id: group.id, name: "Weekend" },
  });
  assert.deepEqual(events(sockets.dave, "groups-changed").at(-1), {});
  // The answer got lost
  assert.equal((await remove(bob, group, bob)).status, 200);
  // A normal member changes nothing for the admin
  assert.equal((await remove(dave, group, dave)).status, 200);
  assert.deepEqual(await membersOf(alice, group), ["alice*"]);
});

test("a group everyone left is erased, with its files", async () => {
  const group = await createGroup(bob, [alice]);
  await send(sockets.alice, group, photo(alice, "one"));
  await send(sockets.bob, group, photo(bob, "two"));
  // Also sent somewhere else
  await send(sockets.bob, group, photo(bob, "shared"));
  const other = await createGroup(bob, [alice]);
  await send(sockets.bob, other, photo(bob, "shared"));

  await remove(alice, group, alice);
  assert.deepEqual(deletedFiles, []);
  isStorageDown = true;
  await remove(bob, group, bob);
  await wait(100);
  const messages = database.collection("groupmessages");
  assert.ok(await messages.countDocuments({ group: id(group.id) }));
  assert.equal((await find(bob, group)) ?? null, null);
  isStorageDown = false; // The next sweep finishes it
  const groups = database.collection("groups");
  await waitUntil(
    async () => !(await groups.countDocuments({ _id: id(group.id) })),
  );
  assert.equal(await messages.countDocuments({ group: id(group.id) }), 0);
  for (const [account, name] of [
    [alice, "one"],
    [bob, "two"],
  ]) {
    const path = `chat/${account.user.id}/${name}`;
    assert.ok(deletedFiles.some((file) => file.includes(path)));
  }
  assert.ok(!deletedFiles.some((file) => file.includes("shared")));
});

test("nobody is left behind when all leave while messages are sent", async () => {
  const group = await createGroup(bob, [alice, dave]);
  await Promise.all([
    ...Array.from({ length: 10 }, () => send(sockets.dave, group)),
    ...[alice, bob, dave].map((person) => remove(person, group, person)),
  ]);
  await waitUntil(
    async () =>
      !(await database
        .collection("groups")
        .countDocuments({ _id: id(group.id) })),
  );
  const filter = { group: id(group.id) };
  assert.equal(
    await database.collection("groupmessages").countDocuments(filter),
    0,
  );
});

test("a deleted account leaves no messages or reactions, also in groups it left", async () => {
  const gina = await (await signUp("gina1")).json();
  await befriend(gina, alice);
  const group = await createGroup(alice, [gina, bob]);
  const ginaSocket = await connect(gina);
  const { message: hers } = await send(ginaSocket, group, { content: "gina" });
  const reply = { content: "yes", replyTo: hers.id };
  const { message } = await send(sockets.alice, group, reply);
  const path = `/${group.id}/messages/${message.id}/reaction`;
  assert.equal((await call(gina, "PUT", path, { emoji: "👍" })).status, 200);
  assert.equal((await call(bob, "PUT", path, { emoji: "🎉" })).status, 200);
  await remove(gina, group, gina);
  await wait(50);
  sockets.bob.received.length = 0;
  await request("/api/users/me/delete", {
    token: gina.token,
    body: { password: "secret12" },
  });
  await waitUntil(async () => (await history(alice, group)).length === 1);
  await waitUntil(
    async () => (await history(alice, group))[0].reactions.length === 1,
  );
  const [left] = await history(alice, group);
  assert.equal(left.reactions[0].userId, bob.user.id);
  assert.equal(left.replyTo, undefined);
  // Bob, who only shared the group with her, removes her messages from the screen
  assert.deepEqual(await waitForEvent(sockets.bob, "groups-changed"), {
    deletedUser: gina.user.id,
  });
});
