import Message, { QUOTED, canSee, visibleTo } from "./message.model.js";
import User from "../user/user.model.js";
import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import { notifyDevices } from "../push/push.service.js";
import { recordDelivered, recordRead } from "./receipts.service.js";
import { emitMessage, toMessageEvent } from "./message.events.js";
import { toGif } from "./gif.js";
import { shorten } from "../shared/text.js";
import { chatRoomId, isValidId } from "../shared/validate.js";

const DAY = 24 * 60 * 60;

// For the number on the app's icon. A notification is sent without it if
// counting fails.
const countUnread = async (userId) => {
  try {
    return await Message.getUnreadCount(userId, await Block.blockedBy(userId));
  } catch (error) {
    console.error("Error counting unread messages:", error);
  }
};

// Attachment details by message type. The URL comes from the upload API.
const toAttachment = (message) => {
  if (message.type === "gif") return toGif(message);
  if (message.type === "image" && message.imageUrl) {
    return {
      url: message.imageUrl,
      caption: message.caption,
      filename: String(message.imageUrl).split("/").pop(),
      mimeType: "image/jpeg", // Default, could be determined from URL
      originalName: "shared_image.jpg",
      publicId: message.publicId,
    };
  }
  if (message.type === "voice" && message.audioUrl) {
    return {
      url: message.audioUrl,
      duration: message.duration,
      filename: String(message.audioUrl).split("/").pop(),
      mimeType: "audio/webm", // Default, could be determined from URL
      originalName: "voice_message.webm",
      publicId: message.publicId,
    };
  }
  return undefined;
};

const getClientId = ({ clientId }) =>
  typeof clientId === "string" ? clientId : undefined;

// The message saved by an earlier attempt to send this one
const findSaved = (socket, clientId) =>
  clientId ? Message.findOne({ sender: socket.userId, clientId }) : null;

// The message this one replies to. Without it the reply is still sent: the user
// may have deleted it meanwhile.
const findQuoted = (socket, recipientId, { replyTo }) =>
  isValidId(replyTo)
    ? Message.exists({
        _id: replyTo,
        $or: [
          { sender: socket.userId, recipient: recipientId },
          { sender: recipientId, recipient: socket.userId },
        ],
        ...visibleTo(socket.userId),
      })
    : undefined;

