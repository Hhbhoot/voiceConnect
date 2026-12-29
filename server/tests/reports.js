// Run with: npm test
// Reports about people
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import mongoose from "mongoose";
import {
  befriend,
  connect,
  getDatabaseUrl,
  request,
  signUpWithCode,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

const emails = [];
let alice, bob, database, emailService;
let round = 0;

before(async () => {
  emailService = http.createServer(async (req, res) => {
    emails.push(JSON.parse(Buffer.concat(await req.toArray()).toString()));
    res.end("{}");
  });
  emailService.listen(0, "127.0.0.1");
  await once(emailService, "listening");
  await startServer({
    RESEND_API_KEY: "test-key",
    EMAIL_FROM: "VoiceConnect <no-reply@app.example>",
    REPORT_EMAIL: "owner@app.example",
    FAKE_EMAIL_URL: `http://127.0.0.1:${emailService.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeEmailService.js", import.meta.url)}`,
  });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  await stopServer();
  emailService.close();
});

beforeEach(async () => {
  round += 1;
  alice = await signUpWithCode(emails, `alice${round}`);
  bob = await signUpWithCode(emails, `bobby${round}`);
  emails.length = 0;
});

const send = (socket, partner, content) =>
  socket.timeout(3000).emitWithAck("send-message", {
    recipientId: partner.user.id,
    message: { content },
  });
const report = (account, partner, body) =>
  request(`/api/reports/${partner.user.id}`, { token: account.token, body });
const savedReports = () =>
  database
    .collection("reports")
    .find({ reporter: new mongoose.Types.ObjectId(alice.user.id) })
    .toArray();

test("a report is saved and emailed, with messages if chosen", async () => {
  await befriend(alice, bob);
  const [aliceSocket, bobSocket] = [await connect(alice), await connect(bob)];
  await send(bobSocket, alice, "something rude");
  await bobSocket.timeout(3000).emitWithAck("send-message", {
    recipientId: alice.user.id,
    message: {
      type: "image",
      content: "Photo",
      imageUrl: "https://example.com/a.jpg",
      caption: "rude caption",
    },
  });
  await send(aliceSocket, bob, "stop it");
  await wait(100);
  bobSocket.received.length = 0;

  const response = await report(alice, bob, {
    reason: "harassment",
    details: " He is rude ",
    includeMessages: true,
  });
  assert.equal(response.status, 201);
  assert.equal((await report(alice, bob, { reason: "spam" })).status, 201);
  await wait(200);
  assert.deepEqual(bobSocket.received, []); // Not told

  const [first, second] = await savedReports();
  assert.equal(first.reported.toString(), bob.user.id);
  assert.equal(first.reportedName, bob.user.username);
  assert.equal(first.details, "He is rude");
  assert.deepEqual(
    first.messages.map((m) => [m.sender.toString(), m.content]),
    [
      [bob.user.id, "something rude"],
      [bob.user.id, "Photo"],
      [alice.user.id, "stop it"],
    ],
  );
  assert.equal(first.messages[1].caption, "rude caption");
  assert.equal(first.messages[1].url, "https://example.com/a.jpg");
  assert.deepEqual(second.messages, []);

  const email = emails.find((e) => e.subject.includes("harassment"));
  assert.equal(emails.length, 2);
  assert.deepEqual(email.to, ["owner@app.example"]);
  assert.match(email.text, /He is rude/);
  assert.match(email.text, new RegExp(bob.user.id));
  assert.doesNotMatch(email.text, /something rude/);
  assert.equal(email.html, undefined);
});

test("reports are checked and limited", async () => {
  const path = `/api/reports/${bob.user.id}`;
  assert.equal((await request(path, { method: "POST" })).status, 401);
  const nobody = { user: { id: "a".repeat(24) } };
  for (const [partner, body, status] of [
    [bob, {}, 400],
    [bob, { reason: "boring" }, 400],
    [bob, { reason: "spam", details: "x".repeat(1001) }, 400],
    [bob, { reason: "spam", details: { $ne: 1 } }, 400],
    [bob, { reason: "spam", includeMessages: "yes" }, 400],
    [alice, { reason: "spam" }, 400],
    [nobody, { reason: "spam" }, 404],
  ]) {
    const response = await report(alice, partner, body);
    assert.equal(response.status, status);
    assert.equal(typeof (await response.json()).error, "string");
  }
  assert.deepEqual(await savedReports(), []);
  for (let i = 0; i < 3; i++) await report(alice, bob, { reason: "spam" });
  assert.equal((await report(alice, bob, { reason: "spam" })).status, 429);
});
