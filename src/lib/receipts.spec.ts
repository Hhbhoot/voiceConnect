import { describe, it, expect } from "vitest";
import { rememberReceipt, withReceipts } from "./receipts";

const receipt = (...messageIds: string[]) => ({
  conversationId: "bob",
  userId: "bob",
  messageIds,
});

describe("receipts", () => {
  it("applies one that arrived before the message", () => {
    rememberReceipt(receipt("early"), "read");
    rememberReceipt(receipt("early"), "delivered");
    const late = { id: "early", status: "sent" as const };
    expect(withReceipts(late, late.id).status).toBe("read");
  });

  it("leaves other messages as the server sent them", () => {
    const other = { id: "other", status: "delivered" as const };
    expect(withReceipts(other, other.id)).toBe(other);
  });

  it("does not take away what the server knows", () => {
    rememberReceipt(receipt("m"), "delivered");
    expect(withReceipts({ status: "read" as const }, "m").status).toBe("read");
  });
});
