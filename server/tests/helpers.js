// Starts the real server against a temporary in-memory MongoDB.
// Never uses MONGODB_URI from .env.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { io } from "socket.io-client";

export const JWT_SECRET = "test-only-secret";
// The server also reads .env: without these, tests could use real accounts
const NO_SERVICES = Object.fromEntries(
  [
    "ALERT_EMAIL",
    "BREVO_API_KEY",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
    "CLOUDINARY_CLOUD_NAME",
    "EMAIL_FROM",
    "REPORT_EMAIL",
    "VAPID_PRIVATE_KEY",
    "VAPID_PUBLIC_KEY",
    "VAPID_SUBJECT",
  ].map((name) => [name, ""]),
);
const sockets = [];
let mongo, server, base;

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = async () => {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  await once(probe, "close");
  return port;
};

export const request = (path, { token, body, method, ip } = {}) =>
  fetch(base + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(ip && { "X-Forwarded-For": ip }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });

export const signUp = (username, email = `${username}@example.com`) =>
  request("/api/auth/register", {
    body: { username, email, password: "secret12", gender: "other" },
  });

// Signs up where emails can be sent, and enters the code. `emails` is the list
// the test's email service adds to.
export const signUpWithCode = async (
  emails,
  username,
  { email = `${username}@example.com`, ip } = {},
) => {
  const account = { email, password: "secret12" };
  const signedUp = await request("/api/auth/register", {
    ip,
    body: { username, gender: "other", ...account },
  });
  assert.equal(signedUp.status, 403);
  const { subject } = emails.findLast(
    ({ to, subject }) => to[0] === email.toLowerCase() && /code/.test(subject),
  );
  const confirmed = await request("/api/auth/confirm-email", {
    ip,
    body: { ...account, code: subject.slice(0, 6) },
  });
  assert.equal(confirmed.status, 201);
  return confirmed.json();
};

// Makes these people contacts of each other
export const befriend = async (...accounts) => {
  for (const [i, account] of accounts.entries()) {
    for (const partner of accounts.slice(i + 1)) {
      const paths = [
        [account, partner],
        [partner, account], // Accepts, as the other one asked first
      ];
      for (const [from, to] of paths) {
        const response = await request(`/api/contacts/${to.user.id}`, {
          method: "PUT",
          token: from.token,
        });
        assert.equal(response.status, 200);
      }
    }
  }
};

// Connects with `account`'s token; `claimed` is the identity sent in "join".
export const connect = async (account, claimed = account.user, device) => {
  const socket = io(base, {
    auth: { token: account.token, ...device },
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

export const events = (socket, name) =>
  socket.received.filter((e) => e.event === name).map((e) => e.data);

export const waitForEvent = async (socket, name) => {
  for (let i = 0; i < 100; i++) {
    const received = events(socket, name);
    if (received.length > 0) return received[0];
    await wait(20);
  }
  assert.fail(`timed out waiting for "${name}"`);
};

export const getDatabaseUrl = () => mongo.getUri("voiceconnect-test");

export const getDatabaseProcess = () =>
  mongo.instanceInfo.instance.mongodProcess;

export const getServerProcess = () => server;

export const getBaseUrl = () => base;

export const startServer = async (env = {}) => {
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
      MONGODB_URI: getDatabaseUrl(),
      ...NO_SERVICES,
      ...env,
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
};

export const stopServer = async () => {
  sockets.forEach((socket) => socket.disconnect());
  server?.kill();
  await mongo?.stop();
};
