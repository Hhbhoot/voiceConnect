import Block from "../block/block.model.js";
import User from "../user/user.model.js";
import Group from "./group.model.js";
import GroupMessage from "./groupMessage.model.js";

// The senders who may know that this user reads their messages now. As in
// private chats: not while one of the two has read receipts turned off or
// blocked the other.
const sendersToTell = async (userId, senders) => {
  const [blocked, blockers, withoutReceipts] = await Promise.all([
    Block.blockedBy(userId),
    Block.blockersOf(userId),
    User.distinct("_id", {
      _id: { $in: [...senders, userId] },
      "preferences.readReceipts": false,
    }),
  ]);
  const hidden = new Set(
    [...blocked, ...blockers, ...withoutReceipts].map(String),
  );
  if (hidden.has(String(userId))) return [];
  return senders.filter((id) => !hidden.has(String(id)));
};

// The user has seen everything up to this message. Returns null if that was
// known, and otherwise whose messages were read, without those who must not know. What must stay hidden now is never shown later, as every message is
// only looked at once.
export const recordGroupRead = async (userId, message) => {
  const before = await Group.findOneAndUpdate(
    { _id: message.group, "members.user": userId },
    {
      $max: {
        "members.$.lastRead": { at: message.createdAt, message: message._id },
      },
    },
    { timestamps: false },
  );
  if (!before) return null;
  const { joinedAt, lastRead } = before.memberOf(userId);
  const from = lastRead?.at ?? new Date(0);
  const isKnown =
    from > message.createdAt ||
    (from.getTime() === message.createdAt.getTime() &&
      String(lastRead.message) >= String(message._id));
  if (isKnown) return null;

  const read = {
    group: message.group,
    sender: { $ne: userId },
    createdAt: { $gte: joinedAt > from ? joinedAt : from },
    $and: [
      {
        $or: [
          { createdAt: { $gt: from } },
          { _id: { $gt: lastRead?.message ?? null } },
        ],
      },
      {
        $or: [
          { createdAt: { $lt: message.createdAt } },
          { createdAt: message.createdAt, _id: { $lte: message._id } },
        ],
      },
    ],
  };
  if (!lastRead?.message) read.$and.shift();
  const senders = await sendersToTell(
    userId,
    await GroupMessage.distinct("sender", read),
  );
  if (senders.length > 0) {
    await GroupMessage.updateMany(
      { ...read, sender: { $in: senders } },
      { $addToSet: { readBy: userId } },
      { timestamps: false },
    );
  }
  return senders.map(String);
};
