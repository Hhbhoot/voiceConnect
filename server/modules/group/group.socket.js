import { toAttachment } from "../chat/attachment.js";
import { toGif } from "../chat/gif.js";
import { countUnread } from "../chat/unread.service.js";
import { notifyDevices } from "../push/push.service.js";
import { shorten } from "../shared/text.js";
import { isValidId } from "../shared/validate.js";
import User from "../user/user.model.js";
import Group from "./group.model.js";
import { toGroupMessage } from "./group.service.js";
import GroupMessage from "./groupMessage.model.js";

const DAY = 24 * 60 * 60;

const getClientId = ({ clientId }) =>
  typeof clientId === "string" && clientId ? clientId : undefined;

// The message saved by an earlier attempt to send this one
const findSaved = (socket, clientId) =>
  clientId ? GroupMessage.findOne({ sender: socket.userId, clientId }) : null;

// Saves the message, or finds it if this is a retry of one already saved
const saveMessage = async (socket, group, message) => {
  const clientId = getClientId(message);
  try {
    const saved = await GroupMessage.create({
      group: group._id,
      sender: socket.userId,
      content: message.content,
      type: message.type || "text",
      attachment: toAttachment(message),
      clientId,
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
  // Replies like "send-message" in chat.socket.js: { ok: true, message } or
  // { ok: false, error, retry }
  socket.on("send-group-message", async (data, reply) => {
    const respond = typeof reply === "function" ? reply : () => {};
    try {
      const { groupId, message } = data || {};
      if (!isValidId(groupId) || !message) {
        return respond({ ok: false, error: "Invalid message" });
      }
      if (message.type === "gif" && !toGif(message)) {
        return respond({ ok: false, error: "This GIF cannot be sent" });
      }
      // Written before someone else signed in in the same browser
      if (message.senderId && message.senderId !== socket.userId) {
        return respond({ ok: false, error: "You are no longer signed in" });
      }
      const [group, sender] = await Promise.all([
        Group.findFor(socket.userId, groupId),
        User.findById(socket.userId, "username avatar"),
      ]);
      if (!group || !sender) {
        return respond({ ok: false, error: "You are not in this group" });
      }

      const { saved, isNew } = await saveMessage(socket, group, message);
      if (!saved.group.equals(group._id)) {
        return respond({ ok: false, error: "This message was already sent" });
      }
      // The account may have been deleted, with its messages, just before this
      // one was saved
      if (isNew && !(await User.exists({ _id: socket.userId }))) {
        await GroupMessage.deleteOne({ _id: saved._id });
        return respond({ ok: false, error: "You are not in this group" });
      }
      const event = toGroupMessage(saved, sender);
      respond({ ok: true, message: event });
      if (!isNew) return;

      io.to(group.memberIds()).emit("group-message", event);
      for (const userId of group.memberIds()) {
        if (userId === socket.userId) continue;
        notifyDevices(
          io,
          userId,
          async () => ({
            type: "group",
            title: group.name,
            body: `${sender.username}: ${shorten(saved.content)}`,
            tag: `group-${group.id}`,
            url: `/group?id=${group.id}`,
            unreadCount: await countUnread(userId),
          }),
          { ttl: 3 * DAY, topic: `g-${group.id}` },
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
      console.error("Send group message error:", error);
      // Not the fault of the message, so the app may try again by itself
      respond({
        ok: false,
        error: "The message could not be saved",
        retry: true,
      });
    }
  });

  // The user has seen everything up to this message
  socket.on("group-read", async (data) => {
    try {
      const { groupId, messageId } = data || {};
      if (!isValidId(groupId) || !isValidId(messageId)) return;
      const message = await GroupMessage.findOne({
        _id: messageId,
        group: groupId,
      });
      if (!message) return;
      const { modifiedCount } = await Group.updateOne(
        { _id: groupId, "members.user": socket.userId },
        {
          $max: {
            "members.$.lastRead": {
              at: message.createdAt,
              message: message._id,
            },
          },
        },
        { timestamps: false },
      );
      if (modifiedCount === 0) return;
      // Clears the unread count in the user's other tabs and devices
      const activity = await Group.getActivity(socket.userId, [message.group]);
      io.to(socket.userId).emit("group-read", {
        groupId: message.group.toString(),
        unreadCount: activity.get(message.group.toString())?.unreadCount ?? 0,
      });
    } catch (error) {
      console.error("Group read error:", error);
    }
  });
};
