import type { Message } from "@/lib/messages";

// What was written but not sent, by the id of the person or group. Kept until
// the app is closed or the user signs out.
const drafts = new Map<string, string>();
const replies = new Map<string, Message>(); // The message it replies to

export const getDraft = (id: string) => drafts.get(id) ?? "";
export const setDraft = (id: string, text: string) => {
  if (text) drafts.set(id, text);
  else drafts.delete(id);
};

export const getDraftReply = (id: string) => replies.get(id);
export const setDraftReply = (id: string, message?: Message) => {
  if (message) replies.set(id, message);
  else replies.delete(id);
};

export const clearDrafts = () => {
  drafts.clear();
  replies.clear();
};
