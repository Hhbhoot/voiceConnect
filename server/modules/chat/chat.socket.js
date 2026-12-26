import Message from "./message.model.js";
import User from "../user/user.model.js";
import Block from "../block/block.model.js";
import { notifyDevices } from "../push/push.service.js";
import { recordDelivered, recordRead } from "./receipts.service.js";
import { allSocketsRoomId, chatRoomId, isValidId } from "../shared/validate.js";

const DAY = 24 * 60 * 60;

const shorten = (text, maxLength = 120) => {
  const characters = [...text]; // Does not cut emoji in half
  return characters.length > maxLength
    ? `${characters.slice(0, maxLength).join("")}…`
    : text;
};

// Attachment details by message type. The URL comes from the upload API.
const toAttachment = (message) => {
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

const toMessageEvent = (message, senderName) => ({
  id: message.id,
  clientId: message.clientId,
  senderId: message.sender.toString(),
  senderName,
  recipientId: message.recipient.toString(),
  content: message.content,
  timestamp: message.createdAt,
  type: message.type,
  status: message.status,
  imageUrl: message.type === "image" ? message.attachment?.url : undefined,
  caption: message.type === "image" ? message.attachment?.caption : undefined,
  audioUrl: message.type === "voice" ? message.attachment?.url : undefined,
  duration: message.type === "voice" ? message.attachment?.duration : undefined,
});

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
      // Written before someone else signed in in the same browser
      if (message.senderId && message.senderId !== socket.userId) {
        return respond({ ok: false, error: "You are no longer signed in" });
      }
      if (!(await User.exists({ _id: recipientId }))) {
        return respond({ ok: false, error: "This user no longer exists" });
      }

      const { byUser, byPartner } = await Block.between(
        socket.userId,
        recipientId,
      );
      if (byUser) {
        // A retry of a message that was saved before the block was sent
        const sent = await findSaved(socket, getClientId(message));
        return respond(
          sent
            ? { ok: true, message: toMessageEvent(sent, socket.username) }
            : {
                ok: false,
                error:
                  "You blocked this person. Unblock them to send messages.",
              },
        );
      }

      const { saved, isNew } = await saveMessage(
        socket,
        recipientId,
        message,
        byPartner ? [recipientId] : [],
      );
      const messageResponse = toMessageEvent(saved, socket.username);
      respond({ ok: true, message: messageResponse });
      if (!isNew) return;

      const chatRoom = chatRoomId(socket.userId, recipientId);
      if (byPartner) {
        // The recipient blocked the sender, who is not told: everything looks
        // the same to the sender, and nothing reaches the recipient
        io.to([chatRoom, socket.userId])
          .except(allSocketsRoomId(recipientId))
          .emit("message", messageResponse);
      } else {
        // Everyone in the chat room, plus the other tabs and devices of both
        // users (to update their chat lists)
        io.to([chatRoom, recipientId, socket.userId]).emit(
          "message",
          messageResponse,
        );

        notifyDevices(
          io,
          recipientId,
          {
            type: "chat",
            title: socket.username,
            body: shorten(saved.content),
            tag: `chat-${socket.userId}`,
            url: `/chat?user=${socket.userId}`,
          },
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

  // Typing indicators, unless one of the two blocked the other
  const relayTyping = async (event, recipientId, data) => {
    if (!isValidId(recipientId)) return;
    try {
      const { byUser, byPartner } = await Block.between(
        socket.userId,
        recipientId,
      );
      if (byUser || byPartner) return;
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
