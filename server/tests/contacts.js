// Run with: npm test
import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import {
  connect,
  events,
  getDatabaseUrl,
  request,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

let alice, bob, carol, open, database;
let round = 0;

before(async () => {
  await startServer();
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  await stopServer();
});

const create = async (username) => {
  const body = {
    username,
    email: `${username}@example.com`,
    password: "secret12",
    gender: "other",
  };
  const ip = `203.0.113.${round}`;
  return (await request("/api/auth/register", { ip, body })).json();
};

// New people for every test, who do not know each other
beforeEach(async () => {
  round += 1;
  open = [];
  [alice, bob, carol] = await Promise.all(
    ["alice", "bobby", "carol"].map((name) => create(`${name}${round}`)),
  );
});
afterEach(() => open.forEach((socket) => socket.disconnect()));

const tab = async (account) => {
  const socket = await connect(account);
  open.push(socket);
  return socket;
};
const change = async (method, account, partner, path = "") => {
  const response = await request(`/api/contacts/${partner.user.id}${path}`, {
    method,
    token: account.token,
  });
  const { relation } = await response.json();
  await wait(50);
  return response.ok ? relation : response.status;
};
const ask = (account, partner) => change("PUT", account, partner);
const accept = (account, partner) =>
  change("POST", account, partner, "/accept");
const withdraw = (account, partner) => change("DELETE", account, partner);
const decline = (account, partner) =>
  change("POST", account, partner, "/decline");
const setBlock = (account, partner, isBlocked) =>
  request(`/api/blocks/${partner.user.id}`, {
    token: account.token,
    method: isBlocked ? "PUT" : "DELETE",
  });
const getJson = async (path, account) => {
  const response = await request(path, { token: account.token });
  assert.equal(response.status, 200);
  return response.json();
};
const requests = async (account) => {
  const lists = await getJson("/api/contacts/requests", account);
  return {
    incoming: lists.incoming.map((person) => person.id),
    outgoing: lists.outgoing.map((person) => person.id),
  };
};
const contacts = async (account) =>
  (await getJson("/api/users", account)).map((user) => user.id);
const search = (account, query) =>
  getJson(`/api/contacts/search?q=${encodeURIComponent(query)}`, account);
const relation = async (account, partner) =>
  (await search(account, partner.user.username)).find(
    (person) => person.id === partner.user.id,
  )?.relation;
const send = (socket, partner, content = "hi") =>
  socket.timeout(3000).emitWithAck("send-message", {
    recipientId: partner.user.id,
    message: { content },
  });
const rename = (account, username) =>
  request("/api/users/me", {
    method: "PATCH",
    token: account.token,
    body: { username },
  });
const news = (socket) =>
  events(socket, "contacts-changed").map((event) => event.news);
const NOTHING = { incoming: [], outgoing: [] };
const remove = (account, partner) =>
  change("POST", account, partner, "/remove");
const makeContacts = async (account, partner) => {
  await ask(account, partner);
  assert.equal(await accept(partner, account), "contact");
};
const onMessage = (account, message, method, body, path = "") =>
  request(`/api/messages/${message.id}${path}`, {
    method,
    token: account.token,
    body,
  });

test("either of two contacts can remove the other", async () => {
  await makeContacts(alice, bob);
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  const { message } = await send(aliceSocket, bob);
  await send(bobSocket, alice);
  bobSocket.received.length = 0;

  // The one who was asked removes the one who asked
  assert.equal(await remove(bob, alice), "none");
  for (const [account, partner, socket] of [
    [alice, bob, aliceSocket],
    [bob, alice, bobSocket],
  ]) {
    assert.deepEqual(await contacts(account), []);
    assert.deepEqual(await requests(account), NOTHING);
    assert.equal(await relation(account, partner), "none");
    assert.equal(news(socket).at(-1), undefined);
    assert.equal((await send(socket, partner)).ok, false);
    // The chat stays, without telling who is online
    const [chat] = await getJson(
      `/api/conversations/${account.user.id}`,
      account,
    );
    assert.equal(chat._id, partner.user.id);
    assert.equal(chat.user.isOnline, false);
    assert.equal(chat.user.isContact, false);
    const person = await getJson(`/api/contacts/${partner.user.id}`, account);
    assert.equal(person.username, partner.user.username);
    assert.equal(person.relation, "none");
    assert.equal(chat.user.lastSeen, undefined);
  }

  // Old messages are no way to reach the other person
  const edit = { content: "still here" };
  assert.equal((await onMessage(alice, message, "PATCH", edit)).status, 403);
  const reaction = { emoji: "\u{1F44D}" };
  assert.equal(
    (await onMessage(bob, message, "PUT", reaction, "/reaction")).status,
    403,
  );
  assert.deepEqual(events(bobSocket, "message-changed"), []);
  assert.deepEqual(events(aliceSocket, "message-reaction"), []);

  // Again does nothing, also not to a request
  assert.equal(await remove(bob, alice), "none");
  await ask(alice, bob);
  assert.equal(await remove(bob, alice), "none");
  assert.deepEqual((await requests(bob)).incoming, [alice.user.id]);
});

test("either can ask again after a removal", async () => {
  for (const [asker, answerer] of [
    [alice, bob], // Asked before
    [bob, alice],
  ]) {
    await makeContacts(alice, bob);
    await remove(alice, bob);
    const socket = await tab(answerer);
    assert.equal(await ask(asker, answerer), "outgoing");
    assert.deepEqual(news(socket), ["request"]);
    assert.equal(await accept(answerer, asker), "contact");
    assert.equal((await send(await tab(asker), answerer)).ok, true);
    await remove(alice, bob);
  }
});

test("receipts stop after a removal", async () => {
  await makeContacts(alice, bob);
  const bobSocket = await tab(bob);
  await send(bobSocket, alice);
  await remove(alice, bob);
  const aliceSocket = await tab(alice);
  aliceSocket.emit("join-chat", { chatPartnerId: bob.user.id });
  aliceSocket.emit("mark-messages-read", { senderId: bob.user.id });
  await waitForEvent(aliceSocket, "messages-read"); // Read for alice
  assert.deepEqual(events(bobSocket, "messages-delivered"), []);
  assert.deepEqual(events(bobSocket, "messages-read"), []);
  const [message] = await getJson(
    `/api/chat/${bob.user.id}/${alice.user.id}`,
    bob,
  );
  assert.equal(message.status, "sent");
  assert.equal(message.deliveredAt, undefined);
});

test("requests of a person who is gone do not break the list", async () => {
  await ask(alice, bob);
  await ask(carol, bob);
  await database
    .collection("users")
    .deleteOne({ _id: new mongoose.Types.ObjectId(alice.user.id) });
  assert.deepEqual((await requests(bob)).incoming, [carol.user.id]);
});

test("taking back a request does not remove a contact", async () => {
  await makeContacts(alice, bob);
  await withdraw(alice, bob);
  assert.deepEqual(await contacts(alice), [bob.user.id]);
});

test("someone who blocked the user does not hear of a removal", async () => {
  await makeContacts(alice, bob);
  await setBlock(bob, alice, true);
  const bobSocket = await tab(bob);
  await remove(alice, bob);
  assert.deepEqual(news(bobSocket), []);
  await setBlock(bob, alice, false);
  assert.deepEqual(await contacts(bob), []);
});

test("removing someone ends their call", async () => {
  await makeContacts(alice, bob);
  const [aliceSocket, bobSocket] = [await tab(alice), await tab(bob)];
  aliceSocket.emit("call-user", { targetUserId: bob.user.id, offer: "o" });
  await waitForEvent(bobSocket, "incoming-call");
  await remove(bob, alice);
  await waitForEvent(aliceSocket, "call-ended");
  await waitForEvent(bobSocket, "call-ended");
});

test("the routes need a login and check their input", async () => {
  const id = bob.user.id;
  for (const [method, path] of [
    ["GET", "/api/contacts/requests"],
    ["GET", "/api/contacts/search?q=bob"],
    ["GET", `/api/contacts/${id}`],
    ["PUT", `/api/contacts/${id}`],
    ["POST", `/api/contacts/${id}/accept`],
    ["POST", `/api/contacts/${id}/decline`],
    ["POST", `/api/contacts/${id}/remove`],
    ["DELETE", `/api/contacts/${id}`],
  ]) {
    assert.equal((await request(path, { method })).status, 401, path);
  }
  // A stranger is not found, with or without an account
  for (const other of [id, "a".repeat(24)]) {
    const response = await request(`/api/contacts/${other}`, {
      token: alice.token,
    });
    assert.equal(response.status, 404);
  }
  assert.equal(await ask(alice, { user: { id: "nonsense" } }), 400);
  assert.equal(await ask(alice, alice), 400);
  assert.equal(await ask(alice, { user: { id: "a".repeat(24) } }), 404);
  assert.equal(await accept(alice, bob), 404);
  assert.equal(await withdraw(alice, bob), "none");
  assert.deepEqual(await requests(alice), NOTHING);
});

test("strangers do not see, write to or call each other", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  assert.deepEqual(await contacts(alice), []);
  assert.deepEqual(events(aliceSocket, "user-online"), []);

  // Also not while a request waits
  for (const relationNow of ["none", "outgoing"]) {
    if (relationNow === "outgoing") await ask(alice, bob);
    aliceSocket.received.length = 0;
    const reply = await send(aliceSocket, bob);
    assert.equal(reply.ok, false);
    assert.equal(reply.retry, undefined);
    aliceSocket.emit("call-user", { targetUserId: bob.user.id, offer: "o" });
    const { reason } = await waitForEvent(aliceSocket, "call-unavailable");
    assert.equal(reason, "not-contact");
    assert.equal((await send(bobSocket, alice)).ok, false);
  }
  for (const [socket, partner] of [
    [aliceSocket, bob],
    [bobSocket, alice],
  ]) {
    socket.emit("join-chat", { chatPartnerId: partner.user.id });
  }
  await wait(100);
  aliceSocket.emit("typing", { recipientId: bob.user.id });
  await wait(150);
  for (const event of ["message", "incoming-call", "typing", "user-online"]) {
    assert.deepEqual(events(bobSocket, event), [], event);
  }
  assert.deepEqual(await getJson(`/api/calls/${bob.user.id}`, bob), []);
  bobSocket.disconnect();
  await wait(150);
  assert.deepEqual(events(aliceSocket, "user-offline"), []);
});

