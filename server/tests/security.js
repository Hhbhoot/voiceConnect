// Runs the real server against a temporary in-memory MongoDB.
// Never uses MONGODB_URI from .env. Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { io } from "socket.io-client";
import jwt from "jsonwebtoken";

const JWT_SECRET = "test-only-secret";
const sockets = [];
let mongo, server, base, alice, bob, carol;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = async () => {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  await once(probe, "close");
  return port;
};

const request = (path, { token, body, method, ip } = {}) =>
  fetch(base + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(ip && { "X-Forwarded-For": ip }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });

const signUp = (username, email = `${username}@example.com`) =>
  request("/api/auth/register", {
    body: { username, email, password: "secret12", gender: "other" },
  });

// Connects with `account`'s token; `claimed` is the identity sent in "join".
const connect = async (account, claimed = account.user) => {
  const socket = io(base, {
    auth: { token: account.token },
    forceNew: true,
    reconnection: false,
    transports: ["websocket"],
  });
  sockets.push(socket);
  socket.received = [];
  socket.onAny((event, data) => socket.received.push({ event, data }));
  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  socket.emit("join", claimed);
  await wait(200);
  return socket;
};

const events = (socket, name) =>
  socket.received.filter((e) => e.event === name).map((e) => e.data);

const waitForEvent = async (socket, name) => {
  for (let i = 0; i < 100; i++) {
    const [first] = events(socket, name);
    if (first) return first;
    await wait(20);
  }
  assert.fail(`timed out waiting for "${name}"`);
};

const chatBetween = async (account, partner) =>
  (
    await request(`/api/chat/${account.user.id}/${partner.user.id}`, {
      token: account.token,
    })
  ).json();

before(async () => {
  mongo = await MongoMemoryServer.create();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["index.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: {
      ...process.env,
      PORT: String(port),
      JWT_SECRET,
      TRUST_PROXY_HOPS: "1", // lets tests choose a client IP
      MONGODB_URI: mongo.getUri("voiceconnect-test"),
    },
    stdio: "ignore",
  });

  for (let i = 0; ; i++) {
    try {
      await request("/");
      break;
    } catch (error) {
      if (i === 100) throw error;
      await wait(100);
    }
  }

  alice = await (await signUp("alice")).json();
  bob = await (await signUp("bobby")).json();
  carol = await (await signUp("carol")).json();

  const socket = await connect(alice);
  socket.emit("send-message", {
    recipientId: bob.user.id,
    message: { content: "private hello", type: "text" },
  });
  await waitForEvent(socket, "message");
});

after(async () => {
  sockets.forEach((socket) => socket.disconnect());
  server?.kill();
  await mongo?.stop();
});

const privateRoutes = () => [
  ["GET", `/api/users/stats/${alice.user.id}`],
  ["GET", `/api/calls/${alice.user.id}`],
  ["GET", `/api/conversations/${alice.user.id}`],
  ["GET", `/api/chat/${alice.user.id}/${bob.user.id}`],
  ["POST", `/api/chat/${alice.user.id}/${bob.user.id}/read`],
];

test("API routes reject requests without a valid login", async () => {
  const expired = jwt.sign({ id: alice.user.id }, JWT_SECRET, {
    expiresIn: -1,
  });
  for (const [method, path] of [["GET", "/api/users"], ...privateRoutes()]) {
    for (const token of [undefined, "garbage", expired]) {
      const { status } = await request(path, { method, token });
      assert.equal(status, 401, `${method} ${path}`);
    }
  }
});

test("users cannot access another user's data", async () => {
  for (const [method, path] of privateRoutes()) {
    const { status } = await request(path, { method, token: carol.token });
    assert.equal(status, 403, `${method} ${path}`);
  }
});

test("users can access their own data", async () => {
  for (const [method, path] of [["GET", "/api/users"], ...privateRoutes()]) {
    const { status } = await request(path, { method, token: alice.token });
    assert.equal(status, 200, `${method} ${path}`);
  }
  const messages = await chatBetween(alice, bob);
  assert.deepEqual(
    messages.map((m) => m.content),
    ["private hello"],
  );
});

test("conversations only include public profile fields", async () => {
  const response = await request(`/api/conversations/${alice.user.id}`, {
    token: alice.token,
  });
  const [conversation] = await response.json();
  assert.deepEqual(Object.keys(conversation.user).sort(), [
    "_id",
    "avatar",
    "id",
    "isOnline",
    "lastSeen",
    "username",
  ]);
  assert.equal(conversation.user.id, bob.user.id);
});

test("sockets without a valid token are refused", async () => {
  await assert.rejects(connect({ user: alice.user, token: "garbage" }));
});

