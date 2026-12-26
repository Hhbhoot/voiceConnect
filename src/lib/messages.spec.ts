import { describe, it, expect } from "vitest";
import {
  PAGE_SIZE,
  applyLatestPage,
  applyReceipt,
  mergeMessages,
  withUnsent,
  type Message,
} from "./messages";

const message = (n: number, extra: Partial<Message> = {}): Message => ({
  id: `m${n}`,
  senderId: "alice",
  senderName: "alice",
  recipientId: "bob",
  content: `message ${n}`,
  timestamp: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
  type: "text",
  ...extra,
});
const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => message(from + i));
const ids = (messages: Message[]) => messages.map((m) => m.id);

describe("mergeMessages", () => {
  it("adds older messages in order, without duplicates", () => {
    const merged = mergeMessages(range(5, 8), range(3, 6));
    expect(ids(merged)).toEqual(["m3", "m4", "m5", "m6", "m7"]);
  });

  it("replaces a message being sent with the confirmed one", () => {
    const pending = message(1, {
      id: "c1",
      clientId: "c1",
      delivery: "sending",
    });
    const merged = withUnsent([message(1, { clientId: "c1" })], [pending]);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe("m1");
    expect(merged[0].delivery).toBeUndefined();
  });

  it("does not mix up the same clientId from two senders", () => {
    const mine = message(1, { clientId: "c1" });
    const theirs = message(2, { clientId: "c1", senderId: "bob" });
    expect(mergeMessages([mine], [theirs])).toHaveLength(2);
  });

  it("adds unconfirmed messages last, even if the clock is wrong", () => {
    const failed = message(0, { id: "c1", delivery: "failed" });
    expect(ids(withUnsent(range(1, 3), [failed]))).toEqual(["m1", "m2", "c1"]);
  });
});

describe("applyLatestPage", () => {
  it("keeps older messages that were already loaded", () => {
    const merged = applyLatestPage(range(0, 80), range(40, 90));
    expect(merged).toHaveLength(90);
  });

  it("drops old messages instead of hiding a gap", () => {
    const merged = applyLatestPage(range(0, 10), range(100, 100 + PAGE_SIZE));
    expect(ids(merged)).toEqual(ids(range(100, 100 + PAGE_SIZE)));
  });

  it("notices a gap if an own message was just confirmed", () => {
    const latest = range(100, 100 + PAGE_SIZE);
    const merged = applyLatestPage([...range(0, 10), latest.at(-1)!], latest);
    expect(ids(merged)).toEqual(ids(latest));
  });

  it("keeps a message that is newer than the page", () => {
    const latest = range(100, 100 + PAGE_SIZE);
    const merged = applyLatestPage([message(200)], latest);
    expect(merged.at(-1)?.id).toBe("m200");
  });
});

describe("message status", () => {
  const receipt = (...messageIds: string[]) => ({
    conversationId: "bob",
    userId: "bob",
    messageIds,
  });
  const statuses = (messages: Message[]) => messages.map((m) => m.status);

  it("changes only the messages named", () => {
    const sent = range(1, 4).map((m) => ({ ...m, status: "sent" as const }));
    expect(statuses(applyReceipt(sent, receipt("m1", "m3"), "read"))).toEqual([
      "read",
      "sent",
      "read",
    ]);
  });

  it("never goes back, whatever arrives late", () => {
    const read = [message(1, { status: "read" })];
    expect(statuses(applyReceipt(read, receipt("m1"), "delivered"))).toEqual([
      "read",
    ]);
    const late = message(1, { status: "sent" });
    expect(statuses(mergeMessages(read, [late]))).toEqual(["read"]);
  });

  it("ignores receipts of an older server, which name no messages", () => {
    const sent = [message(1)];
    const old = { conversationId: "bob", userId: "bob" };
    expect(applyReceipt(sent, old, "read")).toEqual(sent);
  });
});
