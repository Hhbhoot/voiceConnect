import type { Group } from "@/services/groups";
import type { Message } from "./messages";

const timeOf = (timestamp: string) => new Date(timestamp).getTime();

export const lastActivity = ({ lastMessage, createdAt }: Group) =>
  lastMessage?.timestamp ?? createdAt;

// Shows a new message in the list. `isUnread` is false for one the user wrote or
// is reading right now.
export const addToGroup = (
  groups: Group[],
  message: Message,
  isUnread: boolean,
): Group[] =>
  groups.map((group) => {
    if (group.id !== message.groupId) return group;
    const isNewer =
      timeOf(message.timestamp) >= timeOf(lastActivity(group)) ||
      !group.lastMessage;
    return {
      ...group,
      lastMessage: isNewer ? message : group.lastMessage,
      unreadCount: group.unreadCount + (isUnread ? 1 : 0),
    };
  });

export const renameMember = (
  groups: Group[],
  person: { id: string; username: string; avatar: string },
): Group[] =>
  groups.map((group) => ({
    ...group,
    members: group.members.map((member) =>
      member.id === person.id
        ? { ...member, username: person.username, avatar: person.avatar }
        : member,
    ),
    lastMessage:
      group.lastMessage?.senderId === person.id
        ? { ...group.lastMessage, senderName: person.username }
        : group.lastMessage,
  }));

// "You, bobby and carol". The user comes first, the others as they are.
export const listMembers = ({ members }: Group, ownId?: string) => {
  const names = members
    .filter((member) => member.id !== ownId)
    .map((member) => member.username);
  const all = ["You", ...names];
  return all.length === 1
    ? "Only you"
    : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
};
