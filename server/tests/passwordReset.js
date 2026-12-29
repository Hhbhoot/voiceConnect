// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import {
  JWT_SECRET,
  connect,
  getDatabaseUrl,
  request,
  signUp,
  signUpWithCode,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

const emails = [];
let emailService, emailStatus, db, user, email;
let round = 0;

const forgot = (address, ip = `203.0.113.${round}`) =>
  request("/api/auth/forgot-password", { ip, body: { email: address } });
const reset = (token, password) =>
  request("/api/auth/reset-password", {
    ip: `203.0.113.${round}`,
    body: { token, password },
  });
const login = (password) =>
  request("/api/auth/login", {
    ip: `203.0.113.${round}`,
    body: { email, password },
  });

// Emails to this test's user. Others may still receive one from before.
const inbox = () => emails.filter(({ to }) => to[0] === email.toLowerCase());
const waitForEmail = async (count = 1) => {
  for (let i = 0; i < 100; i++) {
    if (inbox().length >= count) return inbox()[count - 1];
    await wait(20);
  }
  assert.fail(`expected ${count} emails, got ${inbox().length}`);
};
const getToken = ({ text }) =>
  text.match(/https:\/\/app\.example\/reset-password#token=([\w-]+)/)[1];
const requestToken = async () => {
  await forgot(email);
  return getToken(await waitForEmail());
};
const stored = () =>
  db.collection("users").findOne({ email: email.toLowerCase() });

before(async () => {
  emailService = http.createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray()).toString();
    if (emailStatus === 200) {
      emails.push({ ...JSON.parse(body), key: req.headers.authorization });
    }
    res.writeHead(emailStatus).end("{}");
  });
  emailService.listen(0, "127.0.0.1");
  await once(emailService, "listening");

  await startServer({
    NODE_ENV: "production",
    RESEND_API_KEY: "test-key",
    EMAIL_FROM: "VoiceConnect <no-reply@app.example>",
    APP_URL: "https://app.example/",
    FAKE_EMAIL_URL: `http://127.0.0.1:${emailService.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeEmailService.js", import.meta.url)}`,
  });
  db = (await mongoose.connect(getDatabaseUrl())).connection.db;
});

beforeEach(async () => {
  round += 1;
  emailStatus = 200;
  email = `Person${round}@example.com`;
  user = await signUpWithCode(emails, `person${round}`, {
    email,
    ip: `203.0.113.${round}`,
  });
  emails.length = 0;
});

after(async () => {
  await mongoose.disconnect();
  await stopServer();
  emailService.close();
});

test("a link from the email sets a new password, once", async () => {
  assert.equal((await forgot(email.toUpperCase())).status, 200);
  const sent = await waitForEmail();
  assert.deepEqual(sent.to, [email.toLowerCase()]);
  assert.equal(sent.from, "VoiceConnect <no-reply@app.example>");
  assert.equal(sent.key, "Bearer test-key");
  assert.ok(!sent.text.includes(`person${round}`), "contains the username");
  const token = getToken(sent);
  assert.ok(sent.html.includes(`reset-password#token=${token}"`));

  const response = await reset(token, "new-secret");
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.user.id, user.user.id);
  const own = await request(`/api/calls/${user.user.id}`, {
    token: session.token,
  });
  assert.equal(own.status, 200);

  assert.equal((await login("secret12")).status, 401);
  assert.equal((await login("new-secret")).status, 200);
  assert.match((await waitForEmail(2)).subject, /was changed/);

  const again = await reset(token, "third-secret");
  assert.equal(again.status, 400);
  assert.equal((await again.json()).code, "INVALID_LINK");
  assert.equal((await login("new-secret")).status, 200);
});

