import Message, { QUOTED, canSee, visibleTo } from "./message.model.js";
import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import { deleteChatFile } from "../../service/cloudinary.service.js";
import { notifyDevices } from "../push/push.service.js";
import { isEmoji, shorten } from "../shared/text.js";
import { isValidId } from "../shared/validate.js";
import { emitMessage, toMessageEvent } from "./message.events.js";
import { changeReaction } from "./reactions.js";

const EDIT_LIMIT = 15 * 60 * 1000; // Same limit as in the app
const MAX_LENGTH = 1000;
const DAY = 24 * 60 * 60;
const NOT_FOUND = "This message no longer exists";

const handle =
  (action, filter = visibleTo) =>
  async (req, res) => {
    try {
      const { messageId } = req.params;
      // For users who cannot see a message, it does not exist
      const message =
        isValidId(messageId) &&
        (await Message.findOne({
          _id: messageId,
          $or: [{ sender: req.user._id }, { recipient: req.user._id }],
          ...filter(req.user._id),
        }));
      if (!message) return res.status(404).json({ error: NOT_FOUND });
      await action(req, res, message);
    } catch (error) {
      console.error("Change message error:", error);
      res.status(500).json({ error: "The message could not be changed" });
    }
  };

const respond = (req, res, message) => {
  const { id: userId, username } = req.user;
  res.json({ message: toMessageEvent(message, { userId, username }) });
};
const isOwn = (req, message) => message.sender.equals(req.user._id);

// Answers the request if the two are no longer contacts: an old message must not
// be a way to still reach the other person
const requireContact = async (req, res, partner) => {
  if (await Contact.areContacts(req.user.id, partner)) return true;
  res.status(403).json({ error: "You are no longer contacts" });
  return false;
};

// Changes the message unless it was deleted, and tells everyone who may know
const change = async (req, res, message, update, byPartner) => {
  const changed = await Message.findOneAndUpdate(
    { _id: message._id, isDeleted: false },
    update,
    { new: true },
  ).populate(QUOTED);
  if (!changed) return res.status(404).json({ error: NOT_FOUND });
  const io = req.app.get("io");
  emitMessage(io, "message-changed", changed, req.user.username, byPartner);
  respond(req, res, changed);
};

export const editMessage = handle(async (req, res, message) => {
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
  const { byUser, byPartner } = await Block.between(
    req.user.id,
    message.recipient,
  );
  if (byUser) {
    return res.status(403).json({ error: "You blocked this person" });
  }
  if (!(await requireContact(req, res, message.recipient))) return;
  if (content === message.content) {
    return respond(req, res, await message.populate(QUOTED));
  }

  // Someone who blocked the user keeps the text they know. The user is not told.
  const update = {
    $set: {
      content,
      isEdited: true,
      editedAt: new Date(),
      ...(byPartner &&
        message.contentForRecipient === undefined && {
          contentForRecipient: message.content,
          editedAtForRecipient: message.editedAt,
        }),
    },
    ...(!byPartner && {
      $unset: { contentForRecipient: 1, editedAtForRecipient: 1 },
    }),
  };
  await change(req, res, message, update, byPartner);
});

// An empty message stays, so that both see that something was deleted
export const deleteForEveryone = handle(async (req, res, message) => {
  if (!isOwn(req, message)) {
    return res
      .status(403)
      .json({ error: "Only the sender can delete it for everyone" });
  }
  if (message.isDeleted) return respond(req, res, message); // In another tab
  const { byPartner } = await Block.between(req.user.id, message.recipient);
  await change(
    req,
    res,
    message,
    {
      $set: { content: "", isDeleted: true, deletedAt: new Date() },
      $unset: {
        attachment: 1,
        contentForRecipient: 1,
        editedAtForRecipient: 1,
        replyTo: 1,
        reactions: 1,
      },
    },
    byPartner,
  );
  deleteChatFile(req.user.id, message).catch((error) =>
    console.error("Error deleting file:", error),
  );
});

const describe = ({ type, content }) =>
  ({
    image: "your photo",
    voice: "your voice message",
    gif: "your GIF",
  })[type] ?? `"${shorten(content, 80)}"`;

// Each of the two has at most one reaction to a message. `emoji` is null to
// take it back.
const setReaction = async (req, res, message, emoji) => {
  const userId = req.user.id;
  const partner = isOwn(req, message) ? message.recipient : message.sender;
  const { byUser, byPartner } = await Block.between(userId, partner);
  if (byUser) {
    return res.status(403).json({ error: "You blocked this person" });
  }
  if (!(await requireContact(req, res, partner))) return;
  // Someone who blocked the user does not see it. The user is not told.
  const isHidden = byPartner || !canSee(message, partner);
  const previous = message.reactions?.[userId];
  const reaction = changeReaction(previous, emoji, isHidden);
  if (!reaction) {
    return respond(req, res, await message.populate(QUOTED)); // As it was
  }

  const changed = await Message.findOneAndUpdate(
    { _id: message._id, isDeleted: false },
    { $set: { [`reactions.${userId}`]: reaction } },
    { new: true, timestamps: false },
  ).populate(QUOTED);
  if (!changed) return res.status(404).json({ error: NOT_FOUND });

  const io = req.app.get("io");
  io.to(isHidden ? userId : [userId, partner.toString()]).emit(
    "message-reaction",
    { messageId: message.id, reaction: { userId, emoji, at: reaction.at } },
  );
  respond(req, res, changed);

  // Only the first time, so that changing it back and forth disturbs nobody
  if (emoji && !previous && !isHidden && !isOwn(req, message)) {
    notifyDevices(
      io,
      partner.toString(),
      {
        type: "chat",
        title: req.user.username,
        body: `Reacted ${emoji} to ${describe(changed)}`,
        tag: `reaction-${userId}`,
        url: `/chat?user=${userId}`,
      },
      { ttl: DAY, topic: `r-${userId}`, chatId: userId },
    );
  }
};

export const react = handle((req, res, message) => {
  const emoji = req.body?.emoji;
  return isEmoji(emoji)
    ? setReaction(req, res, message, emoji)
    : res.status(400).json({ error: "Choose an emoji" });
});

export const removeReaction = handle((req, res, message) =>
  setReaction(req, res, message, null),
);

// Also if it was already done on another device
const neverHidden = (userId) => ({ hiddenFor: { $ne: userId } });

export const deleteForMe = handle(async (req, res, message) => {
  // Without the time of the change, which would tell the other person
  await Message.updateOne(
    { _id: message._id },
    { $addToSet: { deletedFor: req.user._id } },
    { timestamps: false },
  );
  const partner = isOwn(req, message) ? message.recipient : message.sender;
  req.app.get("io").to(req.user.id).emit("message-removed", {
    messageId: message.id,
    conversationId: partner.toString(),
  });
  res.json({ ok: true });
}, neverHidden);