test("an accepted request makes two people contacts", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  assert.equal(await ask(alice, bob), "outgoing");
  assert.equal(await ask(alice, bob), "outgoing"); // Notifies only once
  const event = await waitForEvent(bobSocket, "contacts-changed");
  assert.deepEqual(event, {
    news: "request",
    user: {
      id: alice.user.id,
      username: alice.user.username,
      avatar: alice.user.avatar,
    },
  });
  assert.deepEqual(news(bobSocket), ["request"]);
  assert.deepEqual((await requests(bob)).incoming, [alice.user.id]);
  assert.deepEqual((await requests(alice)).outgoing, [bob.user.id]);
  assert.equal(await accept(alice, bob), 404); // Not one's own request

  aliceSocket.received.length = 0;
  assert.equal(await accept(bob, alice), "contact");
  assert.equal(await accept(bob, alice), "contact"); // From a second device
  assert.deepEqual(news(aliceSocket), ["accepted"]);
  assert.deepEqual(await contacts(alice), [bob.user.id]);
  assert.deepEqual(await contacts(bob), [alice.user.id]);
  assert.deepEqual(await contacts(carol), []);
  assert.deepEqual(await requests(alice), NOTHING);
  assert.deepEqual(await requests(bob), NOTHING);
  assert.equal((await send(aliceSocket, bob)).ok, true);
  assert.equal((await send(bobSocket, alice)).ok, true);
  const upperCase = { user: { id: alice.user.id.toUpperCase() } };
  assert.equal((await send(bobSocket, upperCase)).ok, true);

  assert.equal(await withdraw(alice, bob), "none"); // Only for requests
  assert.equal(await decline(bob, alice), "none");
  assert.deepEqual(await contacts(alice), [bob.user.id]);
  bobSocket.disconnect();
  assert.equal(
    (await waitForEvent(aliceSocket, "user-offline")).id,
    bob.user.id,
  );
});