test("the database only contains a hash, for one hour", async () => {
  const token = await requestToken();
  const { passwordReset } = await stored();
  assert.ok(!JSON.stringify(passwordReset).includes(token));
  assert.equal(
    passwordReset.tokenHash,
    createHash("sha256").update(token).digest("hex"),
  );
  const minutes = (passwordReset.expiresAt - Date.now()) / 60000;
  assert.ok(minutes > 59 && minutes <= 60);

  await db
    .collection("users")
    .updateOne(
      { email: email.toLowerCase() },
      { $set: { "passwordReset.expiresAt": new Date(Date.now() - 1) } },
    );
  assert.equal((await reset(token, "new-secret")).status, 400);
  assert.equal((await login("secret12")).status, 200);
});

test("unknown addresses get the same answer and no email", async () => {
  const known = await forgot(email);
  const unknown = await forgot("nobody@example.com");
  assert.equal(unknown.status, known.status);
  assert.equal(await unknown.text(), await known.text());
  await waitForEmail();
  await wait(200);
  assert.equal(inbox().length, 1);
  assert.ok(!emails.some(({ to }) => to[0] === "nobody@example.com"));
  assert.equal((await forgot("not-an-email")).status, 400);
});

test("asking again right away does not send more emails", async () => {
  const token = await requestToken();
  await Promise.all([forgot(email), forgot(email)]);
  await wait(200);
  assert.equal(inbox().length, 1);
  assert.equal((await reset(token, "new-secret")).status, 200);
});

test("a newer link replaces the older one", async () => {
  const first = await requestToken();
  await db
    .collection("users")
    .updateOne(
      { email: email.toLowerCase() },
      { $set: { "passwordReset.requestedAt": new Date(0) } },
    );
  await forgot(email);
  const second = getToken(await waitForEmail(2));
  assert.equal((await reset(first, "new-secret")).status, 400);
  assert.equal((await reset(second, "new-secret")).status, 200);
});

test("after a failed email the person can try again at once", async () => {
  emailStatus = 500;
  assert.equal((await forgot(email)).status, 200);
  await wait(300);
  emailStatus = 200;
  await forgot(email);
  const token = getToken(await waitForEmail());
  assert.equal((await reset(token, "new-secret")).status, 200);
});

test("a new password signs out all other devices", async () => {
  const socket = await connect(user);
  const device = "a".repeat(32);
  const subscribed = await request("/api/push/subscriptions", {
    token: user.token,
    body: {
      deviceId: device,
      subscription: {
        endpoint: `https://fcm.googleapis.com/fcm/send/${round}`,
        keys: { p256dh: "abc", auth: "abc" },
      },
    },
  });
  assert.equal(subscribed.status, 201);

  await reset(await requestToken(), "new-secret");
  await wait(200);
  assert.equal(socket.connected, false);
  await assert.rejects(connect(user), /Authentication error/);
  const old = await request("/api/users", { token: user.token });
  assert.equal(old.status, 401);
  assert.equal(
    await db
      .collection("pushsubscriptions")
      .countDocuments({ deviceId: device }),
    0,
  );
});

test("people stay signed in with tokens from before this change", async () => {
  const token = jwt.sign({ id: user.user.id }, JWT_SECRET);
  assert.equal((await request("/api/users", { token })).status, 200);
});

test("invalid requests are refused", async () => {
  const token = await requestToken();
  assert.equal((await reset(token, "short")).status, 400);
  assert.equal((await reset("x".repeat(43), "new-secret")).status, 400);
  for (const bad of [{ $ne: null }, undefined, "", "x".repeat(5000)]) {
    assert.equal((await reset(bad, "new-secret")).status, 400);
  }
  assert.equal((await forgot({ $ne: null })).status, 400);
  // None of this used up the link
  assert.equal((await reset(token, "new-secret")).status, 200);
});

test("one address cannot send emails without limit", async () => {
  const ip = "198.51.100.1";
  for (let i = 0; i < 10; i++) {
    assert.equal((await forgot(`x${i}@example.com`, ip)).status, 200);
  }
  assert.equal((await forgot("x@example.com", ip)).status, 429);
});

test("sign up says which detail is already taken", async () => {
  const name = await signUp(`person${round}`, "other@example.com");
  assert.match((await name.json()).error, /username is already taken/);
  const address = await signUp("someone-else", email);
  assert.match((await address.json()).error, /Email already exists/);
});
