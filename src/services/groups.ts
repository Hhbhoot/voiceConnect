import { API_CONFIG } from "@/config/env";
import { fromGroup, type Message } from "@/lib/messages";
import { authFetch } from "./auth";
import type { Person } from "./contacts";
import { createMessageService } from "./messages";

export const MAX_GROUP_MEMBERS = 50; // Same limits as the server
export const MAX_GROUP_NAME_LENGTH = 50;

export interface GroupMember extends Person {
  isAdmin: boolean;
}

export interface Group {
  id: string;
  name: string;
  avatar?: string; // The address of its photo
  createdAt: string;
  createdBy: string; // User id
  members: GroupMember[];
  lastMessage?: Message;
  unreadCount: number;
}

// Of one of the user's own messages. User ids.
export interface Readers {
  areReceiptsOff: boolean; // The user's own: then nobody is shown
  readBy: string[];
  others: string[]; // Also those who do not share read receipts
}

// Some of the chosen people cannot be added
export class MembersRefusedError extends Error {
  constructor(public ids: string[]) {
    super("Some people cannot be added");
  }
}

const request = async (path: string, init?: RequestInit) => {
  const response = await authFetch(
    `${API_CONFIG.BASE_URL}/groups${path}`,
    init,
  );
  // Not JSON if the server does not know this address yet
  const data = await response.json().catch(() => null);
  if (response.status === 403 && data?.refused) {
    throw new MembersRefusedError(data.refused);
  }
  if (!response.ok || !data) throw new Error(data?.error);
  return data;
};

const fromServer = (group: any): Group => ({
  ...group,
  lastMessage: group.lastMessage && fromGroup(group.lastMessage),
});

const withBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// Editing, deleting and reacting
export const groupMessageService = (groupId: string) =>
  createMessageService(`/groups/${groupId}/messages`, fromGroup);

export const groupService = {
  getAll: async (): Promise<Group[]> => (await request("")).map(fromServer),
  // A retry with the same clientId never creates a second group
  create: async (group: {
    name: string;
    memberIds: string[];
    clientId: string;
  }): Promise<Group> => fromServer(await request("", withBody("POST", group))),
  rename: async (groupId: string, name: string): Promise<Group> =>
    fromServer(await request(`/${groupId}`, withBody("PATCH", { name }))),
  setPhoto: async (groupId: string, photo: Blob): Promise<Group> => {
    const body = new FormData();
    body.append("avatar", photo, "photo.jpg");
    return fromServer(
      await request(`/${groupId}/avatar`, { method: "PUT", body }),
    );
  },
  removePhoto: async (groupId: string): Promise<Group> =>
    fromServer(await request(`/${groupId}/avatar`, { method: "DELETE" })),
  addMembers: async (groupId: string, memberIds: string[]): Promise<Group> =>
    fromServer(
      await request(`/${groupId}/members`, withBody("POST", { memberIds })),
    ),
  // The user can remove themselves, which is leaving
  removeMember: (groupId: string, userId: string): Promise<unknown> =>
    request(`/${groupId}/members/${userId}`, { method: "DELETE" }),
  setAdmin: async (
    groupId: string,
    userId: string,
    isAdmin: boolean,
  ): Promise<Group> =>
    fromServer(
      await request(`/${groupId}/members/${userId}/admin`, {
        method: isAdmin ? "PUT" : "DELETE",
      }),
    ),
  getReaders: (groupId: string, messageId: string): Promise<Readers> =>
    request(`/${groupId}/messages/${messageId}/readers`),
  // Oldest first
  getMessages: async (
    groupId: string,
    limit: number,
    before?: string,
  ): Promise<Message[]> =>
    (
      await request(
        `/${groupId}/messages?limit=${limit}${before ? `&before=${before}` : ""}`,
      )
    ).map(fromGroup),
};