test("two people who ask each other are contacts", async () => {
  await ask(alice, bob);
  assert.equal(await ask(bob, alice), "contact");

  const relations = await Promise.all([ask(alice, carol), ask(carol, alice)]);
  assert.ok(relations.includes("contact"), relations.join());
  assert.equal((await contacts(alice)).length, 2);
});

test("the requester is not told that they were declined", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  await ask(alice, bob);
  aliceSocket.received.length = 0;
  assert.equal(await decline(bob, alice), "none");
  assert.deepEqual(news(aliceSocket), []);
  assert.deepEqual((await requests(alice)).outgoing, [bob.user.id]);
  assert.equal(await relation(alice, bob), "outgoing");
  assert.deepEqual(await requests(bob), NOTHING);
  assert.equal(await relation(bob, alice), "none");
  assert.equal(await accept(bob, alice), 404);

  // Taking it back and asking again does not bring it up again
  bobSocket.received.length = 0;
  assert.equal(await withdraw(alice, bob), "none");
  assert.equal(await relation(alice, bob), "none");
  assert.equal(await ask(alice, bob), "outgoing");
  assert.deepEqual(news(bobSocket), []);
  assert.deepEqual(await requests(bob), NOTHING);

  // The one who declined can change their mind
  assert.equal(await ask(bob, alice), "contact");
  assert.deepEqual(news(aliceSocket).at(-1), "accepted");
});

