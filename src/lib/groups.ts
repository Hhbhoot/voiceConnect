import type { Group } from "@/services/groups";
import { joinNames } from "./format";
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

// The latest message of a group was edited, or deleted for everyone
export const changeInGroup = (groups: Group[], message: Message): Group[] =>
  groups.map((group) =>
    group.lastMessage?.id === message.id
      ? { ...group, lastMessage: message }
      : group,
  );

export const describeRefused = (
  ids: string[],
  contacts: { id: string; username: string }[] = [],
) => {
  const names = contacts
    .filter((person) => ids.includes(person.id))
    .map((person) => person.username);
  return names.length > 0
    ? `You cannot add ${names.join(", ")} to a group.`
    : "Some of these people cannot be added to a group.";
};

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
  return names.length === 0 ? "Only you" : joinNames(["You", ...names]);
};
