// Run with: npm test
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import mongoose from "mongoose";
import {
  getBaseUrl,
  getDatabaseUrl,
  request,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

const emails = [];
let service, emailStatus, database, person;
let round = 0;

const post = (path, body) =>
  request(`/api/auth/${path}`, { ip: `203.0.113.${round}`, body });
const register = (changes) =>
  post("register", { ...person, gender: "other", ...changes });
const confirm = (code, changes) =>
  post("confirm-email", {
    email: person.email,
    password: person.password,
    code,
    ...changes,
  });
const login = (password = person.password) =>
  post("login", { email: person.email, password });
const resend = (password = person.password) =>
  post("resend-code", { email: person.email, password });
const inbox = (address = person.email) =>
  emails.filter(({ to }) => to[0].toLowerCase() === address.toLowerCase());
const lastCode = () =>
  inbox()
    .at(-1)
    .text.match(/^\d{6}$/m)[0];
const wrong = (code) => (code === "000000" ? "000001" : "000000");
const signups = () => database.collection("signups");
const stored = () => signups().findOne({ email: person.email.toLowerCase() });
const users = () =>
  database
    .collection("users")
    .countDocuments({ email: person.email.toLowerCase() });

before(async () => {
  service = http.createServer(async (req, res) => {
    const body = JSON.parse(Buffer.concat(await req.toArray()).toString());
    if (emailStatus === 200) emails.push(body);
    res.writeHead(emailStatus).end("{}");
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  await startServer({
    NODE_ENV: "production",
    RESEND_API_KEY: "test-key",
    EMAIL_FROM: "VoiceConnect <no-reply@app.example>",
    FAKE_EMAIL_URL: `http://127.0.0.1:${service.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeEmailService.js", import.meta.url)}`,
  });
  database = await mongoose.createConnection(getDatabaseUrl()).asPromise();
});
after(async () => {
  await database?.close();
  await stopServer();
  service?.close();
});
beforeEach(() => {
  round += 1;
  emailStatus = 200;
  person = {
    username: `person${round}`,
    email: `Person${round}@example.com`,
    password: "secret12",
  };
});

test("the account exists once the code is entered", async () => {
  const response = await register();
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "EMAIL_NOT_CONFIRMED");
  assert.equal(await users(), 0);

  const [email] = inbox();
  const code = lastCode();
  assert.ok(email.html.includes(code));
  assert.ok(!email.text.includes(person.username), "contains the username");

  const early = await login();
  assert.equal(early.status, 403);
  const refusal = await early.json();
  assert.equal(refusal.code, "EMAIL_NOT_CONFIRMED");
  assert.equal(refusal.token, undefined);
  assert.equal((await login("wrong-one")).status, 401);

  const confirmed = await confirm(code);
  assert.equal(confirmed.status, 201);
  const { token, user } = await confirmed.json();
  assert.equal(user.username, person.username);
  assert.equal((await request("/api/users", { token })).status, 200);
  assert.equal((await login()).status, 200);
  assert.equal(await stored(), null);
  assert.equal((await confirm(code)).status, 404);
  assert.match((await (await register()).json()).error, /already exists/);
});

test("neither the code nor the password is stored", async () => {
  await register();
  const text = JSON.stringify(await stored());
  assert.ok(!text.includes(lastCode()));
  assert.ok(!text.includes(person.password));
});

test("a code can only be tried five times, also at once", async () => {
  await register();
  const code = lastCode();
  const tries = await Promise.all(
    Array.from({ length: 8 }, () => confirm(wrong(code))),
  );
  assert.ok(tries.every(({ status }) => status === 400));
  assert.equal((await stored()).attempts, 5);
  assert.equal((await confirm(code)).status, 400);
  assert.equal((await resend()).status, 200);
  assert.equal((await confirm(lastCode())).status, 201);
});

test("a new code replaces the old one, which also expires", async () => {
  await register();
  const old = lastCode();
  await signups().updateOne(
    { email: person.email.toLowerCase() },
    { $set: { codeExpiresAt: new Date(Date.now() - 1) } },
  );
  assert.equal((await confirm(old)).status, 400);
  await resend();
  if (lastCode() !== old) assert.equal((await confirm(old)).status, 400);
  assert.equal((await confirm(lastCode())).status, 201);
});

test("the code only works with the password it was made for", async () => {
  // Someone else signs up with this person's address
  await register({ password: "attacker1", username: `other${round}` });
  const stolen = lastCode();
  assert.equal((await confirm(stolen)).status, 404);
  assert.equal((await resend()).status, 404);
  assert.equal((await login()).status, 401);

  // The person signs up too: the other sign-up is gone
  await register();
  const own = lastCode();
  assert.equal((await confirm(own, { password: "attacker1" })).status, 404);
  assert.equal((await confirm(own)).status, 201);
  assert.equal(await users(), 1);
});

test("an unconfirmed sign-up does not keep the username", async () => {
  await register({ email: `typo${round}@example.com` });
  assert.equal((await register()).status, 403);
  assert.equal((await confirm(lastCode())).status, 201);

  // The other one is too late
  const late = { email: `typo${round}@example.com` };
  const code = inbox(late.email).at(-1).subject.slice(0, 6);
  const response = await confirm(code, late);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /username was taken/);
  const again = await register({ ...late });
  assert.match((await again.json()).error, /username is already taken/);
});

test("a sign-up ends after a day", async () => {
  await register();
  const { expiresAt } = await stored();
  assert.ok(expiresAt - Date.now() > 23 * 3600 * 1000);
  const index = (await signups().indexes()).find(({ key }) => key.expiresAt);
  assert.equal(index.expireAfterSeconds, 0);
  await signups().updateOne(
    { email: person.email.toLowerCase() },
    { $set: { expiresAt: new Date(Date.now() - 1) } },
  );
  assert.equal((await confirm(lastCode())).status, 404);
  assert.equal((await register()).status, 403);
});

test("a failed email is told, and the person can try again", async () => {
  emailStatus = 500;
  const response = await register();
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /could not send an email/);
  emailStatus = 200;
  assert.equal((await register()).status, 403);
  const code = lastCode();
  emailStatus = 500;
  assert.equal((await resend()).status, 500);
  assert.equal((await register()).status, 503);
  // Nothing new was sent, so the code the person has still works
  assert.equal((await confirm(code)).status, 201);
});

