export const PAGE_SIZE = 50;
export const MAX_MESSAGE_LENGTH = 1000; // Same limit as the server

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  content: string;
  timestamp: string;
  type: "text" | "image" | "voice" | "system";
  imageUrl?: string;
  publicId?: string;
  caption?: string;
  audioUrl?: string;
  duration?: number;
  // Set by this app when sending. A retry keeps it, so the server can tell.
  clientId?: string;
  // Only on messages the server has not confirmed yet
  delivery?: "sending" | "failed";
  error?: string;
  upload?: Blob; // Recording that still has to be uploaded
}

// Converts a message from the history API to the format used by the chat
export const fromHistory = (msg: any): Message => ({
  id: msg.id,
  clientId: msg.clientId,
  senderId: msg.sender.id,
  senderName: msg.sender.username,
  recipientId: msg.recipient.id,
  content: msg.content,
  timestamp: msg.createdAt,
  type: msg.type,
  imageUrl: msg.type === "image" ? msg.attachment?.url : undefined,
  caption: msg.type === "image" ? msg.attachment?.caption : undefined,
  audioUrl: msg.type === "voice" ? msg.attachment?.url : undefined,
  duration: msg.type === "voice" ? msg.attachment?.duration : undefined,
});

const isSame = (a: Message, b: Message) =>
  a.id === b.id ||
  (!!a.clientId && a.clientId === b.clientId && a.senderId === b.senderId);

// Adds messages, replacing the ones already shown (such as a message that was
// still being sent). Unconfirmed messages stay at the end.
export const mergeMessages = (
  current: Message[],
  incoming: Message[],
): Message[] => {
  const kept = current.filter((m) => !incoming.some((n) => isSame(m, n)));
  return [...kept, ...incoming].sort(
    (a, b) =>
      Number(!!a.delivery) - Number(!!b.delivery) ||
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
};

// Applies the newest page of the conversation, e.g. after reconnecting. If so
// much was missed that the page does not connect to what is shown, older
// messages are dropped rather than leaving an invisible gap.
export const applyLatestPage = (
  current: Message[],
  latest: Message[],
): Message[] => {
  const connects = current.some((m) => latest.some((n) => isSame(m, n)));
  const hasGap = latest.length >= PAGE_SIZE && !connects;
  return mergeMessages(
    hasGap ? current.filter((m) => m.delivery) : current,
    latest,
  );
};
