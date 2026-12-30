export const PAGE_SIZE = 50;
export const MAX_MESSAGE_LENGTH = 1000; // Same limit as the server

// How far a message got, in this order
const STATUSES = ["sent", "delivered", "read"] as const;
export type MessageStatus = (typeof STATUSES)[number];

// News can arrive late or twice, but a message never goes back a step
export const furthest = (
  a: MessageStatus = "sent",
  b: MessageStatus = "sent",
): MessageStatus => (STATUSES.indexOf(a) > STATUSES.indexOf(b) ? a : b);

// Sent to the sender when their messages were delivered or read
export interface ReceiptEvent {
  conversationId: string;
  userId: string; // Who received or read them
  messageIds?: string[];
  // In the reader's own tabs: other messages of this person are still unread
  hasNewer?: boolean;
}

// The start of the message a reply refers to
export interface Quote {
  id: string;
  senderId?: string;
  senderName?: string; // Only in groups
  type?: Message["type"];
  content?: string;
  isDeleted?: boolean; // Or this user cannot see it: there is only the id
}

// Everyone has at most one reaction to a message
export interface Reaction {
  userId: string;
  emoji: string | null; // null: taken back
  at: number; // The latest news counts, as it can arrive late
}

export interface ReactionEvent {
  messageId: string;
  reaction: Reaction;
}

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string; // Only in groups
  recipientId: string; // A person or a group
  groupId?: string; // Only in groups
  content: string;
  timestamp: string;
  type: "text" | "image" | "voice" | "gif" | "system";
  imageUrl?: string;
  publicId?: string;
  caption?: string;
  audioUrl?: string;
  duration?: number;
  gifUrl?: string;
  width?: number; // GIFs, in pixels
  height?: number;
  reactions?: Reaction[];
  status?: MessageStatus;
  isEdited?: boolean;
  editedAt?: string;
  isDeleted?: boolean; // By the sender, for everyone. It has no content then.
  replyTo?: Quote;
  // Set by this app when sending. A retry keeps it, so the server can tell.
  clientId?: string;
  // Only on messages the server has not confirmed yet
  delivery?: "sending" | "failed";
  error?: string;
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
  status: msg.status,
  isEdited: msg.isEdited,
  editedAt: msg.editedAt,
  isDeleted: msg.isDeleted,
  replyTo: msg.replyTo,
  imageUrl: msg.type === "image" ? msg.attachment?.url : undefined,
  caption: msg.type === "image" ? msg.attachment?.caption : undefined,
  audioUrl: msg.type === "voice" ? msg.attachment?.url : undefined,
  duration: msg.type === "voice" ? msg.attachment?.duration : undefined,
  gifUrl: msg.type === "gif" ? msg.attachment?.url : undefined,
  width: msg.type === "gif" ? msg.attachment?.width : undefined,
  height: msg.type === "gif" ? msg.attachment?.height : undefined,
  reactions: msg.reactions,
});

// For notifications
export const describeMessage = ({
  type,
  content,
}: Pick<Message, "type" | "content">) => {
  if (type === "image") return "Sent a photo";
  if (type === "voice") return "Sent a voice message";
  return content.length > 80 ? `${content.slice(0, 80)}...` : content;
};

// What the server sends for a message in a group
export const fromGroup = (
  message: Omit<Message, "recipientId"> & { groupId: string },
): Message => ({ ...message, recipientId: message.groupId });

// Someone deleted their account, and with it everything they wrote
export const withoutPerson = (messages: Message[], userId: string) =>
  messages
    .filter((m) => m.senderId !== userId)
    .map((m) => ({
      ...m,
      replyTo: m.replyTo?.senderId === userId ? undefined : m.replyTo,
      reactions: m.reactions?.filter((r) => r.userId !== userId),
    }));

const isSame = (a: Message, b: Message) =>
  a.id === b.id ||
  (!!a.clientId && a.clientId === b.clientId && a.senderId === b.senderId);

const mergeReactions = (
  known: Reaction[] = [],
  incoming: Reaction[] = [],
): Reaction[] => {
  const latest = new Map(known.map((r) => [r.userId, r]));
  for (const reaction of incoming) {
    const current = latest.get(reaction.userId);
    if (!current || current.at <= reaction.at) {
      latest.set(reaction.userId, reaction);
    }
  }
  return [...latest.values()];
};

// One emoji below a message
export interface ReactionSum {
  emoji: string;
  others: string[]; // User ids
  isOwn: boolean;
}

// The reactions to show, the user's own last. `saving` is the user's new one,
// null if it was taken back.
export const sumUpReactions = (
  reactions: Reaction[] = [],
  ownId?: string,
  saving?: string | null,
): ReactionSum[] => {
  const own =
    saving === undefined
      ? reactions.find((r) => r.userId === ownId)?.emoji
      : saving;
  const sums = new Map<string, ReactionSum>();
  const others = reactions
    .filter((r) => r.userId !== ownId)
    .sort((a, b) => a.at - b.at);
  for (const { userId, emoji } of others) {
    if (!emoji) continue;
    const sum = sums.get(emoji) ?? { emoji, others: [], isOwn: false };
    sums.set(emoji, { ...sum, others: [...sum.others, userId] });
  }
  if (own) {
    const sum = sums.get(own) ?? { emoji: own, others: [] };
    sums.set(own, { ...sum, isOwn: true });
  }
  return [...sums.values()];
};

