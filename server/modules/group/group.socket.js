import { toAttachment } from "../chat/attachment.js";
import { toGif } from "../chat/gif.js";
import { countUnread } from "../chat/unread.service.js";
import { notifyDevices } from "../push/push.service.js";
import { shorten } from "../shared/text.js";
import { isValidId } from "../shared/validate.js";
import User from "../user/user.model.js";
import Group from "./group.model.js";
import {
  emitGroupMessage,
  eraseFile,
  toGroupMessage,
} from "./group.service.js";
import { recordGroupRead } from "./groupReads.service.js";
import GroupMessage, {
  QUOTED,
  canSee,
  visibleTo,
} from "./groupMessage.model.js";

const DAY = 24 * 60 * 60;

const getClientId = ({ clientId }) =>
  typeof clientId === "string" && clientId ? clientId : undefined;

// The message saved by an earlier attempt to send this one
const findSaved = (socket, clientId) =>
  clientId ? GroupMessage.findOne({ sender: socket.userId, clientId }) : null;

// The message this one replies to. Without it the reply is still sent: it may
// have been deleted meanwhile.
const findQuoted = (group, member, { replyTo }) =>
  isValidId(replyTo)
    ? GroupMessage.exists({
        _id: replyTo,
        group: group._id,
        isDeleted: { $ne: true },
        ...visibleTo(member),
      })
    : undefined;

// Saves the message, or finds it if this is a retry of one already saved
const saveMessage = async (socket, group, member, message) => {
  const clientId = getClientId(message);
  try {
    const saved = await GroupMessage.create({
      group: group._id,
      sender: socket.userId,
      content: message.content,
      type: message.type || "text",
      attachment: toAttachment(message),
      replyTo: await findQuoted(group, member, message),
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

      const member = group.memberOf(socket.userId);
      const { saved, isNew } = await saveMessage(
        socket,
        group,
        member,
        message,
      );
      if (!saved.group.equals(group._id)) {
        return respond({ ok: false, error: "This message was already sent" });
      }
      // Saved by an earlier attempt, and deleted on another device since
      if (!isNew && !canSee(saved, member)) {
        return respond({ ok: true, message: null });
      }
      await saved.populate(QUOTED);
      const answer = {
        ok: true,
        message: toGroupMessage(saved, sender, member),
      };
      if (!isNew) return respond(answer);

      // Who is in the group may have changed while it was saved. The sender may
      // have left, also by deleting their account, and the group may be gone.
      const current = await Group.findFor(socket.userId, groupId);
      if (!current) {
        await GroupMessage.deleteOne({ _id: saved._id });
        respond({ ok: false, error: "You are not in this group" });
        eraseFile(saved).catch((error) =>
          console.error("Error deleting file:", error.message),
        );
        return;
      }
      respond(answer);
      emitGroupMessage(io, "group-message", current, saved, sender);
      for (const userId of current.memberIds()) {
        if (userId === socket.userId) continue;
        notifyDevices(
          io,
          userId,
          async () => ({
            type: "group",
            title: current.name,
            body: `${sender.username}: ${shorten(saved.content)}`,
            tag: `group-${group.id}`,
            url: `/group?id=${group.id}`,
            unreadCount: await countUnread(userId),
          }),
          { ttl: 3 * DAY, topic: `g-${group.id}`, chatId: group.id },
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
      const senders = await recordGroupRead(socket.userId, message);
      if (!senders) return;
      if (senders.length > 0) {
        io.to(senders).emit("group-messages-read", {
          groupId: message.group.toString(),
        });
      }
      // Clears the unread count in the user's other tabs and devices
      const id = message.group.toString();
      const tellReader = async (isNeeded) => {
        const activity = await Group.getActivity(socket.userId, [
          message.group,
        ]);
        const unreadCount = activity.get(id)?.unreadCount ?? 0;
        if (isNeeded(unreadCount)) {
          io.to(socket.userId).emit("group-read", { groupId: id, unreadCount });
        }
        return unreadCount;
      };
      const count = await tellReader(() => true);
      // Again, for a message they got just before their count was cleared. The
      // app loads any other count again.
      if (count === 0) await tellReader((unreadCount) => unreadCount > 0);
    } catch (error) {
      console.error("Group read error:", error);
    }
  });
};
