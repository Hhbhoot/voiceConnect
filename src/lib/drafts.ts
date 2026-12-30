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

// Changes to messages that could not be saved, by the id of the message. They
// are shown again in their chat until they are saved or given up.
export interface FailedEdit {
  chatId: string;
  message: Message;
  content: string;
}
const failedEdits = new Map<string, FailedEdit>();
const savingEdits = new Map<string, { content: string }>();
const listeners = new Set<() => void>();

export const getFailedEdit = (chatId: string) =>
  [...failedEdits.values()].find((edit) => edit.chatId === chatId);
export const keepFailedEdit = (edit: FailedEdit) => {
  failedEdits.set(edit.message.id, edit);
  listeners.forEach((listener) => listener());
};
// What the user goes on writing
export const updateFailedEdit = (messageId: string, content: string) => {
  const edit = failedEdits.get(messageId);
  if (edit) edit.content = content;
};
export const dropFailedEdit = (messageId: string) =>
  failedEdits.delete(messageId);

// Returns a function that ends it, and tells if this is still the newest change
// to the message by the same user
export const startSavingEdit = (messageId: string, content: string) => {
  const edit = { content };
  savingEdits.set(messageId, edit);
  return () => {
    const isNewest = savingEdits.get(messageId) === edit;
    if (isNewest) savingEdits.delete(messageId);
    return isNewest;
  };
};
// What the user changed a message to, if the server has not confirmed it
export const getUnsavedEdit = (messageId: string) =>
  (failedEdits.get(messageId) ?? savingEdits.get(messageId))?.content;

export const onFailedEdit = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const clearDrafts = () => {
  failedEdits.clear();
  savingEdits.clear();
  drafts.clear();
  replies.clear();
};
