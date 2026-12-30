import { changeReaction } from "../chat/reactions.js";
import { notifyDevices } from "../push/push.service.js";
import { isEmoji, shorten } from "../shared/text.js";
import { isValidId } from "../shared/validate.js";
import Group from "./group.model.js";
import {
  emitGroupMessage,
  eraseFile,
  toGroupMessage,
  viewersOf,
} from "./group.service.js";
import GroupMessage, { QUOTED, visibleTo } from "./groupMessage.model.js";

const EDIT_LIMIT = 15 * 60 * 1000; // Same limit as in the app
const MAX_LENGTH = 1000;
const DAY = 24 * 60 * 60;
const NOT_FOUND = "This message no longer exists";

// Runs the action with the message from the address, its group and the user as a
// member. For users who cannot see a message, it does not exist.
const handle =
  (action, filter = visibleTo) =>
  async (req, res) => {
    try {
      const { groupId, messageId } = req.params;
      const group =
        isValidId(groupId) && (await Group.findFor(req.user._id, groupId));
      if (!group) {
        return res.status(404).json({ error: "You are not in this group" });
      }
      const member = group.memberOf(req.user._id);
      const message =
        isValidId(messageId) &&
        (await GroupMessage.findOne({
          _id: messageId,
          group: group._id,
          ...filter(member),
        }));
      if (!message) return res.status(404).json({ error: NOT_FOUND });
      await action(req, res, { message, group, member });
    } catch (error) {
      console.error("Change group message error:", error);
      if (res.headersSent) return;
      res.status(500).json({ error: "The message could not be changed" });
    }
  };

const respond = async (res, message, member) => {
  await message.populate([
    { path: "sender", select: "username avatar" },
    QUOTED,
  ]);
  // The account may just have been deleted
  if (!message.sender) return res.status(404).json({ error: NOT_FOUND });
  res.json({ message: toGroupMessage(message, message.sender, member) });
};

const isOwn = (req, message) => message.sender.equals(req.user._id);

// Changes the user's own message unless it was deleted, and tells everyone
const change = async (req, res, { message, group, member }, update) => {
  const changed = await GroupMessage.findOneAndUpdate(
    { _id: message._id, isDeleted: { $ne: true } },
    update,
    { new: true },
  ).populate(QUOTED);
  if (!changed) return res.status(404).json({ error: NOT_FOUND });
  const io = req.app.get("io");
  // Who is in the group may have changed meanwhile
  const current = await Group.findById(group._id);
  if (current) {
    emitGroupMessage(io, "group-message-changed", current, changed, req.user);
  }
  await respond(res, changed, member);
};

export const editMessage = handle(async (req, res, found) => {
  const { message, member } = found;
  const content =
    typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!content || content.length > MAX_LENGTH) {
    return res
      .status(400)
      .json({ error: `Write 1 to ${MAX_LENGTH} characters` });
  }
  if (!isOwn(req, message) || message.type !== "text") {
    return res.status(403).json({ error: "This message cannot be edited" });
  }
  if (Date.now() - message.createdAt.getTime() > EDIT_LIMIT) {
    return res
      .status(403)
      .json({ error: "Messages can be edited for 15 minutes" });
  }
  if (content === message.content) return respond(res, message, member);
  await change(req, res, found, { $set: { content, editedAt: new Date() } });
});

// An empty message stays, so that everyone sees that something was deleted
export const deleteForEveryone = handle(async (req, res, found) => {
  const { message, member } = found;
  if (!isOwn(req, message)) {
    return res
      .status(403)
      .json({ error: "Only the sender can delete it for everyone" });
  }
  if (message.isDeleted) return respond(res, message, member); // In another tab
  const { _id, sender, type, attachment } = message;
  await change(req, res, found, {
    $set: { content: "", isDeleted: true },
    $unset: {
      attachment: 1,
      editedAt: 1,
      replyTo: 1,
      reactions: 1,
      reactors: 1,
    },
  });
  eraseFile({ _id, sender, type, attachment }).catch((error) =>
    console.error("Error deleting file:", error.message),
  );
});

// Also if it was already done on another device
const sinceJoining = ({ joinedAt }) => ({ createdAt: { $gte: joinedAt } });

