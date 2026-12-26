import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  Outbox,
  RefusedError,
  ServerError,
  type NewOutboxMessage,
  type OutboxMessage,
} from "./outbox";

const createStorage = () => {
  const saved = new Map<string, OutboxMessage>();
  return {
    saved,
    getAll: vi.fn(async () => [...saved.values()]),
    put: vi.fn(async (m: OutboxMessage) => void saved.set(m.clientId, m)),
    update: vi.fn(async (m: OutboxMessage) => {
      if (saved.has(m.clientId)) saved.set(m.clientId, m);
    }),
    clear: vi.fn(async () => saved.clear()),
    remove: vi.fn(async (ids: string[]) =>
      ids.forEach((id) => saved.delete(id)),
    ),
  };
};

const message = (
  clientId: string,
  extra: Partial<NewOutboxMessage> = {},
): NewOutboxMessage => ({
  id: clientId,
  clientId,
  senderId: "alice",
  senderName: "alice",
  recipientId: "bob",
  recipient: { id: "bob", username: "bob", avatar: "" },
  content: clientId,
  timestamp: new Date().toISOString(),
  type: "text",
  ...extra,
});

const setUp = (storage = createStorage()) => {
  const server = { connected: true, received: [] as string[] };
  const transport = {
    isConnected: () => server.connected,
    upload: vi.fn(async () => ({ imageUrl: "https://example.com/p.jpg" })),
    send: vi.fn(async (m: OutboxMessage) => {
      server.received.push(m.clientId);
      return { ...m, id: `saved-${m.clientId}`, delivery: undefined };
    }),
  };
  const outbox = new Outbox({ storage, transport });
  const ids = () => outbox.getMessages().map((m) => m.clientId);
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return { outbox, storage, server, transport, ids, settle };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Outbox", () => {
  it("sends one after the other, in order", async () => {
    const { outbox, storage, server, ids, settle } = setUp();
    await outbox.open("alice");
    const sent: string[] = [];
    outbox.onSent((m) => sent.push(m.id));
    ["1", "2", "3"].forEach((id) => outbox.add(message(id)));
    expect(ids()).toEqual(["1", "2", "3"]);
    await settle();
    expect(server.received).toEqual(["1", "2", "3"]);
    expect(sent).toEqual(["saved-1", "saved-2", "saved-3"]);
    expect(ids()).toEqual([]);
    expect(storage.saved.size).toBe(0);
  });

  it("keeps messages written offline, also after a reload", async () => {
    const first = setUp();
    await first.outbox.open("alice");
    first.server.connected = false;
    ["1", "2"].forEach((id) => first.outbox.add(message(id)));
    await vi.advanceTimersByTimeAsync(600000);
    expect(first.server.received).toEqual([]);
    expect(first.outbox.getMessages()[0].delivery).toBe("sending");

    const reloaded = setUp(first.storage);
    reloaded.server.connected = false;
    await reloaded.outbox.open("alice");
    expect(reloaded.ids()).toEqual(["1", "2"]);
    reloaded.server.connected = true;
    await reloaded.outbox.flush();
    expect(reloaded.server.received).toEqual(["1", "2"]);
    expect(first.storage.saved.size).toBe(0);
  });

  it("waits for the connection if it is lost while sending", async () => {
    const { outbox, server, transport, ids, settle } = setUp();
    await outbox.open("alice");
    transport.send.mockImplementationOnce(async () => {
      server.connected = false;
      throw new Error("disconnected");
    });
    outbox.add(message("1"));
    outbox.add(message("2"));
    await settle();
    expect(ids()).toEqual(["1", "2"]);
    server.connected = true;
    await outbox.flush();
    expect(server.received).toEqual(["1", "2"]);
  });

  it("tries again by itself, in order, and does not hold up others", async () => {
    const { outbox, server, transport, settle } = setUp();
    await outbox.open("alice");
    transport.send.mockRejectedValueOnce(new Error("timeout"));
    outbox.add(message("1"));
    outbox.add(message("2"));
    outbox.add(message("other", { recipientId: "carol" }));
    await settle();
    expect(server.received).toEqual(["other"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.received).toEqual(["other", "1", "2"]);
  });

  it("gives up after five attempts, until the user retries", async () => {
    const { outbox, server, transport } = setUp();
    await outbox.open("alice");
    const failed = vi.fn();
    outbox.onFailed(failed);
    transport.send.mockRejectedValue(new Error("timeout"));
    outbox.add(message("1"));
    await vi.advanceTimersByTimeAsync(29000);
    expect(transport.send.mock.calls.length).toBe(4);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600000);
    expect(transport.send.mock.calls.length).toBe(5);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(outbox.getMessages()[0].delivery).toBe("failed");

    transport.send.mockImplementation(async (m) => {
      server.received.push(m.clientId);
      return { ...m, delivery: undefined };
    });
    outbox.retry("1");
    await vi.advanceTimersByTimeAsync(0);
    expect(server.received).toEqual(["1"]);
  });

  it("tries again after reconnecting, but not what was refused", async () => {
    const { outbox, server, transport, settle } = setUp();
    await outbox.open("alice");
    transport.send.mockRejectedValueOnce(new RefusedError("Too long"));
    outbox.add(message("refused"));
    await settle();
    // The connection is dead, which nobody noticed yet
    for (let i = 0; i < 5; i++) {
      transport.send.mockRejectedValueOnce(new Error("timeout"));
    }
    outbox.add(message("1"));
    await vi.advanceTimersByTimeAsync(60000);
    expect(outbox.getMessages().map((m) => m.delivery)).toEqual([
      "failed",
      "failed",
    ]);
    await outbox.connected();
    expect(server.received).toEqual(["1"]);
    expect(outbox.getMessages()).toHaveLength(1);
  });

  it("does not start over after reconnecting if the server had a problem", async () => {
    const { outbox, transport } = setUp();
    await outbox.open("alice");
    transport.send.mockRejectedValue(new ServerError("database"));
    outbox.add(message("1"));
    await vi.advanceTimersByTimeAsync(60000);
    await outbox.connected();
    expect(transport.send).toHaveBeenCalledTimes(5);
    expect(outbox.getMessages()[0].delivery).toBe("failed");
  });

  it("tells other tabs what was sent, but only those of the same user", async () => {
    const { outbox } = setUp();
    await outbox.open("alice");
    const sent = vi.fn();
    outbox.onSent(sent);
    await outbox.changedElsewhere(message("1"));
    await outbox.changedElsewhere(message("2", { senderId: "mallory" }));
    expect(sent.mock.calls.map(([m]) => m.id)).toEqual(["1"]);
  });

  it("does not hold up others during a slow upload", async () => {
    const { outbox, server, transport, settle } = setUp();
    await outbox.open("alice");
    transport.upload.mockImplementationOnce(() => new Promise(() => {}));
    outbox.add(message("photo", { type: "image", upload: new Blob(["x"]) }));
    outbox.add(message("after photo"));
    await settle();
    transport.send.mockRejectedValueOnce(new Error("timeout"));
    outbox.add(message("other", { recipientId: "carol" }));
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.received).toEqual(["other"]);
  });

  it("counts attempts together with other tabs", async () => {
    const storage = createStorage();
    const [a, b] = [setUp(storage), setUp(storage)];
    await a.outbox.open("alice");
    a.transport.send.mockRejectedValue(new Error("timeout"));
    a.outbox.add(message("1"));
    await vi.advanceTimersByTimeAsync(60000);
    const failed = vi.fn();
    b.outbox.onFailed(failed);
    await b.outbox.open("alice");
    expect(b.server.received).toEqual([]);
    b.outbox.retry("1");
    await b.settle();
    expect(b.server.received).toEqual(["1"]);
  });

  it("is not disturbed by an error while showing the message", async () => {
    const { outbox, server, ids, settle } = setUp();
    await outbox.open("alice");
    outbox.onSent(() => {
      throw new Error("render error");
    });
    outbox.add(message("1"));
    await settle();
    expect(server.received).toEqual(["1"]);
    expect(ids()).toEqual([]);
  });

  it("deletes stored messages on sign-out before they were loaded", async () => {
    const { outbox, storage } = setUp();
    storage.saved.set("1", { ...message("1"), delivery: "sending", order: 1 });
    storage.getAll.mockRejectedValueOnce(new Error("slow"));
    storage.getAll.mockRejectedValueOnce(new Error("slow"));
    await outbox.open("alice");
    expect(await outbox.countUnsent()).toBe(1);
    await outbox.clear();
    expect(storage.saved.size).toBe(0);
  });

  it("shows why the server refused one, and sends the next", async () => {
    const { outbox, server, transport, ids, settle } = setUp();
    await outbox.open("alice");
    transport.send.mockRejectedValueOnce(new RefusedError("Too long"));
    outbox.add(message("1"));
    outbox.add(message("2"));
    await settle();
    expect(server.received).toEqual(["2"]);
    expect(outbox.getMessages()[0]).toMatchObject({
      delivery: "failed",
      error: "Too long",
    });
    outbox.remove("1");
    expect(ids()).toEqual([]);
  });

  it("does not upload again if only sending fails", async () => {
    const { outbox, transport } = setUp();
    await outbox.open("alice");
    transport.send.mockRejectedValueOnce(new Error("timeout"));
    outbox.add(message("1", { type: "image", upload: new Blob(["x"]) }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(transport.upload).toHaveBeenCalledTimes(1);
    expect(transport.send.mock.lastCall![0].imageUrl).toBe(
      "https://example.com/p.jpg",
    );
    expect(outbox.getMessages()).toEqual([]);
  });

  it("deletes everything on sign-out, also during an upload", async () => {
    const { outbox, storage, transport, server, settle } = setUp();
    await outbox.open("alice");
    let finish = () => {};
    transport.upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ imageUrl: "x" });
        }),
    );
    outbox.add(message("1", { type: "image", upload: new Blob(["x"]) }));
    outbox.add(message("2"));
    await settle();
    await outbox.clear();
    finish();
    await settle();
    expect(server.received).toEqual([]);
    expect(storage.saved.size).toBe(0);
  });

  it("never sends or keeps messages of someone else", async () => {
    const { outbox, storage, server, ids } = setUp();
    storage.saved.set("1", {
      ...message("1"),
      delivery: "sending",
      order: 1,
    });
    await outbox.open("mallory");
    await vi.advanceTimersByTimeAsync(0);
    expect(ids()).toEqual([]);
    expect(server.received).toEqual([]);
    expect(storage.saved.size).toBe(0);
  });

  it("still sends if the device cannot store anything", async () => {
    const { outbox, storage, server, ids, settle } = setUp();
    storage.put.mockRejectedValue(new Error("disk full"));
    storage.getAll.mockRejectedValue(new Error("not allowed"));
    await outbox.open("alice");
    server.connected = false;
    outbox.add(message("1"));
    await settle();
    expect(ids()).toEqual(["1"]);
    server.connected = true;
    await outbox.flush();
    expect(server.received).toEqual(["1"]);
  });

  it("keeps an unstored message when the others are loaded again", async () => {
    const { outbox, storage, server, ids, settle } = setUp();
    await outbox.open("alice");
    server.connected = false;
    outbox.add(message("1"));
    storage.put.mockRejectedValueOnce(new Error("disk full"));
    outbox.add(message("2"));
    await settle();
    await outbox.changedElsewhere();
    expect(ids()).toEqual(["1", "2"]);
  });

  it("does not send twice from two tabs", async () => {
    const storage = createStorage();
    const [a, b] = [setUp(storage), setUp(storage)];
    let queue = Promise.resolve();
    const lock = (task: () => Promise<void>) => (queue = queue.then(task));
    const tabs = [a, b].map(
      ({ transport }) => new Outbox({ storage, transport, lock }),
    );
    await Promise.all(tabs.map((tab) => tab.open("alice")));
    tabs[0].add(message("1"));
    await vi.advanceTimersByTimeAsync(0);
    a.server.connected = false;
    tabs[0].add(message("2")); // Only the other tab has a connection
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([tabs[1].changedElsewhere(), tabs[1].flush()]);
    await tabs[0].changedElsewhere();
    expect([...a.server.received, ...b.server.received]).toEqual(["1", "2"]);
    expect(tabs.map((tab) => tab.getMessages())).toEqual([[], []]);
  });
});
