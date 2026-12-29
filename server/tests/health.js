// Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  getDatabaseProcess,
  request,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

let database;

before(async () => {
  await startServer();
  database = getDatabaseProcess();
});
after(() => {
  database?.kill("SIGCONT"); // In case a test failed while it was paused
  return stopServer();
});

test("says that all is well, to everyone", async () => {
  const response = await request("/api/health");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "ok" });
  // Some monitoring services only ask for the headers
  const headers = await request("/api/health", { method: "HEAD" });
  assert.equal(headers.status, 200);
});

test("notices a database that does not answer, and when it is back", async () => {
  database.kill("SIGSTOP");
  const start = Date.now();
  const response = await request("/api/health");
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "error" });
  assert.ok(Date.now() - start < 5000);

  database.kill("SIGCONT");
  for (let i = 0; (await request("/api/health")).status !== 200; i++) {
    assert.ok(i < 20, "still not well");
    await wait(200);
  }
});

test("notices a database that is gone", async () => {
  database.kill("SIGKILL");
  await wait(300);
  const response = await request("/api/health");
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "error" });
});
