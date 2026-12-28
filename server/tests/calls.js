// Run with: npm test
import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import {
  befriend,
  connect,
  events,
  request,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

const RING_MS = 1500;
const RECONNECT_MS = 1000;
let users, alice, bob, carol, open;
let round = 0;

before(() =>
  startServer({
    CALL_RING_TIMEOUT_MS: String(RING_MS),
    CALL_RECONNECT_TIMEOUT_MS: String(RECONNECT_MS),
    TURN_URLS: "turn:turn.example.com:3478, turns:turn.example.com:5349",
    TURN_USERNAME: "turn-user",
    TURN_CREDENTIAL: "turn-pass",
  }),
);
after(stopServer);

// New users for every test, so calls never overlap between tests
beforeEach(async () => {
  round += 1;
  open = [];
  const create = async (name) => {
    const response = await request("/api/auth/register", {
      ip: `203.0.113.${round}`,
      body: {
        username: `${name}${round}`,
        email: `${name}${round}@example.com`,
        password: "secret12",
        gender: "other",
      },
    });
    return response.json();
  };
  users = await Promise.all(["alice", "bobby", "carol"].map(create));
  [alice, bob, carol] = users;
  await befriend(...users);
});
afterEach(() => open.forEach((socket) => socket.disconnect()));

const tab = async (account) => {
  const socket = await connect(account);
  open.push(socket);
  return socket;
};
const callUser = (socket, target) =>
  socket.emit("call-user", { targetUserId: target.user.id, offer: "offer" });
const answer = (socket, caller) =>
  socket.emit("answer-call", { targetUserId: caller.user.id, answer: "yes" });

const lastCall = async (account) => {
  await wait(150); // let the final database write finish
  const response = await request(`/api/calls/${account.user.id}`, {
    token: account.token,
  });
  return (await response.json())[0];
};
const isOnline = async (account) => {
  await wait(200);
  const response = await request("/api/users", { token: alice.token });
  const user = (await response.json()).find((u) => u.id === account.user.id);
  return user.isOnline;
};

// Connects a full call between Alice and Bob
const connectedCall = async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  callUser(aliceSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  answer(bobSocket, alice);
  await waitForEvent(aliceSocket, "call-answered");
  return { aliceSocket, bobSocket };
};

test("a user stays online until their last tab closes", async () => {
  const first = await tab(bob);
  const second = await tab(bob);
  const watcher = await tab(alice);
  second.disconnect();
  assert.equal(await isOnline(bob), true);
  assert.equal(events(watcher, "user-offline").length, 0);
  first.disconnect();
  assert.equal(await isOnline(bob), false);
  assert.equal((await waitForEvent(watcher, "user-offline")).id, bob.user.id);
});

test("a quick reload does not leave the user offline", async () => {
  const before = await tab(bob);
  before.disconnect();
  await tab(bob);
  assert.equal(await isOnline(bob), true);
});

test("a call rings in every tab, and answering stops the others", async () => {
  const aliceSocket = await tab(alice);
  const [first, second] = [await tab(bob), await tab(bob)];
  callUser(aliceSocket, bob);
  await waitForEvent(first, "incoming-call");
  await waitForEvent(second, "incoming-call");
  answer(first, alice);
  await waitForEvent(aliceSocket, "call-answered");
  await waitForEvent(second, "call-ended");
  assert.equal(events(first, "call-ended").length, 0);

  // Closing the tab that is not in the call changes nothing
  second.disconnect();
  await wait(RECONNECT_MS + 300);
  assert.equal(events(aliceSocket, "call-ended").length, 0);
});

test("duration counts from the answer, not from ringing", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  callUser(aliceSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  await wait(1200);
  answer(bobSocket, alice);
  await waitForEvent(aliceSocket, "call-answered");
  aliceSocket.emit("end-call", { targetUserId: bob.user.id, duration: 999 });
  await waitForEvent(bobSocket, "call-ended");
  const call = await lastCall(alice);
  assert.equal(call.status, "ended");
  assert.equal(call.duration, 0);
});

test("calling an offline user fails at once and is recorded", async () => {
  const aliceSocket = await tab(alice);
  callUser(aliceSocket, bob);
  const { reason } = await waitForEvent(aliceSocket, "call-unavailable");
  assert.equal(reason, "offline");
  assert.equal((await lastCall(bob)).status, "missed");
});

test("an unanswered call stops ringing and is missed", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  callUser(aliceSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  await wait(RING_MS);
  const { reason } = await waitForEvent(aliceSocket, "call-unavailable");
  assert.equal(reason, "no-answer");
  await waitForEvent(bobSocket, "call-ended");
  assert.equal((await lastCall(bob)).status, "missed");
});

test("hanging up or disconnecting while ringing is a missed call", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  for (const leave of [
    () => aliceSocket.emit("end-call", { targetUserId: bob.user.id }),
    () => aliceSocket.disconnect(),
  ]) {
    bobSocket.received.length = 0;
    callUser(aliceSocket, bob);
    await waitForEvent(bobSocket, "incoming-call");
    leave();
    await waitForEvent(bobSocket, "call-ended");
    assert.equal((await lastCall(bob)).status, "missed");
  }
  // Answering too late closes the call screen again
  bobSocket.received.length = 0;
  answer(bobSocket, alice);
  await waitForEvent(bobSocket, "call-ended");
});

