import Message from "./message.model.js";
import User from "../user/user.model.js";
import Block from "../block/block.model.js";

// Records how far messages got (delivered, read) and tells their sender.
//
// `status` is what the sender sees. What the sender must not learn is kept in
// `hiddenStatus` instead: anything the recipient does while the sender has
// blocked them, and reads while one of the two has read receipts turned off.
// Hidden progress stays hidden, also after unblocking or turning them on.

// Without this, the sender could see in `updatedAt` that something was hidden
const HIDDEN = { timestamps: false };

// Applies the changes and returns the ids of the messages they apply to
const update = async (filter, changes) => {
  const ids = await Message.distinct("_id", filter);
  if (ids.length > 0) {
    await Message.updateMany(
      { ...filter, _id: { $in: ids } },
      { $set: changes },
    );
  }
  return ids;
};

const tellSender = (io, event, senderId, recipientId, messageIds) => {
  if (messageIds.length === 0) return;
  io.to(senderId).emit(event, {
    conversationId: recipientId, // For the sender, the chat with the recipient
    userId: recipientId,
    messageIds,
  });
};

// The messages of `senderId`, or of everyone, reached a device of this user
export const recordDelivered = async (io, userId, senderId) => {
  const undelivered = {
    recipient: userId,
    status: "sent",
    hiddenStatus: { $exists: false },
    hiddenFor: { $ne: userId },
  };
  const senders = senderId
    ? [senderId]
    : (await Message.distinct("sender", undelivered)).map(String);
  if (senders.length === 0) return;

  const [blocked, blockers] = await Promise.all([
    Block.blockedBy(userId),
    Block.blockersOf(userId),
  ]);
  for (const sender of senders) {
    // Nothing is recorded for people the user blocked
    if (blocked.includes(sender)) continue;
    const filter = { ...undelivered, sender };
    if (blockers.includes(sender)) {
      await Message.updateMany(
        filter,
        { $set: { hiddenStatus: "delivered" } },
        HIDDEN,
      );
    } else {
      const ids = await update(filter, {
        status: "delivered",
        deliveredAt: new Date(),
      });
      tellSender(io, "messages-delivered", sender, userId, ids);
    }
  }
};

// Turning read receipts off works both ways
const shareReceipts = async (...userIds) =>
  !(await User.exists({
    _id: { $in: userIds },
    "preferences.readReceipts": false,
  }));

// The user read the messages of `senderId`. Not recorded for someone they
// blocked.
export const recordRead = async (io, userId, senderId) => {
  const { byUser, byPartner } = await Block.between(userId, senderId);
  if (byUser) return;
  await recordDelivered(io, userId, senderId);

  const unread = {
    sender: senderId,
    recipient: userId,
    status: { $ne: "read" },
    hiddenStatus: { $ne: "read" },
    hiddenFor: { $ne: userId },
  };
  const isVisible = !byPartner && (await shareReceipts(userId, senderId));
  if (isVisible) {
    const ids = await update(
      { ...unread, hiddenStatus: { $exists: false } },
      { status: "read", readAt: new Date() },
    );
    tellSender(io, "messages-read", senderId, userId, ids);
  }
  await Message.updateMany(
    isVisible
      ? { ...unread, hiddenStatus: "delivered" }
      : {
          ...unread,
          $or: [{ status: "delivered" }, { hiddenStatus: "delivered" }],
        },
    { $set: { hiddenStatus: "read" } },
    HIDDEN,
  );

  // Clears the unread count in the user's own tabs and devices
  io.to(userId).emit("messages-read", { conversationId: senderId, userId });
};
