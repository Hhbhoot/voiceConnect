import { API_CONFIG } from "@/config/env";
import { fromGroup, type Message } from "@/lib/messages";
import { authFetch } from "./auth";
import type { Person } from "./contacts";

export const MAX_GROUP_MEMBERS = 50; // Same limits as the server
export const MAX_GROUP_NAME_LENGTH = 50;

export interface GroupMember extends Person {
  isAdmin: boolean;
}

export interface Group {
  id: string;
  name: string;
  createdAt: string;
  createdBy: string; // User id
  members: GroupMember[];
  lastMessage?: Message;
  unreadCount: number;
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

export const groupService = {
  getAll: async (): Promise<Group[]> => (await request("")).map(fromServer),
  // A retry with the same clientId never creates a second group
  create: async (group: {
    name: string;
    memberIds: string[];
    clientId: string;
  }): Promise<Group> =>
    fromServer(
      await request("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(group),
      }),
    ),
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