test("declining works also if the request was just taken back", async () => {
  await ask(alice, bob);
  await withdraw(alice, bob);
  assert.equal(await decline(bob, alice), "none");
  await ask(alice, bob);
  assert.deepEqual(await requests(bob), NOTHING);

  // Taking back twice does not decline what the other person asks meanwhile
  await ask(alice, carol);
  await withdraw(alice, carol);
  await ask(carol, alice);
  await withdraw(alice, carol);
  assert.deepEqual((await requests(alice)).incoming, [carol.user.id]);
});

test("a request can be taken back, and notifies only once", async () => {
  const bobSocket = await tab(bob);
  await ask(alice, bob);
  await withdraw(alice, bob);
  assert.deepEqual(await requests(bob), NOTHING);
  assert.equal(await accept(bob, alice), 404);
  await ask(alice, bob);
  assert.deepEqual((await requests(bob)).incoming, [alice.user.id]);
  assert.deepEqual(
    news(bobSocket).filter((name) => name),
    ["request"],
  );

  // A request that was taken back is no yes to one of the other person
  await withdraw(alice, bob);
  assert.equal(await ask(bob, alice), "outgoing");
  assert.deepEqual((await requests(alice)).incoming, [bob.user.id]);
  assert.equal(await accept(alice, bob), "contact");
});

test("a blocked person can ask, but the other one does not see it", async () => {
  await setBlock(bob, alice, true);
  const bobSocket = await tab(bob);
  assert.equal(await relation(alice, bob), "none");
  assert.equal(await ask(alice, bob), "outgoing");
  assert.deepEqual(news(bobSocket), []);
  assert.deepEqual(await requests(bob), NOTHING);
  assert.equal(await relation(bob, alice), undefined);
  assert.equal(await ask(bob, alice), 403);
  assert.equal(await accept(bob, alice), 403);

  // Nor anything they do afterwards
  await rename(alice, `Ally${round}`);
  await withdraw(alice, bob);
  await ask(alice, bob);
  assert.deepEqual(news(bobSocket), []);
  assert.deepEqual(events(bobSocket, "user-updated"), []);

  await setBlock(bob, alice, false);
  assert.deepEqual((await requests(bob)).incoming, [alice.user.id]);
});

test("a block does not reach strangers", async () => {
  await tab(alice);
  const bobSocket = await tab(bob);
  await setBlock(alice, bob, true);
  await setBlock(alice, bob, false);
  await wait(150);
  assert.deepEqual(events(bobSocket, "user-offline"), []);
  assert.deepEqual(events(bobSocket, "user-online"), []);
});

test("the search finds people by a part of their name", async () => {
  const names = [`Zed${round}`, `my.zed${round}`, `zed${round}more`];
  await Promise.all(names.map(create));
  const found = await search(alice, ` ZED${round} `);
  assert.deepEqual(
    found.map((person) => person.username),
    [names[0], names[2], names[1]],
  );
  assert.deepEqual(Object.keys(found[0]).sort(), [
    "avatar",
    "id",
    "relation",
    "username",
  ]);
  // Special characters are plain text
  assert.equal((await search(alice, `y.zed${round}`)).length, 1);
  assert.deepEqual(await search(alice, ".*"), []);
  assert.deepEqual(await search(alice, "(("), []);
  assert.equal(await relation(alice, alice), undefined);

  for (const query of [
    "",
    "?q=a",
    "?q=%20a%20",
    "?q=a%00b",
    "?q[$ne]=ab",
    "?q=ab&q=cd",
  ]) {
    const { status } = await request(`/api/contacts/search${query}`, {
      token: alice.token,
    });
    assert.equal(status, 400, query);
  }
});