test("emails to one address are limited, from anywhere", async () => {
  const ask = (i) =>
    request("/api/auth/register", {
      ip: `198.51.100.${i}`,
      body: { ...person, gender: "other" },
    });
  for (let i = 0; i < 10; i++) assert.equal((await ask(i)).status, 403);
  assert.equal((await ask(11)).status, 429);
  assert.equal(inbox().length, 10);
});

test("emails that fail or are not waited for count too", async () => {
  await register();
  emailStatus = 500;
  for (let i = 0; i < 4; i++) assert.equal((await resend()).status, 500);
  emailStatus = 200;
  for (let i = 0; i < 5; i++) {
    const controller = new AbortController();
    const aborted = fetch(`${getBaseUrl()}/api/auth/resend-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(person),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    await aborted.catch(() => {});
  }
  await wait(300);
  assert.equal((await resend()).status, 429);
  // Requests that are refused before do not count
  const other = { ...person, email: `x${person.email}` };
  for (let i = 0; i < 5; i++) {
    const response = await register({ email: other.email, username: "a" });
    assert.equal(response.status, 400);
  }
  assert.equal((await register(other)).status, 403);
});

test("confirming twice says to sign in", async () => {
  await register();
  const code = lastCode();
  const answers = await Promise.all([confirm(code), confirm(code)]);
  const refused = answers.find(({ status }) => status !== 201);
  assert.ok(answers.some(({ status }) => status === 201));
  assert.match((await refused.json()).error, /Sign in/);
  assert.match((await (await confirm(code)).json()).error, /Sign in/);
  assert.equal(await users(), 1);
});

test("the sign-up lasts as long as its newest code", async () => {
  await register();
  await signups().updateOne(
    { email: person.email.toLowerCase() },
    { $set: { expiresAt: new Date(Date.now() + 60000) } },
  );
  await resend();
  const { expiresAt, codeExpiresAt } = await stored();
  assert.ok(expiresAt >= codeExpiresAt);
});

test("invalid requests are refused", async () => {
  await register();
  for (const bad of ["12345", "1234567", "abcdef", 123456, { $ne: 1 }, null]) {
    assert.equal((await confirm(bad)).status, 400);
  }
  assert.equal((await stored()).attempts, 0);
  const query = await confirm("000000", { email: { $ne: null } });
  assert.equal(query.status, 400);
  assert.equal((await register({ username: "  a  " })).status, 400);
  for (const path of ["register", "resend-code", "login"]) {
    const response = await post(path, { email: { toString: "x" } });
    assert.equal(response.status, 400, path);
  }
});
