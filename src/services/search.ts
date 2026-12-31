import type { Person } from "./contacts";
import { requestJson } from "./messages";

export interface FoundMessage {
  id: string;
  partner?: Person; // The other person of the chat, if it is not in a group
  groupId?: string;
  senderId: string;
  senderName: string;
  type: "text" | "image";
  text: string; // Of a photo: what is written below it
  timestamp: string;
}

// One chat. Without one, all of them are searched.
export interface SearchPlace {
  partnerId?: string;
  groupId?: string;
}

export interface SearchPage {
  results: FoundMessage[]; // Newest first
  next: string | null; // Pass it as `after` for the ones before
}

export const searchMessages = (
  query: string,
  { partnerId, groupId }: SearchPlace,
  after: string | undefined,
  signal: AbortSignal,
): Promise<SearchPage> =>
  requestJson("/search/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, partnerId, groupId, after }),
    signal,
  });