// Saves the message, or finds it if this is a retry of one already saved
const saveMessage = async (socket, recipientId, message, hiddenFor) => {
  const clientId = getClientId(message);
  try {
    const saved = await Message.create({
      sender: socket.userId,
      recipient: recipientId,
      content: message.content,
      type: message.type || "text",
      attachment: toAttachment(message),
      replyTo: await findQuoted(socket, recipientId, message),
      clientId,
      hiddenFor,
    });
    return { saved, isNew: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const saved = await findSaved(socket, clientId);
    if (!saved) throw error;
    return { saved, isNew: false };
  }
};

export default (io, socket) => {
  // Join chat
  socket.on("join-chat", async (data) => {
    try {
      const { chatPartnerId } = data;
      if (!isValidId(chatPartnerId)) return;
      const userId = socket.userId;
      const roomId = chatRoomId(userId, chatPartnerId);
      socket.join(roomId);

      await recordDelivered(io, userId, chatPartnerId.toLowerCase());

      // Send existing messages for this chat
      const existingMessages = await Message.getConversation(
        userId,
        chatPartnerId,
        { limit: 50 },
      );
      socket.emit(
        "chat-history",
        existingMessages.reverse().map((m) => m.toJSONFor(userId)),
      );
    } catch (error) {
      console.error("Join chat error:", error);
    }
  });

  // Leave chat
  socket.on("leave-chat", (data) => {
    try {
      const { chatPartnerId } = data;
      if (!isValidId(chatPartnerId)) return;
      const roomId = chatRoomId(socket.userId, chatPartnerId);
      socket.leave(roomId);
    } catch (error) {
      console.error("Leave chat error:", error);
    }
  });

  // Send message. Replies with { ok: true, message } or { ok: false, error },
  // so the sender's app can show whether the message was saved.
  socket.on("send-message", async (data, reply) => {
    const respond = typeof reply === "function" ? reply : () => {};
    try {
      const { recipientId, message } = data || {};
      if (!isValidId(recipientId) || !message) {
        return respond({ ok: false, error: "Invalid message" });
      }
      if (message.type === "gif" && !toGif(message)) {
        return respond({ ok: false, error: "This GIF cannot be sent" });
      }
      // Written before someone else signed in in the same browser
      if (message.senderId && message.senderId !== socket.userId) {
        return respond({ ok: false, error: "You are no longer signed in" });
      }
      if (!(await User.exists({ _id: recipientId }))) {
        return respond({ ok: false, error: "This user no longer exists" });
      }

      const [{ byUser, byPartner }, areContacts] = await Promise.all([
        Block.between(socket.userId, recipientId),
        Contact.areContacts(socket.userId, recipientId),
      ]);
      if (byUser || !areContacts) {
        // A retry of a message that was saved when it was still possible
        const sent = await findSaved(socket, getClientId(message));
        await sent?.populate(QUOTED);
        return respond(
          sent
            ? { ok: true, message: toMessageEvent(sent, socket) }
            : {
                ok: false,
                error: byUser
                  ? "You blocked this person. Unblock them to send messages."
                  : "You can write to each other once you are contacts.",
              },
        );
      }

      const { saved, isNew } = await saveMessage(
        socket,
        recipientId,
        message,
        byPartner ? [recipientId] : [],
      );
      // Saved by an earlier attempt, and deleted on another device since
      if (!canSee(saved, socket.userId)) {
        return respond({ ok: true, message: null });
      }
      await saved.populate(QUOTED);
      respond({ ok: true, message: toMessageEvent(saved, socket) });
      if (!isNew) return;

      emitMessage(io, "message", saved, socket.username, byPartner);

      if (!byPartner) {
        notifyDevices(
          io,
          recipientId,
          async () => ({
            type: "chat",
            title: socket.username,
            body: shorten(saved.content),
            tag: `chat-${socket.userId}`,
            url: `/chat?user=${socket.userId}`,
            unreadCount: await countUnread(recipientId),
          }),
          { ttl: 3 * DAY, topic: socket.userId },
        );
      }

      await User.updateOne(
        { _id: socket.userId },
        { $inc: { totalMessages: 1 } },
      );
    } catch (error) {
      if (error.name === "ValidationError") {
        const [first] = Object.values(error.errors);
        return respond({ ok: false, error: first.message });
      }
      console.error("Send message error:", error);
      // Not the fault of the message, so the app may try again by itself
      respond({
        ok: false,
        error: "The message could not be saved",
        retry: true,
      });
    }
  });

  // Typing indicators between contacts, unless one of the two blocked the other
  const relayTyping = async (event, recipientId, data) => {
    if (!isValidId(recipientId)) return;
    try {
      const { byUser, byPartner } = await Block.between(
        socket.userId,
        recipientId,
      );
      if (byUser || byPartner) return;
      if (!(await Contact.areContacts(socket.userId, recipientId))) return;
      socket.to(chatRoomId(socket.userId, recipientId)).emit(event, data);
    } catch (error) {
      console.error("Typing indicator error:", error);
    }
  };

  socket.on("typing", (data) =>
    relayTyping("typing", data?.recipientId, {
      userId: socket.userId,
      userName: socket.username,
    }),
  );

  socket.on("stop-typing", (data) =>
    relayTyping("stop-typing", data?.recipientId, { userId: socket.userId }),
  );

  // The app received a message of this sender
  socket.on("message-received", async (data) => {
    try {
      const senderId = data?.senderId;
      if (!isValidId(senderId)) return;
      await recordDelivered(io, socket.userId, senderId.toLowerCase());
    } catch (error) {
      console.error("Message received error:", error);
    }
  });

  // Mark messages as read. Users can only do so with messages sent to them.
  socket.on("mark-messages-read", async (data) => {
    try {
      const senderId = data?.senderId;
      if (!isValidId(senderId)) return;
      await recordRead(io, socket.userId, senderId.toLowerCase());
    } catch (error) {
      console.error("Mark messages as read error:", error);
    }
  });
};
