import { furthest, type MessageStatus, type ReceiptEvent } from "./messages";

// Every receipt since the app was opened. One can arrive before the message it
// is about, while a chat or the list of chats is still loading an older state.
const known = new Map<string, MessageStatus>();

export const rememberReceipt = (
  { messageIds }: ReceiptEvent,
  status: MessageStatus,
) =>
  messageIds?.forEach((id) => known.set(id, furthest(known.get(id), status)));

// A message from the server, with what is known about it since
export const withReceipts = <T extends { status?: MessageStatus }>(
  message: T,
  id: string,
): T =>
  known.has(id)
    ? { ...message, status: furthest(message.status, known.get(id)) }
    : message;
