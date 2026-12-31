// Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { call, createGroup, id, send } from "./groupHelpers.js";
import {
  befriend,
  connect,
  getDatabaseUrl,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

let alice, bob, carol, dave, aliceSocket, bobSocket, database;

const post = (account, body) =>
  request("/api/search/messages", { token: account?.token, body });
const search = async (account, query, where) => {
  const response = await post(account, { query, ...where });
  assert.equal(response.status, 200);
  return response.json();
};
const texts = async (...args) =>
  (await search(...args)).results.map(({ text }) => text);

// Straight to the database, one second after the other
let time = Date.now() - 1e8;
const write = async (from, to, content, more) => {
  const createdAt = new Date((time += 1000));
  const message = {
    sender: id(from.user.id),
    recipient: id(to.user.id),
    content,
    type: "text",
    status: "read",
    isDeleted: false,
    hiddenFor: [],
    deletedFor: [],
    createdAt,
    updatedAt: createdAt,
    ...more,
  };
  const { insertedId } = await database
    .collection("messages")
    .insertOne(message);
  return insertedId.toString();
};

before(async () => {
  await startServer();
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
  [alice, bob, carol, dave] = await Promise.all(
    ["alice", "bobby", "carol", "david"].map(async (name) =>
      (await signUp(name)).json(),
    ),
  );
  await befriend(alice, bob, carol);
  [aliceSocket, bobSocket] = await Promise.all(
    [alice, bob].map((a) => connect(a)),
  );
});

after(async () => {
  await database?.close();
  await stopServer();
});

test("finds words in any order, case and place, newest first", async () => {
  await write(alice, bob, "The train leaves at Nine");
  await write(bob, alice, "nine? The TRAINs are late");
  await write(bob, alice, "no bus today");
  assert.deepEqual(await texts(alice, "nine train"), [
    "nine? The TRAINs are late",
    "The train leaves at Nine",
  ]);
  assert.deepEqual(await texts(alice, "  rain  LATE "), [
    "nine? The TRAINs are late",
  ]);
  assert.deepEqual(await texts(alice, "train bus"), []);
  assert.deepEqual(await texts(dave, "train"), []);
});

test("other languages, emoji and special characters are plain text", async () => {
  await write(alice, bob, "ÄRGER im Büro 🎉 नमस्ते");
  await write(alice, bob, "costs 5.00$ (maybe) [x] a\\b .*");
  await write(alice, bob, "costs 5000");
  for (const query of ["ärger", "büro", "🎉", "नमस्ते", "bu\u0308ro"]) {
    assert.deepEqual(await texts(alice, query), ["ÄRGER im Büro 🎉 नमस्ते"]);
  }
  for (const query of ["5.00$", "(maybe)", "[x]", "a\\b", ".*"]) {
    assert.deepEqual(await texts(alice, query), [
      "costs 5.00$ (maybe) [x] a\\b .*",
    ]);
  }
});

test("captions are found, but no addresses, GIFs or voice messages", async () => {
  const photo = { url: "https://example.com/zebra.jpg", caption: "A Zebra!" };
  await write(alice, bob, "Photo zebra", { type: "image", attachment: photo });
  await write(alice, bob, "zebra", { type: "gif" });
  await write(alice, bob, "zebra", { type: "voice" });
  const { results } = await search(bob, "zebra");
  assert.equal(results.length, 1);
  const [{ id: _, timestamp, ...result }] = results;
  assert.ok(timestamp);
  assert.deepEqual(result, {
    partner: {
      id: alice.user.id,
      username: "alice",
      avatar: alice.user.avatar,
    },
    senderId: alice.user.id,
    senderName: "alice",
    type: "image",
    text: "A Zebra!",
  });
});

test("nothing that is hidden or deleted is found", async () => {
  const me = id(alice.user.id);
  await write(bob, alice, "secret hidden", { hiddenFor: [me] });
  await write(bob, alice, "secret deleted by me", { deletedFor: [me] });
  await write(bob, alice, "", { isDeleted: true, content: "secret gone" });
  assert.deepEqual(await texts(alice, "secret"), []);
  assert.deepEqual(await texts(bob, "secret"), [
    "secret deleted by me",
    "secret hidden",
  ]);
});

test("an edit that is hidden from someone does not show", async () => {
  await write(bob, alice, "new pineapple", {
    contentForRecipient: "old mango",
  });
  assert.deepEqual(await texts(alice, "pineapple"), []);
  assert.deepEqual(await texts(alice, "mango"), ["old mango"]);
  assert.deepEqual(await texts(bob, "mango"), []);
  assert.deepEqual(await texts(bob, "pineapple"), ["new pineapple"]);
});

test("one chat or everywhere", async () => {
  await write(alice, bob, "castle for bob");
  await write(carol, alice, "castle from carol");
  await write(carol, bob, "castle between others");
  assert.deepEqual(await texts(alice, "castle"), [
    "castle from carol",
    "castle for bob",
  ]);
  const withBob = { partnerId: bob.user.id };
  assert.deepEqual(await texts(alice, "castle", withBob), ["castle for bob"]);
});

test("groups: only for members, and since they joined", async () => {
  const group = await createGroup(alice, [bob], { name: "Trip" });
  await send(aliceSocket, group, { content: "volcano early" });
  await write(alice, bob, "volcano in private", { createdAt: new Date() });
  await call(alice, "POST", `/${group.id}/members`, {
    memberIds: [carol.user.id],
  });
  const { message } = await send(bobSocket, group, { content: "Volcano late" });
  const inGroup = { groupId: group.id };
  assert.deepEqual(await texts(alice, "volcano", inGroup), [
    "Volcano late",
    "volcano early",
  ]);
  assert.deepEqual(await texts(alice, "volcano"), [
    "Volcano late",
    "volcano in private",
    "volcano early",
  ]);
  assert.deepEqual(await texts(carol, "volcano"), ["Volcano late"]);
  assert.deepEqual(await texts(dave, "volcano", inGroup), []);

  const [result] = (await search(carol, "volcano")).results;
  assert.deepEqual(result, {
    id: message.id,
    groupId: group.id,
    senderId: bob.user.id,
    senderName: "bobby",
    type: "text",
    text: "Volcano late",
    timestamp: message.timestamp,
  });

  const path = `/${group.id}/messages/${message.id}`;
  await call(carol, "DELETE", `${path}/for-me`);
  assert.deepEqual(await texts(carol, "volcano"), []);
  await call(bob, "DELETE", path);
  assert.deepEqual(await texts(alice, "volcano", inGroup), ["volcano early"]);
  await call(bob, "DELETE", `/${group.id}/members/${bob.user.id}`);
  assert.deepEqual(await texts(bob, "volcano"), ["volcano in private"]);
});

test("pages have no gaps or repeats, also at the same moment", async () => {
  const group = await createGroup(alice, [bob], { name: "Pages" });
  const createdAt = new Date(Date.now() + 1000);
  const base = { content: "lighthouse", type: "text", createdAt };
  const user = id(alice.user.id);
  const make = (count, fields) =>
    Array.from({ length: count }, (_, i) => ({
      ...base,
      ...fields,
      content: `lighthouse ${i}`,
      sender: user,
    }));
  await database
    .collection("messages")
    .insertMany(make(40, { recipient: id(bob.user.id), isDeleted: false }));
  await database
    .collection("groupmessages")
    .insertMany(make(35, { group: id(group.id) }));
  const seen = [];
  const sizes = [];
  let after;
  do {
    const { results, next } = await search(alice, "lighthouse", { after });
    sizes.push(results.length);
    seen.push(...results.map((r) => r.id));
    after = next ?? undefined;
  } while (after);
  assert.deepEqual(sizes, [30, 30, 15]);
  assert.equal(new Set(seen).size, 75);
});

test("a letter is found in every way it can be stored", async () => {
  const words = [
    ["ल\u095cका", "ल\u0921\u093cका"], // Hindi
    ["বা\u09dfি", "বা\u09af\u09bcি"], // Bengali
    ["zoo caf\u00e9", "zoo cafe\u0301"],
    ["ti\u1ebfng", "ti\u00ea\u0301ng", "tie\u0302\u0301ng"], // Vietnamese
  ];
  for (const forms of words) {
    for (const text of forms) await write(alice, bob, text);
    for (const query of forms) {
      assert.deepEqual((await texts(alice, query)).sort(), [...forms].sort());
    }
  }
});

test("a whole sentence can be searched for", async () => {
  const text = "a b c d e f g h i j k l m n o p q r s t u v w x y z";
  await write(alice, bob, text);
  assert.deepEqual(await texts(alice, text), [text]);
});

test("odd requests are refused", async () => {
  assert.equal((await post(null, { query: "hi" })).status, 401);
  for (const body of [
    {},
    { query: "" },
    { query: "   " },
    { query: { $ne: "" } },
    { query: ["hi"] },
    { query: "x".repeat(101) },
    { query: "nu\0ll" },
    { query: "hi", partnerId: { $ne: null } },
    { query: "hi", partnerId: "all" },
    { query: "hi", groupId: null },
    { query: "hi", after: "1-2" },
    { query: "hi", after: { $gt: "" } },
  ]) {
    assert.equal((await post(bob, body)).status, 400, JSON.stringify(body));
  }
});

test("the search uses the indexes for its order", async () => {
  await wait(100);
  const names = (await database.collection("messages").indexes()).map(
    ({ name }) => name,
  );
  assert.ok(names.includes("sender_1_createdAt_-1__id_-1"));
  assert.ok(names.includes("recipient_1_createdAt_-1__id_-1"));
});

test("an old message can be reached with big pages", async () => {
  const { user, token } = alice;
  await database.collection("messages").insertMany(
    Array.from({ length: 300 }, (_, i) => ({
      sender: id(carol.user.id),
      recipient: id(user.id),
      content: `n${i}`,
      type: "text",
      isDeleted: false,
      createdAt: new Date(time + i),
    })),
  );
  const path = `/api/chat/${user.id}/${carol.user.id}?limit=500`;
  const messages = await (await request(path, { token })).json();
  assert.ok(messages.length >= 300);
});

test("too many searches are stopped", async () => {
  const statuses = [];
  for (let i = 0; i < 61; i++) {
    statuses.push((await post(dave, { query: "hi" })).status);
  }
  assert.equal(statuses.at(-1), 429);
  assert.equal((await post(carol, { query: "hi" })).status, 200);
});
