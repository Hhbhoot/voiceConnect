// Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import {
  befriend,
  connect,
  getBaseUrl,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
  waitForEvent,
} from "./helpers.js";

const cloudinary = { uploads: [], deleted: [], fail: 0, failDelete: 0 };
let fake, alice, bob;
let count = 0;

const upload = (account, file, type = "image/jpeg") => {
  const form = new FormData();
  if (file) form.append("avatar", new Blob([file], { type }), "photo.jpg");
  return fetch(`${getBaseUrl()}/api/users/me/avatar`, {
    method: "PUT",
    headers: account ? { Authorization: `Bearer ${account.token}` } : {},
    body: form,
  });
};
const profile = (account) =>
  request("/api/users/me", { token: account.token }).then((r) => r.json());
const update = (account, body) =>
  request("/api/users/me", { token: account.token, method: "PATCH", body });
const changePassword = (account, body) =>
  request("/api/auth/change-password", { token: account.token, body });
const login = (email, password) =>
  request("/api/auth/login", { body: { email, password } });
const listed = async (viewer, id) =>
  (await (await request("/api/users", { token: viewer.token })).json()).find(
    (u) => u.id === id,
  );

before(async () => {
  fake = http.createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray()).toString("latin1");
    if (req.url.endsWith("/upload")) {
      if (cloudinary.fail) {
        const error = { message: "Invalid image file" };
        return res.writeHead(cloudinary.fail).end(JSON.stringify({ error }));
      }
      count += 1;
      const id = `voiceconnect/avatars/photo${count}`;
      cloudinary.uploads.push({
        folder: body.includes("voiceconnect/avatars"),
        body,
      });
      return res.end(
        JSON.stringify({
          public_id: id,
          secure_url: `https://res.cloudinary.com/test/image/upload/${id}.jpg`,
        }),
      );
    }
    if (req.url.endsWith("/image/destroy")) {
      if (cloudinary.failDelete) {
        const error = { message: "refused" };
        return res
          .writeHead(cloudinary.failDelete)
          .end(JSON.stringify({ error }));
      }
      cloudinary.deleted.push(
        body.match(/voiceconnect\/avatars\/photo\d+/)?.[0],
      );
      return res.end(JSON.stringify({ result: "ok" }));
    }
    res.writeHead(404).end("{}");
  });
  fake.listen(0, "127.0.0.1");
  await once(fake, "listening");

  await startServer({
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
    FAKE_CLOUDINARY_URL: `http://127.0.0.1:${fake.address().port}`,
    NODE_OPTIONS: `--import ${new URL("./fakeCloudinary.js", import.meta.url)}`,
    DELETION_SWEEP_MS: "300",
    DELETION_SETTLE_MS: "300",
  });
  alice = await (await signUp("alice")).json();
  bob = await (await signUp("bobby")).json();
  await befriend(alice, bob);
});

after(async () => {
  await stopServer();
  fake.close();
});

test("people see their own profile, with their email", async () => {
  assert.equal((await request("/api/users/me")).status, 401);
  const me = await profile(alice);
  assert.equal(me.username, "alice");
  assert.equal(me.email, "alice@example.com");
  assert.equal(me.password, undefined);
  assert.equal(me.avatarPublicId, undefined);
});

test("a new name is checked and everyone sees it", async () => {
  const watcher = await connect(bob);
  const response = await update(alice, { username: "  Alice Smith " });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).username, "Alice Smith");

  const event = await waitForEvent(watcher, "user-updated");
  assert.deepEqual(
    { id: event.id, username: event.username },
    { id: alice.user.id, username: "Alice Smith" },
  );
  assert.equal((await listed(bob, alice.user.id)).username, "Alice Smith");

  for (const [body, status] of [
    [{ username: "bobby" }, 409],
    [{ username: "ab" }, 400],
    [{ username: "x".repeat(31) }, 400],
    [{ email: "new@example.com" }, 400], // Not changeable here
    [{ gender: "unknown" }, 400],
  ]) {
    assert.equal(
      (await update(alice, body)).status,
      status,
      JSON.stringify(body),
    );
  }
  assert.equal((await profile(alice)).email, "alice@example.com");
});

test("messages and calls use the new name", async () => {
  const bobSocket = await connect(bob);
  const aliceSocket = await connect(alice);
  await update(alice, { username: "Alice Renamed" });
  await wait(100);
  const reply = await aliceSocket.timeout(3000).emitWithAck("send-message", {
    recipientId: bob.user.id,
    message: { content: "hi" },
  });
  assert.equal(reply.message.senderName, "Alice Renamed");
  aliceSocket.emit("call-user", { targetUserId: bob.user.id, offer: "o" });
  const call = await waitForEvent(bobSocket, "incoming-call");
  assert.equal(call.from.username, "Alice Renamed");
  aliceSocket.emit("end-call", { targetUserId: bob.user.id });
});

test("a profile photo can be set, replaced and removed", async () => {
  const watcher = await connect(bob);
  const first = await upload(alice, "jpeg data");
  assert.equal(first.status, 200);
  const photo1 = (await first.json()).avatar;
  assert.match(photo1, /^https:\/\/res\.cloudinary\.com\/test\/.+\.jpg$/);
  assert.ok(cloudinary.uploads.at(-1).folder, "stored with the avatars");
  assert.equal((await listed(bob, alice.user.id)).avatar, photo1);
  assert.equal((await waitForEvent(watcher, "user-updated")).avatar, photo1);

  const photo2 = (await (await upload(alice, "png data", "image/png")).json())
    .avatar;
  assert.notEqual(photo2, photo1);
  await wait(200);
  assert.ok(
    cloudinary.deleted.includes(
      photo1.match(/voiceconnect\/avatars\/photo\d+/)[0],
    ),
  );

  const removed = await request("/api/users/me/avatar", {
    token: alice.token,
    method: "DELETE",
  });
  assert.equal((await removed.json()).avatar, "");
  assert.equal((await listed(bob, alice.user.id)).avatar, "");
});