test("asking and searching are limited", async () => {
  const statuses = async (count, path, method) =>
    (
      await Promise.all(
        Array.from({ length: count }, () =>
          request(path, { method, token: alice.token }),
        ),
      )
    ).filter((response) => response.status === 429).length;
  assert.equal(await statuses(52, `/api/contacts/${bob.user.id}`, "PUT"), 2);
  assert.equal(await statuses(62, "/api/contacts/search?q=zz"), 2);
  assert.equal(await ask(carol, bob), "outgoing"); // Others are not affected
});

test("people with a request see a new name, strangers do not", async () => {
  await ask(alice, bob);
  const [bobSocket, carolSocket] = [await tab(bob), await tab(carol)];
  await rename(alice, `Alicia${round}`);
  const event = await waitForEvent(bobSocket, "user-updated");
  assert.equal(event.username, `Alicia${round}`);
  await wait(100);
  assert.deepEqual(events(carolSocket, "user-updated"), []);

  // The requester sees one also after they were declined, but nobody does once
  // the request is taken back
  const aliceSocket = await tab(alice);
  await decline(bob, alice);
  await rename(bob, `Bobbie${round}`);
  await waitForEvent(aliceSocket, "user-updated");
  await withdraw(alice, bob);
  aliceSocket.received.length = 0;
  await rename(bob, `Robert${round}`);
  await wait(100);
  assert.deepEqual(events(aliceSocket, "user-updated"), []);
});

test("people who already wrote or spoke become contacts", async () => {
  const people = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());
  const [a, b, c, d, e] = people;
  const old = database.useDb("voiceconnect-old");
  const deleted = new mongoose.Types.ObjectId();
  await old.collection("users").insertMany(
    people.map((_id, i) => ({
      _id,
      username: `old${i}`,
      email: `old${i}@example.com`,
    })),
  );
  await old.collection("messages").insertMany([
    { sender: a, recipient: b, content: "1" },
    { sender: b, recipient: a, content: "2" },
    { sender: c, recipient: a, content: "3" },
    { sender: e, recipient: e, content: "to myself" },
  ]);
  await old.collection("calls").insertMany([
    { caller: a, recipient: b, status: "ended", answeredAt: new Date() },
    { caller: d, recipient: a, status: "ended", answeredAt: new Date() },
    { caller: a, recipient: deleted, status: "ended", answeredAt: new Date() },
    { caller: e, recipient: a, status: "missed" },
    { caller: e, recipient: a, status: "ended" }, // Not answered
  ]);

  const contacts = old.collection("contacts");
  const pairs = async () =>
    (await contacts.find({ status: "accepted" }).toArray())
      .map((contact) => contact.pair)
      .sort();
  const pairsWithA = (...others) =>
    others.map((other) => [`${a}`, `${other}`].sort().join("-")).sort();

  // Starts a second server on that database
  const start = async (run = () => {}) => {
    const server = spawn(process.execPath, ["index.js"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        ...process.env,
        PORT: "0",
        JWT_SECRET: "test-only-secret",
        CONTACTS_RECHECK_MS: "500",
        MONGODB_URI: getDatabaseUrl().replace(
          "voiceconnect-test",
          "voiceconnect-old",
        ),
      },
      stdio: ["ignore", "pipe", "ignore"],
    });
    let output = "";
    server.stdout.on("data", (chunk) => (output += chunk));
    while (!output.includes("Socket.io server ready")) await wait(20);
    await run();
    server.kill();
  };

  await start();
  assert.deepEqual(await pairs(), pairsWithA(b, c, d));

  // As if it had been interrupted. What people decided since stays.
  await contacts.deleteOne({ pair: pairsWithA(b)[0] });
  await contacts.updateOne(
    { pair: pairsWithA(c)[0] },
    { $set: { status: "removed", withdrawn: true } },
  );
  await contacts.updateOne(
    { pair: pairsWithA(d)[0] },
    { $set: { status: "pending" } },
  );
  await start(async () => {
    assert.deepEqual(await pairs(), pairsWithA(b));
    // Written on the old server, which still runs
    await old.collection("messages").insertOne({
      sender: e,
      recipient: a,
      content: "just now",
    });
    await wait(800);
    assert.deepEqual(await pairs(), pairsWithA(b, e));
  });
});
