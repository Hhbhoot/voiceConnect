import { canSee } from "./message.model.js";
import { allSocketsRoomId, chatRoomId } from "../shared/validate.js";

// The message as this user may see it. Populate QUOTED first.
export const toMessageEvent = (message, { userId, username }) => {
  const seen = message.toJSONFor(userId);
  const { type, attachment } = seen;
  return {
    id: message.id,
    clientId: message.clientId,
    senderId: message.sender.toString(),
    senderName: username,
    recipientId: message.recipient.toString(),
    content: seen.content,
    timestamp: message.createdAt,
    type,
    status: seen.status,
    isEdited: seen.isEdited || undefined,
    editedAt: seen.editedAt,
    isDeleted: seen.isDeleted || undefined,
    replyTo: seen.replyTo,
    reactions: seen.reactions,
    imageUrl: type === "image" ? attachment?.url : undefined,
    caption: type === "image" ? attachment?.caption : undefined,
    audioUrl: type === "voice" ? attachment?.url : undefined,
    duration: type === "voice" ? attachment?.duration : undefined,
    gifUrl: type === "gif" ? attachment?.url : undefined,
    width: type === "gif" ? attachment?.width : undefined,
    height: type === "gif" ? attachment?.height : undefined,
  };
};

// Tells every tab and device of both users about a new or changed message.
// Nothing reaches a recipient who blocked the sender, and the sender is not
// told: to them everything looks the same.
export const emitMessage = (io, event, message, username, byPartner) => {
  const sender = message.sender.toString();
  const recipient = message.recipient.toString();
  const chatRoom = chatRoomId(sender, recipient);
  const emitTo = (userId, otherId) =>
    io
      .to([chatRoom, userId])
      .except(otherId === userId ? [] : allSocketsRoomId(otherId))
      .emit(event, toMessageEvent(message, { userId, username }));

  emitTo(sender, recipient);
  if (recipient !== sender && !byPartner && canSee(message, recipient)) {
    emitTo(recipient, sender);
  }
};