test("a photo that could not be deleted is deleted later", async () => {
  const idOf = (photo) => photo.match(/voiceconnect\/avatars\/photo\d+/)[0];
  const set = async () =>
    idOf((await (await upload(bob, "jpeg data")).json()).avatar);
  const first = await set();
  cloudinary.failDelete = 500;
  const second = await set();
  const removed = await request("/api/users/me/avatar", {
    token: bob.token,
    method: "DELETE",
  });
  assert.equal(removed.status, 200);
  const third = await set();
  await wait(100);
  cloudinary.failDelete = 0;
  const isDone = () =>
    [first, second].every((id) => cloudinary.deleted.includes(id));
  for (let i = 0; i < 150 && !isDone(); i++) await wait(20);
  assert.ok(isDone());
  await wait(500);
  assert.ok(!cloudinary.deleted.includes(third));
  assert.equal(idOf((await profile(bob)).avatar), third);
});

test("of several photos at once, only the one in use is kept", async () => {
  const before = count;
  const answers = await Promise.all([1, 2, 3].map(() => upload(bob, "jpeg")));
  assert.ok(answers.every(({ status }) => status === 200));
  await wait(200);
  const { avatar } = await profile(bob);
  const stored = [1, 2, 3]
    .map((n) => `voiceconnect/avatars/photo${before + n}`)
    .filter((id) => !cloudinary.deleted.includes(id));
  assert.equal(stored.length, 1);
  assert.ok(avatar.endsWith(`${stored[0]}.jpg`));
});

test("only real photos are accepted, and failures are explained", async () => {
  const before = cloudinary.uploads.length;
  assert.equal((await upload(null, "x")).status, 401);
  for (const type of ["image/svg+xml", "text/html", "application/pdf"]) {
    const response = await upload(alice, "<svg/>", type);
    assert.equal(response.status, 400, type);
    assert.match((await response.json()).error, /JPG, PNG or WebP/);
  }
  assert.equal((await upload(alice, null)).status, 400);
  const tooBig = await upload(alice, Buffer.alloc(5 * 1024 * 1024 + 1));
  assert.equal(tooBig.status, 400);
  assert.match((await tooBig.json()).error, /5 MB/);
  assert.equal(cloudinary.uploads.length, before);

  cloudinary.fail = 500;
  const failed = await upload(alice, "jpeg data");
  cloudinary.fail = 0;
  assert.equal(failed.status, 500);
  assert.match((await failed.json()).error, /could not be uploaded/);
});

test("chat uploads tell bad files from temporary problems", async () => {
  const send = async (kind, file, type) => {
    const form = new FormData();
    form.append(kind, new Blob([file], { type }), "file");
    const response = await fetch(`${getBaseUrl()}/api/upload/${kind}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}` },
      body: form,
    });
    return response.status;
  };
  const megabytes = (n) => Buffer.alloc(n * 1024 * 1024 + 1);

  assert.equal(await send("image", "jpeg data", "image/jpeg"), 200);
  assert.equal(await send("audio", "webm data", "audio/webm"), 200);
  assert.equal(await send("image", "text", "text/plain"), 400);
  assert.equal(await send("audio", "text", "text/plain"), 400);
  assert.equal(await send("image", megabytes(5), "image/jpeg"), 400);
  assert.equal(await send("audio", megabytes(10), "audio/webm"), 400);
  cloudinary.fail = 400;
  assert.equal(await send("image", "not a photo", "image/jpeg"), 400);
  cloudinary.fail = 500;
  assert.equal(await send("image", "jpeg data", "image/jpeg"), 500);
  cloudinary.fail = 0;
});

test("changing the password signs out the other devices only", async () => {
  const carol = await (await signUp("carol")).json();
  const thisDevice = "a".repeat(32);
  const here = await connect(carol, carol.user, { deviceId: thisDevice });
  const elsewhere = await connect(carol, carol.user, {
    deviceId: "b".repeat(32),
  });

  const wrong = await changePassword(carol, {
    currentPassword: "not-it",
    newPassword: "new-secret",
  });
  assert.equal(wrong.status, 400); // Not 401: that would sign the app out
  assert.match((await wrong.json()).error, /current password/);
  assert.equal(
    (
      await changePassword(carol, {
        currentPassword: "secret12",
        newPassword: "short",
      })
    ).status,
    400,
  );

  const response = await changePassword(carol, {
    currentPassword: "secret12",
    newPassword: "new-secret",
    deviceId: thisDevice,
  });
  assert.equal(response.status, 200);
  const session = await response.json();
  await wait(300);
  assert.equal(elsewhere.connected, false);
  assert.equal(here.connected, true);

  assert.equal(
    (await request("/api/users", { token: carol.token })).status,
    401,
  );
  assert.equal(
    (await request("/api/users", { token: session.token })).status,
    200,
  );
  assert.equal((await login("carol@example.com", "secret12")).status, 401);
  assert.equal((await login("carol@example.com", "new-secret")).status, 200);
});

test("guessing the current password is limited", async () => {
  const dave = await (await signUp("dave")).json();
  for (let i = 0; i < 10; i++) {
    await changePassword(dave, {
      currentPassword: "wrong",
      newPassword: "new-secret",
    });
  }
  const limited = await changePassword(dave, {
    currentPassword: "secret12",
    newPassword: "new-secret",
  });
  assert.equal(limited.status, 429);
});
