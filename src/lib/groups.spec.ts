import { describe, expect, it } from "vitest";
import type { Group } from "@/services/groups";
import { addToGroup, lastActivity, listMembers, renameMember } from "./groups";
import type { Message } from "./messages";

const member = (id: string) => ({
  id,
  username: `name-${id}`,
  avatar: "",
  isAdmin: false,
});
const message = (id: string, timestamp: string, senderId = "b"): Message => ({
  id,
  senderId,
  senderName: `name-${senderId}`,
  recipientId: "g",
  groupId: "g",
  content: id,
  timestamp,
  type: "text",
});
const group: Group = {
  id: "g",
  name: "Weekend",
  createdAt: "2026-01-01T10:00:00Z",
  createdBy: "a",
  members: [member("a"), member("b"), member("c")],
  unreadCount: 1,
};
const other = { ...group, id: "h" };

describe("addToGroup", () => {
  it("shows the message in its group only", () => {
    const news = message("1", "2026-01-01T11:00:00Z");
    expect(addToGroup([group, other], news, true)).toEqual([
      { ...group, lastMessage: news, unreadCount: 2 },
      other,
    ]);
  });

  it("does not count what the user wrote or reads", () => {
    const news = message("1", "2026-01-01T11:00:00Z");
    expect(addToGroup([group], news, false)[0].unreadCount).toBe(1);
  });

  it("keeps a newer message, but shows the first one in any case", () => {
    const newer = message("2", "2026-01-01T12:00:00Z");
    const late = message("1", "2026-01-01T09:00:00Z");
    const [result] = addToGroup([{ ...group, lastMessage: newer }], late, true);
    expect(result.lastMessage).toBe(newer);
    // The clocks of two servers can differ a little
    expect(addToGroup([group], late, true)[0].lastMessage).toBe(late);
  });
});

it("uses the time of creation until there is a message", () => {
  expect(lastActivity(group)).toBe(group.createdAt);
  const lastMessage = message("1", "2026-01-02T10:00:00Z");
  expect(lastActivity({ ...group, lastMessage })).toBe(lastMessage.timestamp);
});

it("shows a new name in the members and the last message", () => {
  const lastMessage = message("1", "2026-01-02T10:00:00Z");
  const person = { id: "b", username: "robert", avatar: "x" };
  const [result] = renameMember([{ ...group, lastMessage }], person);
  expect(result.members[1]).toEqual({ ...person, isAdmin: false });
  expect(result.members[2]).toEqual(group.members[2]);
  expect(result.lastMessage?.senderName).toBe("robert");
});

it("lists the members, the user first", () => {
  expect(listMembers(group, "b")).toBe("You, name-a and name-c");
  const members = [member("a"), member("b")];
  expect(listMembers({ ...group, members }, "a")).toBe("You and name-b");
  expect(listMembers({ ...group, members: [member("a")] }, "a")).toBe(
    "Only you",
  );
});
