import Message from "./message.model.js";
import User from "../user/user.model.js";
import { notifyDevices } from "../push/push.service.js";
import { isValidId, chatRoomId } from "../shared/validate.js";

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

// Saves the message, or finds it if this is a retry of one already saved
const saveMessage = async (socket, recipientId, message) => {
  const clientId =
    typeof message.clientId === "string" ? message.clientId : undefined;
  try {
    const saved = await Message.create({
      sender: socket.userId,
      recipient: recipientId,
      content: message.content,
      type: message.type || "text",
      attachment: toAttachment(message),
      clientId,
    });
    return { saved, isNew: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const saved = await Message.findOne({ sender: socket.userId, clientId });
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

      // Mark messages as delivered
      await Message.updateMany(
        {
          sender: chatPartnerId,
          recipient: userId,
          status: "sent",
        },
        {
          $set: {
            status: "delivered",
            deliveredAt: new Date(),
          },
        },
      );

      // Send existing messages for this chat
      const existingMessages = await Message.getConversation(
        userId,
        chatPartnerId,
        { limit: 50 },
      );
      socket.emit("chat-history", existingMessages.reverse());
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
      if (!(await User.exists({ _id: recipientId }))) {
        return respond({ ok: false, error: "This user no longer exists" });
      }

      const { saved, isNew } = await saveMessage(socket, recipientId, message);
      const messageResponse = toMessageEvent(saved, socket.username);
      respond({ ok: true, message: messageResponse });
      if (!isNew) return;

      // Everyone in the chat room, plus the other tabs and devices of both
      // users (to update their chat lists)
      io.to([
        chatRoomId(socket.userId, recipientId),
        recipientId,
        socket.userId,
      ]).emit("message", messageResponse);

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
      respond({ ok: false, error: "The message could not be saved" });
    }
  });

  // Typing indicators
  socket.on("typing", (data) => {
    const recipientId = data?.recipientId;
    if (!isValidId(recipientId)) return;
    socket.to(chatRoomId(socket.userId, recipientId)).emit("typing", {
      userId: socket.userId,
      userName: socket.username,
    });
  });

  socket.on("stop-typing", (data) => {
    const recipientId = data?.recipientId;
    if (!isValidId(recipientId)) return;
    socket.to(chatRoomId(socket.userId, recipientId)).emit("stop-typing", {
      userId: socket.userId,
    });
  });

  // Mark messages as read
  socket.on("mark-messages-read", async (data) => {
    try {
      const { senderId } = data;
      if (!isValidId(senderId)) return;
      // Users can only mark messages sent to themselves as read
      const recipientId = socket.userId;

      // Mark messages as read in database
      await Message.updateMany(
        {
          sender: senderId,
          recipient: recipientId,
          status: { $ne: "read" },
        },
        {
          $set: {
            status: "read",
            readAt: new Date(),
          },
        },
      );

      // Notify both users that messages have been read
      // SenderId here is the one who SENT the messages (the partner), so we notify them that their messages were read
      // RecipientId here is the one who READ the messages (us), so we notify us to clear unread count

      // Notify the user who read the messages (to clear unread count in other tabs/devices)
      io.to(recipientId).emit("messages-read", {
        conversationId: senderId, // For the reader, the conversation ID is the sender's ID
        userId: recipientId,
      });

      // Notify the user who sent the messages (to show blue ticks/read status)
      io.to(senderId).emit("messages-read", {
        conversationId: recipientId, // For the sender, the conversation ID is the reader's ID
        userId: recipientId,
      });
    } catch (error) {
      console.error("Mark messages as read error:", error);
    }
  });
};