export const deleteForMe = handle(async (req, res, { message, group }) => {
  await GroupMessage.updateOne(
    { _id: message._id },
    { $addToSet: { deletedFor: req.user._id } },
    { timestamps: false },
  );
  req.app.get("io").to(req.user.id).emit("group-message-removed", {
    groupId: group.id,
    messageId: message.id,
  });
  res.json({ ok: true });
}, sinceJoining);

const describe = ({ type, content }) =>
  ({
    image: "your photo",
    voice: "your voice message",
    gif: "your GIF",
  })[type] ?? `"${shorten(content, 80)}"`;

const MAX_ATTEMPTS = 10;

// Stores the reaction. Again if the user changed it in the same moment on
// another device, so that everyone agrees which one is the latest.
const saveReaction = async (messageId, userId, emoji) => {
  const field = `reactions.${userId}`;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const message = await GroupMessage.findById(messageId);
    if (!message || message.isDeleted) return {};
    const previous = message.reactions?.[userId];
    const reaction = changeReaction(previous, emoji, false);
    if (!reaction) return { changed: message }; // As it was
    const changed = await GroupMessage.findOneAndUpdate(
      {
        _id: messageId,
        isDeleted: { $ne: true },
        [`${field}.at`]: previous ? previous.at : { $exists: false },
      },
      { $set: { [field]: reaction }, $addToSet: { reactors: userId } },
      { new: true, timestamps: false },
    );
    if (changed) return { changed, previous, reaction };
  }
  throw new Error("Too many changes at once");
};

// Everyone has at most one reaction to a message. `emoji` is null to take it
// back.
const setReaction = async (req, res, { message, group, member }, emoji) => {
  const userId = req.user.id;
  const { changed, previous, reaction } = await saveReaction(
    message._id,
    userId,
    emoji,
  );
  if (!changed) return res.status(404).json({ error: NOT_FOUND });
  if (!reaction) return respond(res, changed, member);

  const io = req.app.get("io");
  // Who is in the group may have changed meanwhile
  const current = await Group.findById(group._id);
  const viewers = current
    ? viewersOf(current, changed).map(({ user }) => user.toString())
    : [];
  if (viewers.length > 0) {
    io.to(viewers).emit("group-message-reaction", {
      groupId: group.id,
      messageId: message.id,
      reaction: { userId, ...reaction },
    });
  }
  const author = changed.sender.toString();
  await respond(res, changed, member);

  // Only the first time, so that changing it back and forth disturbs nobody
  if (emoji && !previous && author !== userId && viewers.includes(author)) {
    notifyDevices(
      io,
      author,
      {
        type: "group",
        title: group.name,
        body: `${req.user.username} reacted ${emoji} to ${describe(changed)}`,
        tag: `reaction-${group.id}-${userId}`,
        url: `/group?id=${group.id}`,
      },
      { ttl: DAY, topic: `r-${userId}`, chatId: group.id },
    );
  }
};

export const react = handle((req, res, found) => {
  const emoji = req.body?.emoji;
  return isEmoji(emoji)
    ? setReaction(req, res, found, emoji)
    : res.status(400).json({ error: "Choose an emoji" });
});

export const removeReaction = handle((req, res, found) =>
  setReaction(req, res, found, null),
);

// Who has read one of the user's own messages. The user cannot tell who has not
// read it from who does not share it. Turning read receipts off works both ways.
export const getReaders = handle(async (req, res, { message, group }) => {
  if (!isOwn(req, message)) {
    return res.status(403).json({ error: "Only the sender can see this" });
  }
  const areOff = req.user.preferences.readReceipts === false;
  const readBy = areOff ? [] : (message.readBy ?? []).map(String);
  // Also those who deleted it for themselves, which nobody must know
  const others = group.members
    .filter(
      ({ user, joinedAt }) =>
        message.createdAt >= joinedAt && !user.equals(req.user._id),
    )
    .map(({ user }) => user.toString());
  res.json({
    areReceiptsOff: areOff, // The user's own
    readBy: others.filter((id) => readBy.includes(id)),
    others: others.filter((id) => !readBy.includes(id)),
  });
});