test("a socket cannot act as another user", async () => {
  const bobSocket = await connect(bob);
  const carolSocket = await connect(carol, alice.user); // claims to be Alice

  // Messages carry the real sender
  carolSocket.emit("send-message", {
    recipientId: bob.user.id,
    message: { content: "forged", type: "text" },
  });
  const message = await waitForEvent(bobSocket, "message");
  assert.equal(message.senderId, carol.user.id);
  assert.equal(message.senderName, "carol");

  // Cannot load someone else's chat
  carolSocket.emit("join-chat", {
    userId: alice.user.id,
    chatPartnerId: bob.user.id,
  });
  const history = await waitForEvent(carolSocket, "chat-history");
  assert.deepEqual(
    history.map((m) => m.content),
    ["forged"],
  );

  // Cannot mark someone else's messages as read
  carolSocket.emit("mark-messages-read", {
    senderId: alice.user.id,
    recipientId: bob.user.id,
  });
  await waitForEvent(carolSocket, "messages-read");
  const [original] = await chatBetween(alice, bob);
  assert.notEqual(original.status, "read");

  // Typing indicators and calls carry the real user
  bobSocket.emit("join-chat", { chatPartnerId: carol.user.id });
  await waitForEvent(bobSocket, "chat-history");
  carolSocket.emit("typing", {
    recipientId: bob.user.id,
    userId: alice.user.id,
    userName: "alice",
  });
  assert.deepEqual(await waitForEvent(bobSocket, "typing"), {
    userId: carol.user.id,
    userName: "carol",
  });
  carolSocket.emit("call-user", { targetUserId: bob.user.id, offer: {} });
  const call = await waitForEvent(bobSocket, "incoming-call");
  assert.equal(call.from.id, carol.user.id);
});

test("query operators are not accepted as user ids", async () => {
  const bobSocket = await connect(bob);
  const query = { $ne: null };
  bobSocket.emit("mark-messages-read", { senderId: query });
  bobSocket.emit("join-chat", { chatPartnerId: query });
  bobSocket.emit("typing", undefined);
  bobSocket.emit("ice-candidate", undefined);
  await wait(300);
  assert.equal(events(bobSocket, "messages-read").length, 0);
  assert.equal(events(bobSocket, "chat-history").length, 0);
  const [original] = await chatBetween(alice, bob);
  assert.notEqual(original.status, "read");
});

test("a crafted signup email does not block the server", async () => {
  const started = performance.now();
  // Took minutes or longer with the previous pattern
  const { status } = await signUp("crafted", `${"a".repeat(60)}+x@a.com`);
  assert.equal(status, 201);
  assert.ok(performance.now() - started < 5000);
});

test("valid emails work and invalid input returns 400", async () => {
  assert.equal((await signUp("dave", "Dave+Work@corp.info")).status, 201);
  const login = (email, password) =>
    request("/api/auth/login", { body: { email, password } });
  assert.equal((await login("dave+work@corp.info", "secret12")).status, 200);
  assert.equal((await login("DAVE+WORK@CORP.INFO", "secret12")).status, 200);
  assert.equal((await login("dave+work@corp.info", "wrong-pass")).status, 401);
  assert.equal((await login("dave+work@corp.info", "abc")).status, 400);
  assert.equal((await signUp("erin", "not-an-email")).status, 400);
});

test("repeated failed logins are limited per account and IP", async () => {
  const login = (ip, password, email = "bobby@example.com") =>
    request("/api/auth/login", { ip, body: { email, password } });

  for (let i = 0; i < 10; i++) {
    assert.equal((await login("203.0.113.1", "wrong-pass")).status, 401);
  }
  const blocked = await login("203.0.113.1", "secret12");
  assert.equal(blocked.status, 429);
  assert.match((await blocked.json()).error, /Too many login attempts/);

  // Changing the letter case does not get around it
  const upper = await login("203.0.113.1", "secret12", "BOBBY@example.com");
  assert.equal(upper.status, 429);

  // The real owner elsewhere, and other accounts, are unaffected
  assert.equal((await login("203.0.113.2", "secret12")).status, 200);
  const other = await login("203.0.113.1", "secret12", "carol@example.com");
  assert.equal(other.status, 200);
});

test("successful logins are not limited", async () => {
  for (let i = 0; i < 12; i++) {
    const { status } = await request("/api/auth/login", {
      ip: "203.0.113.3",
      body: { email: "alice@example.com", password: "secret12" },
    });
    assert.equal(status, 200);
  }
});

test("one IP cannot try many accounts or sign up in bulk", async () => {
  const attempt = (path, i) =>
    request(path, {
      ip: "203.0.113.4",
      body: { email: `nobody${i}@example.com`, password: "wrong-pass" },
    });
  for (let i = 0; i < 50; i++) {
    assert.equal((await attempt("/api/auth/login", i)).status, 401);
  }
  assert.equal((await attempt("/api/auth/login", 51)).status, 429);

  for (let i = 0; i < 20; i++) {
    assert.equal((await attempt("/api/auth/register", i)).status, 400);
  }
  assert.equal((await attempt("/api/auth/register", 21)).status, 429);
});
