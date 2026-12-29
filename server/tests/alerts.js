// Run with: npm test
// Emails about problems on the server
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import mongoose from "mongoose";
import {
  getBaseUrl,
  getDatabaseUrl,
  getServerProcess,
  request,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

const PAUSE = 4000;
const emails = [];
let emailService, database;
let emailStatus = 200;

const fileUrl = (name) => new URL(name, import.meta.url);

before(async () => {
  emailService = http.createServer(async (req, res) => {
    const body = JSON.parse(Buffer.concat(await req.toArray()).toString());
    if (emailStatus === 200) emails.push(body);
    res.writeHead(emailStatus).end("{}");
  });
  emailService.listen(0, "127.0.0.1");
  await once(emailService, "listening");
  await startServer({
    BREVO_API_KEY: "test-key",
    EMAIL_FROM: "VoiceConnect <no-reply@app.example>",
    ALERT_EMAIL: "owner@app.example",
    ALERT_DELAY_MS: "300",
    ALERT_PAUSE_MS: String(PAUSE),
    FAKE_EMAIL_URL: `http://127.0.0.1:${emailService.address().port}`,
    NODE_OPTIONS: `--import ${fileUrl("./fakeEmailService.js")} --import ${fileUrl("./failOnSignal.js")}`,
  });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  await stopServer();
  emailService.close();
});

const fail = () => getServerProcess().kill("SIGUSR2");
const waitForEmails = async (count, time = 3000) => {
  for (let i = 0; i < time / 50 && emails.length < count; i++) await wait(50);
  assert.equal(emails.length, count);
};

test("wrong requests are refused without an alert", async () => {
  const broken = await fetch(`${getBaseUrl()}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{broken",
  });
  assert.equal(broken.status, 400);
  assert.deepEqual(await broken.json(), { error: "Invalid request" });
  await wait(800);
  assert.equal(emails.length, 0);
});

test("errors are counted in one email, without private details", async () => {
  fail();
  await wait(50);
  fail();
  await waitForEmails(1);
  const [{ to, subject, text }] = emails;
  assert.deepEqual(to, ["owner@app.example"]);
  assert.equal(subject, "VoiceConnect problem: Login error and 1 more");
  assert.match(text, /Login error\n {2}Times: 2, from /);
  assert.match(text, /Type: Error, code 11000/);
  assert.match(text, /Place: tests\/failOnSignal\.js:\d+/);
  assert.doesNotMatch(text, /@|wrote|hello|private/);
});

test("more errors wait until the pause is over", async () => {
  fail();
  await wait(1000);
  assert.equal(emails.length, 1);
  await waitForEmails(2, PAUSE + 2000);
});

test("an email that fails is sent later", async () => {
  await wait(PAUSE);
  emailStatus = 500;
  fail();
  await wait(1000);
  emailStatus = 200;
  await waitForEmails(3, PAUSE + 2000);
  assert.match(emails[2].text, /Login error\n {2}Time: /);
});

test("a crash is told at once, and the server stops", async () => {
  const exited = once(getServerProcess(), "exit");
  getServerProcess().kill("SIGHUP");
  assert.equal((await exited)[0], 1);
  await waitForEmails(4);
  assert.equal(emails[3].subject, "VoiceConnect crashed");
  assert.doesNotMatch(emails[3].text, /@/);
  await assert.rejects(request("/"));
  const times = await database.collection("alerttimes").find().toArray();
  assert.deepEqual(times.map(({ _id }) => _id).sort(), ["crash", "errors"]);
});
