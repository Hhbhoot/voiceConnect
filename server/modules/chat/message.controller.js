import Message, { QUOTED, visibleTo } from "./message.model.js";
import Block from "../block/block.model.js";
import { deleteChatFile } from "../../service/cloudinary.service.js";
import { isValidId } from "../shared/validate.js";
import { emitMessage, toMessageEvent } from "./message.events.js";

const EDIT_LIMIT = 15 * 60 * 1000; // Same limit as in the app
const MAX_LENGTH = 1000;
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
      },
    },
    byPartner,
  );
  deleteChatFile(req.user.id, message).catch((error) =>
    console.error("Error deleting file:", error),
  );
});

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
