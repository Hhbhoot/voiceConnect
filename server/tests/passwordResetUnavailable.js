// Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { request, signUp, startServer, stopServer } from "./helpers.js";

before(() =>
  startServer({
    NODE_ENV: "production",
    RESEND_API_KEY: "",
    EMAIL_FROM: "",
    APP_URL: "https://app.example",
  }),
);
after(stopServer);

test("without an email service, people are told so", async () => {
  await signUp("alice");
  for (const email of ["alice@example.com", "nobody@example.com"]) {
    const response = await request("/api/auth/forgot-password", {
      body: { email },
    });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /not available/);
  }
});
