// Messages that arrive while the user reads the chat. Run with: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createGroup, find, send as sendInGroup } from "./groupHelpers.js";
import {
  befriend,
  connect,
  request,
  signUp,
  startServer,
  stopServer,
  wait,
} from "./helpers.js";

let alice, bob, aliceSocket, bobSocket;

before(async () => {
  await startServer({
    NODE_OPTIONS: `--import ${new URL("./slowCounts.js", import.meta.url)}`,
  });
  [alice, bob] = await Promise.all(
    ["alice", "bobby"].map(async (name) => (await signUp(name)).json()),
  );
  await befriend(alice, bob);
  [aliceSocket, bobSocket] = await Promise.all([connect(alice), connect(bob)]);
});
after(stopServer);

// What the app shows after these events: new messages count, and reading
// replaces the count. Null if it loads the count from the server.
const shown = (messageEvent, readEvent, getCount) =>
  bobSocket.received.reduce((count, { event, data }) => {
    if (event === readEvent) return getCount(data);
    if (event !== messageEvent || count === null) return count;
    return count + 1;
  }, 0);

const check = async (getShown, getUnread) => {
  let count, unread;
  for (let i = 0; i < 20; i++) {
    await wait(20);
    [count, unread] = [getShown(), await getUnread()];
    if (i > 5 && (count === null || count === unread)) return;
  }
  assert.equal(count, unread, JSON.stringify(bobSocket.received));
};

test("in a private chat they stay in the unread count", async () => {
  const write = (content) =>
    aliceSocket.timeout(3000).emitWithAck("send-message", {
      recipientId: bob.user.id,
      message: { content },
    });
  const read = () =>
    bobSocket.emit("mark-messages-read", { senderId: alice.user.id });
  const getUnread = async () => {
    const path = `/api/conversations/${bob.user.id}`;
    const response = await request(path, { token: bob.token });
    return (await response.json())[0].unreadCount;
  };
  for (let delay = 0; delay < 60; delay += 4) {
    await write("before");
    await wait(20);
    bobSocket.received.length = 0;
    read();
    await wait(delay);
    await write("during");
    await check(
      () =>
        shown("message", "messages-read", ({ hasNewer }) =>
          hasNewer ? null : 0,
        ),
      getUnread,
    );
    read();
    await wait(100);
  }
});

test("in a group they stay in the unread count", async () => {
  const group = await createGroup(alice, [bob]);
  for (let delay = 0; delay < 60; delay += 4) {
    const { message } = await sendInGroup(aliceSocket, group);
    await wait(20);
    bobSocket.received.length = 0;
    const read = ({ id }) =>
      bobSocket.emit("group-read", { groupId: group.id, messageId: id });
    read(message);
    await wait(delay);
    const during = await sendInGroup(aliceSocket, group);
    await check(
      () =>
        shown("group-message", "group-read", ({ unreadCount }) =>
          unreadCount > 0 ? null : 0,
        ),
      async () => (await find(bob, group)).unreadCount,
    );
    read(during.message);
    await wait(100);
  }
});