test("declining tells the caller and frees both users", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  callUser(aliceSocket, bob);
  await waitForEvent(bobSocket, "incoming-call");
  bobSocket.emit("reject-call", { targetUserId: alice.user.id });
  await waitForEvent(aliceSocket, "call-rejected");
  assert.equal((await lastCall(alice)).status, "rejected");

  callUser(bobSocket, alice);
  await waitForEvent(aliceSocket, "incoming-call");
});

test("a third person gets busy and cannot disturb the call", async () => {
  const { aliceSocket, bobSocket } = await connectedCall();
  const carolSocket = await tab(carol);
  callUser(carolSocket, bob);
  const { reason } = await waitForEvent(carolSocket, "call-unavailable");
  assert.equal(reason, "busy");

  carolSocket.emit("end-call", { targetUserId: bob.user.id });
  carolSocket.emit("reject-call", { targetUserId: alice.user.id });
  carolSocket.emit("answer-call", { targetUserId: alice.user.id, answer: "x" });
  carolSocket.emit("ice-candidate", { candidate: "x" });
  await wait(300);
  assert.equal(events(bobSocket, "incoming-call").length, 1);
  for (const socket of [aliceSocket, bobSocket]) {
    assert.equal(events(socket, "call-ended").length, 0);
    assert.equal(events(socket, "ice-candidate").length, 0);
  }
});

test("candidates sent while ringing arrive after the answer", async () => {
  const aliceSocket = await tab(alice);
  const bobSocket = await tab(bob);
  callUser(aliceSocket, bob);
  aliceSocket.emit("ice-candidate", { candidate: "early" });
  await waitForEvent(bobSocket, "incoming-call");
  await wait(100);
  assert.equal(events(bobSocket, "ice-candidate").length, 0);

  answer(bobSocket, alice);
  bobSocket.emit("ice-candidate", { candidate: "from-bob" });
  aliceSocket.emit("ice-candidate", { candidate: "late" });
  assert.equal(
    (await waitForEvent(aliceSocket, "ice-candidate")).candidate,
    "from-bob",
  );
  await wait(100);
  assert.deepEqual(
    events(bobSocket, "ice-candidate").map((e) => e.candidate),
    ["early", "late"],
  );
});

test("a call survives a short disconnect but not a long one", async () => {
  const { aliceSocket, bobSocket } = await connectedCall();
  bobSocket.disconnect();
  const bobAgain = await tab(bob);
  bobAgain.emit("resume-call");
  await wait(RECONNECT_MS + 300);
  assert.equal(events(aliceSocket, "call-ended").length, 0);
  aliceSocket.emit("ice-candidate", { candidate: "after" });
  await waitForEvent(bobAgain, "ice-candidate");

  bobAgain.disconnect();
  await wait(RECONNECT_MS);
  await waitForEvent(aliceSocket, "call-ended");
  assert.equal((await lastCall(alice)).status, "ended");
});

test("ICE servers include TURN and require a login", async () => {
  assert.equal((await request("/api/calls/ice-servers")).status, 401);
  const response = await request("/api/calls/ice-servers", {
    token: alice.token,
  });
  const { iceServers } = await response.json();
  assert.deepEqual(iceServers.at(-1), {
    urls: ["turn:turn.example.com:3478", "turns:turn.example.com:5349"],
    username: "turn-user",
    credential: "turn-pass",
  });
});

test("stats count answered and missed calls", async () => {
  const { aliceSocket, bobSocket } = await connectedCall();
  await wait(1100);
  aliceSocket.emit("end-call", { targetUserId: bob.user.id });
  await waitForEvent(bobSocket, "call-ended");
  bobSocket.disconnect();
  await wait(100);
  callUser(aliceSocket, bob);
  await waitForEvent(aliceSocket, "call-unavailable");
  await lastCall(alice);

  const response = await request(`/api/users/stats/${alice.user.id}`, {
    token: alice.token,
  });
  const { user, calls } = await response.json();
  assert.equal(user.totalCalls, 1);
  assert.equal(calls.totalCalls, 2);
  assert.equal(calls.answeredCalls, 1);
  assert.equal(calls.missedCalls, 1);
  assert.equal(calls.totalDuration, 1);
  assert.equal(calls.averageDuration, 1);
});

test("clearing call history only affects your own list", async () => {
  const aliceSocket = await tab(alice);
  callUser(aliceSocket, bob);
  await waitForEvent(aliceSocket, "call-unavailable");
  assert.ok(await lastCall(alice));

  const clear = (account) =>
    request(`/api/calls/${alice.user.id}`, {
      method: "DELETE",
      token: account?.token,
    });
  assert.equal((await clear()).status, 401);
  assert.equal((await clear(bob)).status, 403);
  assert.ok(await lastCall(alice));

  assert.equal((await clear(alice)).status, 200);
  assert.equal(await lastCall(alice), undefined);
  assert.ok(await lastCall(bob));
  assert.equal((await lastCall(bob)).hiddenFor, undefined);

  // New calls show up again
  callUser(aliceSocket, bob);
  assert.ok(await lastCall(alice));
});