export const applyReaction = (
  messages: Message[],
  { messageId, reaction }: ReactionEvent,
): Message[] =>
  messages.map((m) =>
    m.id === messageId && !m.isDeleted
      ? { ...m, reactions: mergeReactions(m.reactions, [reaction]) }
      : m,
  );

// An answer from the server may be older than a change that was already shown
const newest = (known: Message, incoming: Message): Message => {
  const isOutdated =
    (known.isDeleted && !incoming.isDeleted) ||
    (!incoming.isDeleted && (known.editedAt ?? "") > (incoming.editedAt ?? ""));
  const latest = isOutdated ? known : incoming;
  return {
    ...latest,
    status: furthest(known.status, incoming.status),
    reactions: latest.isDeleted
      ? undefined
      : mergeReactions(known.reactions, incoming.reactions),
  };
};

// Adds messages, replacing the ones already shown
export const mergeMessages = (
  current: Message[],
  incoming: Message[],
): Message[] => {
  const kept = current.filter((m) => !incoming.some((n) => isSame(m, n)));
  const updated = incoming.map((m) => {
    const known = current.find((n) => isSame(m, n));
    return known ? newest(known, m) : m;
  });
  return [...kept, ...updated].sort(
    (a, b) =>
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime() ||
      (a.id < b.id ? -1 : 1), // As the server sorts them
  );
};

export const toQuote = ({
  id,
  senderId,
  senderName,
  type,
  content,
}: Message): Quote => ({
  id,
  senderId,
  senderName,
  type,
  content: [...content].slice(0, 200).join(""), // As the server does
});

// A message was edited or deleted. Replies to it show that too.
export const applyChange = (messages: Message[], changed: Message): Message[] =>
  messages.map((m) => {
    if (m.id === changed.id) return newest(m, changed);
    if (m.replyTo?.id !== changed.id) return m;
    const replyTo = changed.isDeleted
      ? { id: changed.id, isDeleted: true }
      : toQuote(changed);
    return { ...m, replyTo };
  });

// The user deleted a message for themselves
export const withoutMessage = (messages: Message[], id: string): Message[] =>
  messages
    .filter((m) => m.id !== id)
    .map((m) =>
      m.replyTo?.id === id ? { ...m, replyTo: { id, isDeleted: true } } : m,
    );

// Same limit as the server
const EDIT_LIMIT = 15 * 60 * 1000;
export const canEdit = ({ type, timestamp }: Message) =>
  type === "text" && Date.now() - new Date(timestamp).getTime() < EDIT_LIMIT;

// Adds the user's own messages that wait to be sent, except those the server
// already has: its answer may have been lost
export const withUnsent = (
  messages: Message[],
  unsent: Message[],
): Message[] => {
  const waiting = unsent.filter((m) => !messages.some((n) => isSame(m, n)));
  return waiting.length > 0 ? [...messages, ...waiting] : messages;
};

export const applyReceipt = (
  messages: Message[],
  { messageIds }: ReceiptEvent,
  status: MessageStatus,
): Message[] =>
  messages.map((m) =>
    messageIds?.includes(m.id)
      ? { ...m, status: furthest(m.status, status) }
      : m,
  );

// Messages sent shortly after each other by the same person belong together
const GROUP_GAP = 5 * 60 * 1000;
export const belongTogether = (a: Message, b: Message) =>
  a.senderId === b.senderId &&
  !a.delivery === !b.delivery &&
  new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime() < GROUP_GAP;

const timeOf = ({ timestamp }: Message) => new Date(timestamp).getTime();

// Applies the newest page of the conversation, e.g. after reconnecting. If its
// oldest message is not shown yet, there may be more that were missed before
// it: older ones are dropped rather than leaving an invisible gap.
export const applyLatestPage = (
  current: Message[],
  latest: Message[],
): Message[] => {
  if (latest.length === 0) return current;
  const [oldest] = latest;
  const connects =
    latest.length >= PAGE_SIZE && current.some((m) => isSame(m, oldest));
  const start = connects ? timeOf(oldest) : -Infinity;
  // Newer ones were sent after the server read this page
  const end = timeOf(latest[latest.length - 1]);
  const kept = current.filter(
    (m) =>
      timeOf(m) <= start || timeOf(m) > end || latest.some((n) => isSame(m, n)),
  );
  return mergeMessages(kept, latest);
};

// Updates messages that are already shown with an older page, which ends where
// the message `next` begins. The user deleted those that are missing from it.
export const refreshPage = (
  current: Message[],
  page: Message[],
  next: Message,
): Message[] => {
  const start = page.length > 0 ? timeOf(page[0]) : -Infinity;
  const kept = current.filter(
    (m) =>
      timeOf(m) <= start ||
      timeOf(m) >= timeOf(next) ||
      page.some((n) => isSame(m, n)),
  );
  return mergeMessages(
    kept,
    page.filter((m) => kept.some((n) => isSame(m, n))),
  );
};
